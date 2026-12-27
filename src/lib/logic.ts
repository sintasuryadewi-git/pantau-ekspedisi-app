import { BULAN_INDO } from './constants';

export interface ParsedDate {
  date: Date | null;
  isoDate: string;
  displayDate: string; // dd-MMM-yy
  badYear: boolean;
}

export interface MappingRule {
  rowNumber: number;
  kodeCabang: string;
  vendorSumber: string;
  targetVendor: string;
  polaBayar: string;
  namaTFDirect: string;
  tabTarget: string;
  jenis: string;
  basis: string;
  berlakuMulai: Date | null;
  status: string;
  catatan: string;
}

export interface TaxPreview {
  jumlahInput: number;
  dpp: number;
  ppn: number;
  pph: number;
  jumlahBayar: number;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function toBool(v: unknown): boolean {
  if (v === true) return true;
  const s = String(v ?? '').trim().toUpperCase();
  return s === 'YA' || s === 'TRUE' || s === 'YES' || s === '1';
}

export function normKey(s: unknown): string {
  return String(s ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
}

export function normKodeTT(s: unknown): string {
  return String(s ?? '').replace(/\.0$/, '').trim();
}

export function isPlaceholder(s: unknown): boolean {
  const t = String(s ?? '').trim();
  return !t || /^\[.*\]$/.test(t) || t === '-';
}

export function parseNumber(v: unknown): number {
  if (typeof v === 'number' && !Number.isNaN(v)) return v;
  let s = String(v ?? '').replace(/Rp/gi, '').replace(/\s+/g, '').trim();
  if (!s) return 0;

  if (s.includes(',') && s.includes('.')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (s.includes('.')) {
    if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  } else if (s.includes(',')) {
    if (/^-?\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, '');
    else s = s.replace(',', '.');
  }
  const n = parseFloat(s);
  return Number.isNaN(n) ? 0 : n;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateOutputs(d: Date, badYear: boolean): ParsedDate {
  const y = d.getFullYear();
  const m = d.getMonth();
  const day = d.getDate();
  return {
    date: d,
    isoDate: `${y}-${pad2(m + 1)}-${pad2(day)}`,
    displayDate: `${pad2(day)}-${MONTH_SHORT[m]}-${String(y).slice(-2)}`,
    badYear,
  };
}

export function parseDate(v: unknown): ParsedDate {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const y = v.getFullYear();
    return formatDateOutputs(v, y < 2020 || y > 2100);
  }
  const s = String(v ?? '').trim();
  if (!s) return { date: null, isoDate: '', displayDate: '', badYear: false };

  // Tangani format ISO (termasuk typo tahun 5 digit misal 20206-10-26)
  const mIso = s.match(/^(\d{4,5})-(\d{1,2})-(\d{1,2})/);
  if (mIso) {
    const y = parseInt(mIso[1], 10);
    const mo = parseInt(mIso[2], 10);
    const da = parseInt(mIso[3], 10);
    if (y > 2100 || y < 2020) {
      return formatDateOutputs(new Date(Date.UTC(2026, mo - 1, da)), true);
    }
    return formatDateOutputs(new Date(Date.UTC(y, mo - 1, da)), false);
  }

  // Format dd/mm/yyyy atau dd-mm-yyyy
  const mId = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})/);
  if (mId) {
    const da = parseInt(mId[1], 10);
    const mo = parseInt(mId[2], 10);
    let y = parseInt(mId[3], 10);
    if (y < 100) y += 2000;
    return formatDateOutputs(new Date(Date.UTC(y, mo - 1, da)), y < 2020 || y > 2100);
  }

  // Format dd-MMM-yy / dd-MMM-yyyy
  const mMon = s.match(/^(\d{1,2})[\s\/-]([A-Za-z]{3,})[\s\/-](\d{2,4})/);
  if (mMon) {
    const da = parseInt(mMon[1], 10);
    const monStr = mMon[2].slice(0, 3).toLowerCase();
    const monMap: Record<string, number> = {
      jan: 0, feb: 1, mar: 2, apr: 3, may: 4, mei: 4,
      jun: 5, jul: 6, aug: 7, agu: 7, sep: 8, oct: 9, okt: 9,
      nov: 10, dec: 11, des: 11,
    };
    if (monMap[monStr] !== undefined) {
      let y = parseInt(mMon[3], 10);
      if (y < 100) y += 2000;
      return formatDateOutputs(
        new Date(Date.UTC(y, monMap[monStr], da)),
        y < 2020 || y > 2100
      );
    }
  }

  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const y = d.getFullYear();
    return formatDateOutputs(d, y < 2020 || y > 2100);
  }
  return { date: null, isoDate: '', displayDate: '', badYear: false };
}

export function getBulanIndo(d: Date | null): string {
  if (!d) return '';
  return BULAN_INDO[d.getUTCMonth()] ?? BULAN_INDO[d.getMonth()] ?? '';
}

export function getWibTimestamp(date = new Date()): string {
  // Format WIB (UTC+7): yyyy-MM-dd HH:mm:ss
  const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return `${wib.getUTCFullYear()}-${pad2(wib.getUTCMonth() + 1)}-${pad2(wib.getUTCDate())} ${pad2(wib.getUTCHours())}:${pad2(wib.getUTCMinutes())}:${pad2(wib.getUTCSeconds())}`;
}

