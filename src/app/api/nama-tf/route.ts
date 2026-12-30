import { NextRequest, NextResponse } from 'next/server';
import { verifyAppPin } from '@/lib/auth';
import { TABS } from '@/lib/constants';
import {
  getSheetsClient,
  getTargetSpreadsheetId,
  getSheetValues,
  quoteSheetName,
} from '@/lib/googleSheets';
import { bacaSpreadsheet } from '@/lib/sheetReader';
import { uraiLaporanTt, namaSetara, type BarisTt } from '@/lib/namaTf';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const BATAS_UKURAN = 10 * 1024 * 1024; // 10 MB

/** Tata letak kolom tiap tab keluaran (indeks berbasis 0). */
const TATA_LETAK = [
  { tab: TABS.ADA_DATA, kolAkhir: 'Y', idxNamaTF: 2, idxKodeTT: 7 },
  { tab: TABS.ND_GU, kolAkhir: 'W', idxNamaTF: 2, idxKodeTT: 6 },
  { tab: TABS.ND_POTONG, kolAkhir: 'Y', idxNamaTF: 2, idxKodeTT: 8 },
] as const;

interface Perubahan {
  tab: string;
  baris: number;
  kodeTT: string;
  namaSekarang: string;
  namaBaru: string;
  keterangan: string;
  alasan: 'kosong' | 'beda';
}

interface Lewat {
  tab: string;
  baris: number;
  kodeTT: string;
  namaSekarang: string;
  sebab: 'tt_kosong' | 'tt_tidak_ada_di_file' | 'tanpa_nama_di_file';
}

function teks(v: unknown): string {
  return v === null || v === undefined ? '' : String(v).trim();
}

