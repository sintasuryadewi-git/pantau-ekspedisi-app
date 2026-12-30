/**
 * Ekstraksi "Nama TF" dari laporan TT bank.
 *
 * Aturan (sesuai pola laporan BCA yang dipakai Finance):
 * nama penerima transfer ditulis HURUF KAPITAL SEMUA di bagian akhir kolom Keterangan,
 * setelah penanda "(adv)" dan setelah deskripsi yang ditulis huruf kecil.
 *
 * Contoh:
 *   "SINKRON TRSF E-BANKING DB 2912/FTSCY/WS95051 477478.00(adv)klaim ongkir doran bpp M. ZAENAL ARIFIN"
 *     -> "M. ZAENAL ARIFIN"
 *   "(Adv) PT. Angkasa Dirga 22/12 HENGKY THIORISA"
 *     -> "HENGKY THIORISA"
 *   "(ADV) BIAYA TXN KE 008 NAYAKA TRANSPORTAMKBB"
 *     -> "NAYAKA TRANSPORTAM"
 *
 * Catatan: laporan bank memotong nama pada 18 karakter, jadi sebagian nama
 * memang tampil terpotong. Itu dibiarkan apa adanya agar konsisten dengan
 * konvensi yang sudah dipakai di sheet Konversi.
 */

/** Kata yang muncul di keterangan bank tapi bukan bagian dari nama penerima. */
const KATA_BUKAN_NAMA = new Set([
  'KE',
  'BIAYA',
  'TXN',
  'ADV',
  'DB',
  'TRSF',
  'SINKRON',
  'E-BANKING',
  'RTGS',
  'TRF',
  'TRANSFER',
  'KBB',
  'FTSCY',
  'PYBCA',
  'BCA',
  'IB',
  'OB',
  'TRSFR',
]);

