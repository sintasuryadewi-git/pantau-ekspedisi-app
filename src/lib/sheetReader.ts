import { inflateRawSync } from 'zlib';

/**
 * Pembaca file spreadsheet tanpa dependensi eksternal.
 *
 * Mendukung:
 *  - .xlsx  (ZIP + SpreadsheetML; shared strings, inline string, numerik, formula)
 *  - .csv / .txt (pemisah koma, titik koma, atau tab — dideteksi otomatis)
 *
 * Hanya membaca nilai sebagai teks; style, rumus, dan gambar diabaikan.
 */

/* ------------------------------------------------------------------ */
/* ZIP                                                                 */
/* ------------------------------------------------------------------ */

interface ZipEntry {
  name: string;
  method: number;
  offset: number;
  compressedSize: number;
}

/** Membaca daftar isi ZIP lewat End Of Central Directory. */
function bacaDaftarZip(buf: Buffer): ZipEntry[] {
  // Cari EOCD (signature 0x06054b50) dari belakang.
  let eocd = -1;
  const batasAkhir = Math.max(0, buf.length - 66_000);
  for (let i = buf.length - 22; i >= batasAkhir; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('File bukan ZIP/XLSX yang valid (EOCD tidak ditemukan).');

  const jumlahEntri = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);

  const entries: ZipEntry[] = [];
  for (let i = 0; i < jumlahEntri; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const panjangNama = buf.readUInt16LE(p + 28);
    const panjangExtra = buf.readUInt16LE(p + 30);
    const panjangKomentar = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + panjangNama).toString('utf8');
    entries.push({ name, method, offset, compressedSize });
    p += 46 + panjangNama + panjangExtra + panjangKomentar;
  }
  return entries;
}

/** Mengambil isi satu berkas dari ZIP. */
function ambilBerkas(buf: Buffer, entry: ZipEntry): Buffer {
  if (buf.readUInt32LE(entry.offset) !== 0x04034b50) {
    throw new Error(`Header berkas "${entry.name}" rusak.`);
  }
  const panjangNama = buf.readUInt16LE(entry.offset + 26);
  const panjangExtra = buf.readUInt16LE(entry.offset + 28);
  const mulai = entry.offset + 30 + panjangNama + panjangExtra;

  // compressedSize bisa 0 jika pakai data descriptor; ambil dari central directory.
  const akhir = entry.compressedSize > 0 ? mulai + entry.compressedSize : buf.length;
  const data = buf.subarray(mulai, akhir);

  if (entry.method === 0) return Buffer.from(data);
  if (entry.method === 8) return inflateRawSync(data);
  throw new Error(`Metode kompresi ZIP ${entry.method} belum didukung.`);
}

/* ------------------------------------------------------------------ */
/* XML                                                                 */
/* ------------------------------------------------------------------ */

const ENTITAS: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function lepasEntitas(s: string): string {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (cocok, isi: string) => {
    if (isi.startsWith('#x') || isi.startsWith('#X')) {
      const kode = parseInt(isi.slice(2), 16);
      return Number.isFinite(kode) ? String.fromCodePoint(kode) : cocok;
    }
    if (isi.startsWith('#')) {
      const kode = parseInt(isi.slice(1), 10);
      return Number.isFinite(kode) ? String.fromCodePoint(kode) : cocok;
    }
    return ENTITAS[isi] ?? cocok;
  });
}

/** Menggabungkan seluruh teks di dalam elemen <t>...</t>. */
function gabungTeksT(xml: string): string {
  let hasil = '';
  const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    hasil += lepasEntitas(m[1] ?? '');
  }
  return hasil;
}

/** Mengurai sharedStrings.xml menjadi array teks. */
function uraiSharedStrings(xml: string): string[] {
  const out: string[] = [];
  const re = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>|<si(?:\s[^>]*)?\/>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    out.push(m[1] ? gabungTeksT(m[1]) : '');
  }
  return out;
}

/** "BC12" -> 54 (indeks kolom berbasis 0). */
function hurufKeIndeks(ref: string): number {
  const huruf = ref.replace(/[^A-Za-z]/g, '').toUpperCase();
  let n = 0;
  for (let i = 0; i < huruf.length; i++) {
    n = n * 26 + (huruf.charCodeAt(i) - 64);
  }
  return Math.max(0, n - 1);
}

/* ------------------------------------------------------------------ */
/* Tanggal                                                             */
/* ------------------------------------------------------------------ */

/** numFmtId bawaan Excel yang merupakan format tanggal/waktu. */
const FORMAT_TANGGAL_BAWAAN = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
  45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58,
]);