export async function POST(req: NextRequest) {
  const denied = verifyAppPin(req);
  if (denied) return denied;

  try {
    const form = await req.formData().catch(() => null);
    if (!form) {
      return NextResponse.json(
        { ok: false, error: 'Permintaan harus berupa form-data berisi file.' },
        { status: 400 }
      );
    }

    const berkas = form.get('file');
    if (!berkas || typeof berkas === 'string') {
      return NextResponse.json(
        { ok: false, error: 'File laporan TT belum dipilih.' },
        { status: 400 }
      );
    }
    if (berkas.size > BATAS_UKURAN) {
      return NextResponse.json(
        { ok: false, error: `Ukuran file maksimal ${BATAS_UKURAN / 1024 / 1024} MB.` },
        { status: 400 }
      );
    }

    const mode = teks(form.get('mode')) || 'preview';
    const isiBlankSaja = teks(form.get('isiBlankSaja')) === 'true';

    // 1. Baca & urai file laporan bank.
    const buf = Buffer.from(await (berkas as Blob).arrayBuffer());
    let rows: string[][];
    try {
      rows = bacaSpreadsheet(buf);
    } catch (e) {
      return NextResponse.json(
        {
          ok: false,
          error: `Gagal membaca file: ${e instanceof Error ? e.message : 'format tidak dikenal'}`,
        },
        { status: 400 }
      );
    }

    let urai;
    try {
      urai = uraiLaporanTt(rows);
    } catch (e) {
      return NextResponse.json(
        { ok: false, error: e instanceof Error ? e.message : 'Struktur file tidak dikenali.' },
        { status: 400 }
      );
    }

    const petaTt = new Map<string, BarisTt>();
    for (const b of urai.baris) petaTt.set(b.kodeTT, b);

    // 2. Baca isi tab keluaran.
    const sheets = getSheetsClient();
    const targetId = getTargetSpreadsheetId();

    const isiTab = await Promise.all(
      TATA_LETAK.map((t) =>
        getSheetValues(
          sheets,
          targetId,
          `${quoteSheetName(t.tab)}!A2:${t.kolAkhir}`,
          'FORMATTED_VALUE'
        )
      )
    );

    // 3. Bandingkan.
    const perubahan: Perubahan[] = [];
    const lewat: Lewat[] = [];
    let cocok = 0;

    TATA_LETAK.forEach((t, iTab) => {
      const baris = isiTab[iTab] || [];
      baris.forEach((r, i) => {
        const nomorBaris = i + 2;
        const adaIsi = (r || []).some((v) => teks(v) !== '');
        if (!adaIsi) return;

        const kodeTT = teks(r[t.idxKodeTT]);
        const namaSekarang = teks(r[t.idxNamaTF]);

        if (!kodeTT) {
          lewat.push({ tab: t.tab, baris: nomorBaris, kodeTT: '', namaSekarang, sebab: 'tt_kosong' });
          return;
        }
        const ref = petaTt.get(kodeTT);
        if (!ref) {
          lewat.push({
            tab: t.tab,
            baris: nomorBaris,
            kodeTT,
            namaSekarang,
            sebab: 'tt_tidak_ada_di_file',
          });
          return;
        }
        if (!ref.namaTF) {
          lewat.push({
            tab: t.tab,
            baris: nomorBaris,
            kodeTT,
            namaSekarang,
            sebab: 'tanpa_nama_di_file',
          });
          return;
        }
        if (namaSetara(namaSekarang, ref.namaTF)) {
          cocok++;
          return;
        }
        if (namaSekarang && isiBlankSaja) {
          cocok++;
          return;
        }
        perubahan.push({
          tab: t.tab,
          baris: nomorBaris,
          kodeTT,
          namaSekarang,
          namaBaru: ref.namaTF,
          keterangan: ref.keterangan,
          alasan: namaSekarang ? 'beda' : 'kosong',
        });
      });
    });

    const ringkasan = {
      kodeTtDiFile: urai.baris.length,
      tanpaNamaDiFile: urai.tanpaNama,
      barisDiperiksa: cocok + perubahan.length + lewat.length,
      sudahCocok: cocok,
      akanDiubah: perubahan.length,
      dilewati: lewat.length,
      headerBaris: urai.barisHeader,
      kolomKodeTT: urai.kolomKodeTT,
      kolomKeterangan: urai.kolomKeterangan,
    };

    if (mode !== 'apply') {
      return NextResponse.json({
        ok: true,
        mode: 'preview',
        ...ringkasan,
        perubahan: perubahan.slice(0, 500),
        perubahanDipotong: perubahan.length > 500,
        lewat: lewat.slice(0, 200),
      });
    }

    // 4. Terapkan — hanya sel Nama TF yang berubah.
    if (perubahan.length === 0) {
      return NextResponse.json({ ok: true, mode: 'apply', ...ringkasan, diterapkan: 0 });
    }

    const meta = await sheets.spreadsheets.get({
      spreadsheetId: targetId,
      fields: 'sheets.properties(sheetId,title)',
    });
    const idTab = new Map<string, number>();
    for (const s of meta.data.sheets || []) {
      const judul = s.properties?.title;
      const id = s.properties?.sheetId;
      if (judul && id != null) idTab.set(judul, id);
    }

    // Gabungkan baris berurutan dalam satu tab menjadi satu request.
    const requests: object[] = [];
    for (const t of TATA_LETAK) {
      const sheetId = idTab.get(t.tab);
      if (sheetId == null) continue;
      const milikTab = perubahan.filter((p) => p.tab === t.tab).sort((a, b) => a.baris - b.baris);

      let blok: Perubahan[] = [];
      const kirim = () => {
        if (blok.length === 0) return;
        requests.push({
          updateCells: {
            range: {
              sheetId,
              startRowIndex: blok[0].baris - 1,
              endRowIndex: blok[blok.length - 1].baris,
              startColumnIndex: t.idxNamaTF,
              endColumnIndex: t.idxNamaTF + 1,
            },
            rows: blok.map((p) => ({
              values: [{ userEnteredValue: { stringValue: p.namaBaru } }],
            })),
            fields: 'userEnteredValue',
          },
        });
        blok = [];
      };
      for (const p of milikTab) {
        if (blok.length > 0 && p.baris !== blok[blok.length - 1].baris + 1) kirim();
        blok.push(p);
      }
      kirim();
    }

    // Kirim bertahap agar satu permintaan tidak terlalu besar.
    const UKURAN_BATCH = 100;
    for (let i = 0; i < requests.length; i += UKURAN_BATCH) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: targetId,
        requestBody: { requests: requests.slice(i, i + UKURAN_BATCH) },
      });
    }

    return NextResponse.json({
      ok: true,
      mode: 'apply',
      ...ringkasan,
      diterapkan: perubahan.length,
      jumlahRequest: requests.length,
      perubahan: perubahan.slice(0, 500),
      lewat: lewat.slice(0, 200),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Proses Nama TF gagal.',
      },
      { status: 500 }
    );
  }
}