export function buildHeaderMap(row: unknown[]): Record<string, number> {
  const m: Record<string, number> = {};
  row.forEach((h, i) => {
    const k = String(h ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (k && m[k] === undefined) m[k] = i;
  });
  return m;
}

export function extractNamaTFKodeTT(namaRaw: unknown, ketRaw: unknown): string {
  const nama = String(namaRaw ?? '').trim();
  if (nama && nama.toLowerCase() !== 'belum diisi' && nama !== '-') return nama;
  let s = String(ketRaw ?? '').trim();
  if (!s) return '';
  s = s.replace(/^SINKRON\s+TRSF\s+E-BANKING\s+DB\s+\S+\s+[\d.,]+\s*/i, '');
  s = s.replace(/^SINKRON\s+TRSF\s+/i, '').trim();
  // Ambil potongan akhir yang memuat nama penerima huruf kapital (pola mutasi bank)
  const m = s.match(/(?:PT\.?\s+[A-Z0-9 .&'-]+|CV\.?\s+[A-Z0-9 .&'-]+|[A-Z][A-Z.' ]{4,})$/);
  return m ? m[0].trim() : s.slice(-30).trim();
}

export function isSameRecipient(a: string, b: string): boolean {
  const clean = (x: string) =>
    String(x || '').toLowerCase().replace(/\b(pt|cv|tbk)\b/g, '').replace(/[^a-z0-9]/g, '');
  const ca = clean(a);
  const cb = clean(b);
  if (!ca || !cb) return false;
  return ca === cb || (Math.min(ca.length, cb.length) >= 8 && (ca.includes(cb) || cb.includes(ca)));
}

export function isJenisPotong(jenis: string): boolean {
  return (
    jenis === 'POTONG 21' ||
    jenis === 'POTONG 23 NON PPN' ||
    jenis === 'POTONG 23 PPN' ||
    jenis === 'NON DATA - POTONG'
  );
}

/**
 * Menghitung balik nilai bruto (JUMLAH / TAGIHAN) dari Total Bersih Klaim yang sudah dipotong pajak.
 */
export function reverseGross(net: number, jenis: string): number {
  const n = Math.round(net);
  if (jenis === 'POTONG 21') return Math.round(n / 0.975);
  if (jenis === 'POTONG 23 NON PPN' || jenis === 'NON DATA - POTONG') return Math.round(n / 0.98);
  if (jenis === 'POTONG 23 PPN') return Math.round((n * 1.011) / 0.991);
  return n;
}

export function computeTaxPreview(jumlahInput: number, jenis: string): TaxPreview {
  const g = Math.round(jumlahInput);
  if (jenis === 'GU PPH 23') {
    const dpp = Math.round(g / 0.98);
    const pph = Math.round(dpp * 0.02);
    return { jumlahInput: g, dpp, ppn: 0, pph, jumlahBayar: dpp - pph };
  }
  if (jenis === 'GU PPH 21' || jenis === 'NON DATA - GU') {
    const dpp = Math.round(g / 0.975);
    const pph = Math.round(dpp * 0.025);
    return { jumlahInput: g, dpp, ppn: 0, pph, jumlahBayar: dpp - pph };
  }
  if (jenis === 'POTONG 21') {
    const dpp = g;
    const pph = Math.round(dpp * 0.025);
    return { jumlahInput: g, dpp, ppn: 0, pph, jumlahBayar: dpp - pph };
  }
  if (jenis === 'POTONG 23 NON PPN') {
    const dpp = g;
    const pph = Math.round(dpp * 0.02);
    return { jumlahInput: g, dpp, ppn: 0, pph, jumlahBayar: dpp - pph };
  }
  if (jenis === 'POTONG 23 PPN') {
    const dpp = Math.round(g / 1.011);
    const ppn = Math.round(dpp * 0.011);
    const pph = Math.round(dpp * 0.02);
    return { jumlahInput: g, dpp, ppn, pph, jumlahBayar: g - pph };
  }
  if (jenis === 'NON DATA - POTONG') {
    const pot = Math.round(g * 0.02);
    const tf = g - pot;
    const dpp = Math.round(tf / 0.975);
    const pph = Math.round(dpp * 0.025);
    return { jumlahInput: g, dpp, ppn: 0, pph, jumlahBayar: dpp - pph };
  }
  return { jumlahInput: g, dpp: g, ppn: 0, pph: 0, jumlahBayar: g };
}

export function resolveMapping(
  index: Record<string, MappingRule[]>,
  cabang: string,
  vendor: string,
  tglRef: Date | null
): { rule: MappingRule | null; method: string } {
  const pickRule = (rules?: MappingRule[]): MappingRule | null => {
    if (!rules || rules.length === 0) return null;
    const eligible = rules.filter(
      (ru) => !ru.berlakuMulai || !tglRef || ru.berlakuMulai.getTime() <= tglRef.getTime()
    );
    const pool = eligible.length ? [...eligible] : [...rules];
    pool.sort((a, b) => (b.berlakuMulai?.getTime() || 0) - (a.berlakuMulai?.getTime() || 0));
    return pool[0];
  };

  const exact = pickRule(index[`${normKey(cabang)}|${normKey(vendor)}`]);
  if (exact) return { rule: exact, method: 'MASTER_CABANG' };

  const fallback = pickRule(index[`ALL|${normKey(vendor)}`]);
  if (fallback) return { rule: fallback, method: 'MASTER_ALL' };

  return { rule: null, method: 'TIDAK_ADA_MAPPING' };
}

export function extractFotoFormula(url: string): string {
  const u = (url || '').trim();
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) {
    return `=HYPERLINK("${u.replace(/"/g, '""')}","Lihat Resi")`;
  }
  return u;
}

export function extractUrlFromHyperlinkFormula(raw: string): string {
  const s = (raw || '').trim();
  const m = s.match(/HYPERLINK\(\s*"([^"]+)"/i);
  if (m) return m[1];
  return /^https?:\/\//i.test(s) ? s : '';
}