/** Token yang masih mungkin bagian dari nama: diawali huruf kapital. */
const TOKEN_NAMA = /^[A-Z][A-Z.&'’-]*$/;

/**
 * Mengambil nama penerima transfer dari satu baris keterangan bank.
 * Mengembalikan string kosong bila tidak ada nama (mis. mutasi internal bank).
 */
export function ekstrakNamaTf(keterangan: string): string {
  if (!keterangan) return '';
  let s = String(keterangan);

  // 1. Buang kode referensi bank: "DB 2912/FTSCY/WS95051".
  s = s.replace(/DB\s*\d{3,4}\s*\/\s*[A-Z]+\s*\/\s*[A-Z0-9]+/g, ' ');

  // 2. Mulai dari penanda "(adv)" terakhir — nama selalu sesudahnya.
  const penanda = [...s.matchAll(/\(\s*ad[vf]\s*\)/gi)];
  if (penanda.length > 0) {
    const t = penanda[penanda.length - 1];
    s = s.slice((t.index ?? 0) + t[0].length);
  }

  // 3. Buang sufiks kode bank "KBB" (kadang menempel tanpa spasi).
  s = s.replace(/\s*KBB\s*$/, '').replace(/KBB\s*$/, '');

  // 4. Pisahkan angka yang menempel ke nama: "27/11SAVIRA" -> "27/11 SAVIRA".
  s = s.replace(/(\d)([A-Z])/g, '$1 $2');

  // 5. Ambil deretan token kapital TERAKHIR.
  const deret: string[][] = [];
  let kini: string[] = [];
  for (const mentah of s.split(/[\s/]+/)) {
    const t = mentah.replace(/^[,;:()[\]]+|[,;:()[\]]+$/g, '');
    const layak =
      t.length > 0 && TOKEN_NAMA.test(t) && !KATA_BUKAN_NAMA.has(t) && !/\d/.test(t);
    if (layak) {
      kini.push(t);
    } else {
      if (kini.length > 0) deret.push(kini);
      kini = [];
    }
  }
  if (kini.length > 0) deret.push(kini);

  return deret.length > 0 ? deret[deret.length - 1].join(' ') : '';
}

export interface BarisTt {
  kodeTT: string;
  namaTF: string;
  keterangan: string;
  tanggal: string;
  jumlah: string;
}

export interface HasilUraiLaporan {
  baris: BarisTt[];
  barisHeader: number;
  kolomKodeTT: number;
  kolomKeterangan: number;
  tanpaNama: number;
}

function teks(v: unknown): string {
  return v === null || v === undefined ? '' : String(v).trim();
}

function normHeader(v: unknown): string {
  return teks(v).toLowerCase().replace(/[^a-z]/g, '');
}

/**
 * Mengurai isi file laporan TT (hasil bacaSpreadsheet) menjadi daftar Kode TT + Nama TF.
 * Baris header dicari otomatis: baris yang memuat "Kode TT" dan "Keterangan".
 */
export function uraiLaporanTt(rows: string[][]): HasilUraiLaporan {
  let barisHeader = -1;
  let kolomKodeTT = -1;
  let kolomKeterangan = -1;
  let kolomTanggal = -1;
  let kolomJumlah = -1;

  const batasCari = Math.min(rows.length, 30);
  for (let i = 0; i < batasCari; i++) {
    const r = rows[i] || [];
    let cTT = -1;
    let cKet = -1;
    for (let j = 0; j < r.length; j++) {
      const h = normHeader(r[j]);
      if (cTT < 0 && (h === 'kodett' || h === 'nott' || h === 'kodetransfer')) cTT = j;
      if (cKet < 0 && (h === 'keterangan' || h === 'berita' || h === 'deskripsi')) cKet = j;
    }
    if (cTT >= 0 && cKet >= 0) {
      barisHeader = i;
      kolomKodeTT = cTT;
      kolomKeterangan = cKet;
      for (let j = 0; j < r.length; j++) {
        const h = normHeader(r[j]);
        if (kolomTanggal < 0 && (h === 'tanggal' || h === 'tgl' || h === 'date')) kolomTanggal = j;
        if (kolomJumlah < 0 && (h === 'jumlah' || h === 'nominal' || h === 'amount')) kolomJumlah = j;
      }
      break;
    }
  }

  if (barisHeader < 0) {
    throw new Error(
      'Tidak menemukan baris header. File harus punya kolom "Kode TT" dan "Keterangan".'
    );
  }

  const peta = new Map<string, BarisTt>();
  let tanpaNama = 0;

  for (let i = barisHeader + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const kodeTT = teks(r[kolomKodeTT]);
    const keterangan = teks(r[kolomKeterangan]);
    if (!kodeTT && !keterangan) continue;
    if (!kodeTT) continue;

    const namaTF = ekstrakNamaTf(keterangan);
    if (!namaTF) tanpaNama++;

    // Bila satu Kode TT muncul lebih dari sekali, pakai entri yang punya nama.
    const lama = peta.get(kodeTT);
    if (lama && lama.namaTF && !namaTF) continue;

    peta.set(kodeTT, {
      kodeTT,
      namaTF,
      keterangan,
      tanggal: kolomTanggal >= 0 ? teks(r[kolomTanggal]) : '',
      jumlah: kolomJumlah >= 0 ? teks(r[kolomJumlah]) : '',
    });
  }

  return {
    baris: [...peta.values()],
    barisHeader: barisHeader + 1,
    kolomKodeTT: kolomKodeTT + 1,
    kolomKeterangan: kolomKeterangan + 1,
    tanpaNama,
  };
}

/* ------------------------------------------------------------------ */
/* Perbandingan dengan isi sheet Konversi                              */
/* ------------------------------------------------------------------ */

/** Awalan/akhiran badan usaha yang boleh diabaikan saat membandingkan. */
const AFIKS = new Set(['PT', 'CV', 'UD', 'DMK', 'TP', 'CP', 'GOPAY']);

function normNama(s: string): string {
  return (s || '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tanpaAfiks(s: string): string {
  const t = normNama(s).split(' ').filter(Boolean);
  while (t.length > 0 && AFIKS.has(t[0])) t.shift();
  while (t.length > 0 && AFIKS.has(t[t.length - 1])) t.pop();
  return t.join(' ');
}

/**
 * Apakah dua nama merujuk pihak yang sama?
 *
 * Toleran terhadap dua hal yang nyata di data:
 *  - laporan bank memotong nama pada 18 karakter, sehingga salah satu bisa
 *    merupakan awalan dari yang lain ("DUTA TRISARANA PRI" vs "PT. DUTA TRISARANA PRIMA");
 *  - awalan badan usaha "PT."/"CV" kadang ada, kadang tidak.
 */
export function namaSetara(a: string, b: string): boolean {
  if (!a || !b) return false;
  const kiri = [normNama(a), tanpaAfiks(a)];
  const kanan = [normNama(b), tanpaAfiks(b)];
  for (const x of kiri) {
    for (const y of kanan) {
      if (!x || !y) continue;
      if (x === y) return true;
      if (x.startsWith(y) || y.startsWith(x)) return true;
    }
  }
  return false;
}