/** Apakah kode format kustom mengandung token tanggal/waktu? */
function formatTanggalKustom(kode: string): boolean {
  // Buang bagian dalam tanda kutip dan dalam kurung siku (mis. [$-409], [Red]).
  const bersih = kode.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '');
  return /[ymdhs]/i.test(bersih);
}

/**
 * Mengubah serial tanggal Excel menjadi "dd/mm/yyyy" (atau dengan jam bila ada).
 * Epoch Excel: 1899-12-30 (sudah memperhitungkan bug tahun kabisat 1900).
 */
function serialKeTanggal(serial: number): string {
  const hari = Math.floor(serial);
  const pecahan = serial - hari;
  const ms = Date.UTC(1899, 11, 30) + hari * 86_400_000;
  const d = new Date(ms);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  const tanggal = `${dd}/${mm}/${yyyy}`;
  if (pecahan <= 0) return tanggal;

  const totalDetik = Math.round(pecahan * 86_400);
  const jam = String(Math.floor(totalDetik / 3600)).padStart(2, '0');
  const menit = String(Math.floor((totalDetik % 3600) / 60)).padStart(2, '0');
  const detik = String(totalDetik % 60).padStart(2, '0');
  return `${tanggal} ${jam}:${menit}:${detik}`;
}

/** Daftar gaya sel -> apakah gaya tersebut berformat tanggal. */
function uraiGayaTanggal(xml: string): boolean[] {
  // 1. Kumpulkan format kustom: numFmtId -> formatCode.
  const kustom = new Map<number, string>();
  const reFmt = /<numFmt\b[^>]*\bnumFmtId="(\d+)"[^>]*\bformatCode="([^"]*)"[^>]*\/?>/g;
  let m: RegExpExecArray | null;
  while ((m = reFmt.exec(xml)) !== null) {
    kustom.set(parseInt(m[1], 10), lepasEntitas(m[2]));
  }

  // 2. Telusuri cellXfs (blok <cellXfs> saja, bukan <cellStyleXfs>).
  const blok = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
  if (!blok) return [];

  const hasil: boolean[] = [];
  const reXf = /<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g;
  let mXf: RegExpExecArray | null;
  while ((mXf = reXf.exec(blok[1])) !== null) {
    const idM = /\bnumFmtId="(\d+)"/.exec(mXf[1] ?? '');
    const id = idM ? parseInt(idM[1], 10) : 0;
    const kode = kustom.get(id);
    hasil.push(
      kode !== undefined ? formatTanggalKustom(kode) : FORMAT_TANGGAL_BAWAAN.has(id)
    );
  }
  return hasil;
}

/* ------------------------------------------------------------------ */
/* XLSX                                                                */
/* ------------------------------------------------------------------ */

function bacaXlsx(buf: Buffer, batasBaris: number): string[][] {
  const entries = bacaDaftarZip(buf);
  const cari = (nama: string) =>
    entries.find((e) => e.name.toLowerCase() === nama.toLowerCase());

  const ssEntry = cari('xl/sharedStrings.xml');
  const shared = ssEntry
    ? uraiSharedStrings(ambilBerkas(buf, ssEntry).toString('utf8'))
    : [];

  const styleEntry = cari('xl/styles.xml');
  const gayaTanggal = styleEntry
    ? uraiGayaTanggal(ambilBerkas(buf, styleEntry).toString('utf8'))
    : [];

  // Pilih worksheet pertama; urutkan agar sheet1 < sheet2 < sheet10.
  const lembar = entries
    .filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.name))
    .sort((a, b) => {
      const na = parseInt(a.name.replace(/\D/g, ''), 10);
      const nb = parseInt(b.name.replace(/\D/g, ''), 10);
      return na - nb;
    });
  if (lembar.length === 0) throw new Error('Tidak ada worksheet di dalam file XLSX.');

  const xml = ambilBerkas(buf, lembar[0]).toString('utf8');

  const baris: string[][] = [];
  const reRow = /<row(?:\s[^>]*)?>([\s\S]*?)<\/row>|<row(?:\s[^>]*)?\/>/g;
  let mRow: RegExpExecArray | null;
  while ((mRow = reRow.exec(xml)) !== null) {
    if (baris.length >= batasBaris) break;
    const isiRow = mRow[1] ?? '';
    const sel: string[] = [];

    const reCell = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let mCell: RegExpExecArray | null;
    while ((mCell = reCell.exec(isiRow)) !== null) {
      const atribut = mCell[1] ?? '';
      const isiCell = mCell[2] ?? '';

      const refM = /\br="([A-Za-z]+\d+)"/.exec(atribut);
      const idx = refM ? hurufKeIndeks(refM[1]) : sel.length;
      const tipeM = /\bt="([^"]+)"/.exec(atribut);
      const tipe = tipeM ? tipeM[1] : 'n';

      let nilai = '';
      if (tipe === 's') {
        const vM = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(isiCell);
        const i = vM ? parseInt(vM[1], 10) : NaN;
        nilai = Number.isFinite(i) && shared[i] !== undefined ? shared[i] : '';
      } else if (tipe === 'inlineStr') {
        nilai = gabungTeksT(isiCell);
      } else if (tipe === 'str') {
        const vM = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(isiCell);
        nilai = vM ? lepasEntitas(vM[1]) : '';
      } else {
        const vM = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(isiCell);
        nilai = vM ? lepasEntitas(vM[1]).trim() : '';

        // Sel numerik bergaya tanggal disimpan sebagai serial — ubah ke dd/mm/yyyy.
        if (nilai !== '') {
          const sM = /\bs="(\d+)"/.exec(atribut);
          const gaya = sM ? parseInt(sM[1], 10) : -1;
          if (gaya >= 0 && gayaTanggal[gaya]) {
            const angka = Number(nilai);
            if (Number.isFinite(angka) && angka > 0) nilai = serialKeTanggal(angka);
          }
        }
      }

      while (sel.length < idx) sel.push('');
      sel[idx] = nilai;
    }
    baris.push(sel);
  }
  return baris;
}

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */

function bacaCsv(teks: string, batasBaris: number): string[][] {
  const bersih = teks.replace(/^\uFEFF/, '');

  // Deteksi pemisah dari baris pertama yang tidak kosong.
  const barisContoh = bersih.split(/\r?\n/).find((b) => b.trim().length > 0) || '';
  const kandidat: Array<[string, number]> = [
    [',', (barisContoh.match(/,/g) || []).length],
    [';', (barisContoh.match(/;/g) || []).length],
    ['\t', (barisContoh.match(/\t/g) || []).length],
  ];
  kandidat.sort((a, b) => b[1] - a[1]);
  const pemisah = kandidat[0][1] > 0 ? kandidat[0][0] : ',';

  const baris: string[][] = [];
  let sel: string[] = [];
  let buf = '';
  let dalamKutip = false;

  const tutupSel = () => {
    sel.push(buf);
    buf = '';
  };
  const tutupBaris = () => {
    tutupSel();
    baris.push(sel);
    sel = [];
  };

  for (let i = 0; i < bersih.length; i++) {
    const ch = bersih[i];
    if (dalamKutip) {
      if (ch === '"') {
        if (bersih[i + 1] === '"') {
          buf += '"';
          i++;
        } else {
          dalamKutip = false;
        }
      } else {
        buf += ch;
      }
      continue;
    }
    if (ch === '"') {
      dalamKutip = true;
    } else if (ch === pemisah) {
      tutupSel();
    } else if (ch === '\n') {
      tutupBaris();
      if (baris.length >= batasBaris) return baris;
    } else if (ch !== '\r') {
      buf += ch;
    }
  }
  if (buf.length > 0 || sel.length > 0) tutupBaris();

  return baris.filter((b) => b.some((v) => String(v).trim() !== ''));
}

/* ------------------------------------------------------------------ */
/* API publik                                                          */
/* ------------------------------------------------------------------ */

export const BATAS_BARIS_DEFAULT = 20_000;

/**
 * Membaca file spreadsheet menjadi array 2 dimensi berisi teks.
 * Format dideteksi dari isi berkas (bukan dari nama berkas).
 */
export function bacaSpreadsheet(
  data: Buffer,
  batasBaris: number = BATAS_BARIS_DEFAULT
): string[][] {
  if (data.length === 0) throw new Error('File kosong.');

  // ZIP selalu diawali "PK\x03\x04".
  const zip = data.length > 4 && data.readUInt32LE(0) === 0x04034b50;
  if (zip) return bacaXlsx(data, batasBaris);

  // File .xls lama (BIFF) tidak didukung.
  if (data.length > 8 && data.readUInt32LE(0) === 0xe011cfd0) {
    throw new Error(
      'Format .xls lama belum didukung. Simpan ulang sebagai .xlsx atau .csv lalu unggah lagi.'
    );
  }

  return bacaCsv(data.toString('utf8'), batasBaris);
}
