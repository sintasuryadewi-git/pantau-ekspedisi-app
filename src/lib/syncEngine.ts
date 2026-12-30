import { sheets_v4 } from 'googleapis';
import { TABS, ToggleKey } from './constants';
import {
  clearSheetDataRows,
  colIndexToLetter,
  ensureSheetRowCapacity,
  extractSpreadsheetIdFromUrl,
  getColumnUrls,
  getSheetsClient,
  getSheetValues,
  getTargetSpreadsheetId,
  quoteSheetName,
} from './googleSheets';
import {
  buildHeaderMap,
  extractFotoFormula,
  extractNamaTFKodeTT,
  extractUrlFromHyperlinkFormula,
  getBulanIndo,
  getWibTimestamp,
  isJenisPotong,
  isPlaceholder,
  isSameRecipient,
  MappingRule,
  normKey,
  normKodeTT,
  parseDate,
  parseNumber,
  resolveMapping,
  reverseGross,
  toBool,
} from './logic';

interface ConfigState {
  values: Record<string, string>;
  rowMap: Record<string, number>;
}

export interface ReviewItem {
  rowNumber: number;
  approve: boolean;
  idPE: string;
  sourceKey: string;
  noSumber: string;
  cabang: string;
  namaPic: string;
  tanggalTF: string;
  vendorSumber: string;
  namaEkspedisi: string;
  namaTF: string;
  keterangan: string;
  totalBersih: number;
  jumlahInput: number;
  tabTarget: string;
  jenis: string;
  basisNominal: string;
  kodeTT: string;
  fotoUrl: string;
  alasanFlag: string;
  namaTFKodeTT: string;
  namaTFMaster: string;
  bulan: string;
  statusReview: string;
  syncAt: string;
}

export interface SkipItem {
  noSumber: string;
  tglCair: string;
  cabang: string;
  namaPic: string;
  kategori: string;
  vendor: string;
  deskripsi: string;
  totalBersih: number;
  verifikasi: string;
  kodeTT: string;
  alasan: string;
}

export interface LogItem {
  timestamp: string;
  trigger: string;
  user: string;
  dipindai: number;
  ada: number;
  gu: number;
  pot: number;
  rev: number;
  skip: number;
  dup: number;
  writeBack: string;
  status: string;
  catatan: string;
}

export interface DashboardPayload {
  targetSpreadsheetUrl: string;
  sourceSpreadsheetUrl: string;
  config: {
    writeBack: boolean;
    flagToReview: boolean;
    autoReverse: boolean;
    requirePaid: boolean;
    requireTglCair: boolean;
    nextIdSeq: number;
    lastSyncAt: string;
    lastSyncStatus: string;
    validCategories: string;
    exceptionKeywords: string;
  };
  counts: {
    adaData: number;
    ndGu: number;
    ndPotong: number;
    totalFinal: number;
    pendingReview: number;
    skipped: number;
  };
  totals: {
    jumlahAda: number;
    dppAda: number;
    ppnAda: number;
    pphAda: number;
    bayarAda: number;
    tfGu: number;
    tfPot: number;
    grandTotal: number;
  };
  reviews: ReviewItem[];
  skips: SkipItem[];
  logs: LogItem[];
}

interface OutputItem {
  namaEkspedisi: string;
  namaTF: string;
  tanggalTF: string;
  keterangan: string;
  jenis: string;
  jumlahInput: number;
  kodeTT: string;
  bulan: string;
  fotoUrl: string;
  idPE: string;
  sourceKey: string;
  noSumber: string;
  cabang: string;
  metodeMapping: string;
  flagStr: string;
  syncAt: string;
}

async function loadConfig(
  sheets: sheets_v4.Sheets,
  targetId: string
): Promise<ConfigState> {
  const rows = await getSheetValues(
    sheets,
    targetId,
    `${quoteSheetName(TABS.CONFIG)}!A2:B50`,
    'FORMATTED_VALUE'
  );
  const values: Record<string, string> = {};
  const rowMap: Record<string, number> = {};
  rows.forEach((r, idx) => {
    const k = String(r[0] ?? '').trim();
    if (!k) return;
    values[k] = String(r[1] ?? '').trim();
    rowMap[k] = idx + 2;
  });
  return { values, rowMap };
}

function getSourceSpreadsheetId(cfg: ConfigState): string {
  const envSrc = (process.env.SOURCE_SPREADSHEET_ID || '').trim();
  if (envSrc) return envSrc;
  return extractSpreadsheetIdFromUrl(cfg.values.SOURCE_SPREADSHEET_URL || '');
}

async function updateConfigValues(
  sheets: sheets_v4.Sheets,
  targetId: string,
  cfg: ConfigState,
  updates: Record<string, string | number>
): Promise<void> {
  const data: sheets_v4.Schema$ValueRange[] = [];
  for (const [k, v] of Object.entries(updates)) {
    const r = cfg.rowMap[k];
    if (!r) continue;
    data.push({
      range: `${quoteSheetName(TABS.CONFIG)}!B${r}`,
      values: [[v]],
    });
  }
  if (!data.length) return;
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId: targetId,
    requestBody: { valueInputOption: 'USER_ENTERED', data },
  });
}

function nextSeqNoFromColA(rows: unknown[][]): number {
  let max = 0;
  for (const r of rows) {
    const n = parseInt(String(r[0] ?? ''), 10);
    if (!Number.isNaN(n) && n > max) max = n;
  }
  return max + 1;
}

async function loadPicMap(
  sheets: sheets_v4.Sheets,
  sourceId: string,
  sheetName: string
): Promise<{ map: Record<string, string>; list: Record<string, string>[] }> {
  const rows = await getSheetValues(
    sheets,
    sourceId,
    `${quoteSheetName(sheetName)}!A2:H`,
    'FORMATTED_VALUE'
  );
  const map: Record<string, string> = {};
  const list: Record<string, string>[] = [];
  rows.forEach((r) => {
    const cab = String(r[0] ?? '').trim();
    const pic = String(r[1] ?? '').trim();
    const namaTF = String(r[2] ?? '').trim();
    const bank = String(r[3] ?? '').trim();
    const status = String(r[4] ?? '').trim().toUpperCase();
    const mulai = String(r[5] ?? '').trim();
    const sampai = String(r[6] ?? '').trim();
    const catatan = String(r[7] ?? '').trim();
    if (!cab) return;
    list.push({ cab, pic, namaTF, bank, status, mulai, sampai, catatan });
    if (status === 'AKTIF' && !isPlaceholder(namaTF)) {
      map[normKey(cab)] = namaTF;
    }
  });
  return { map, list };
}

async function loadMappingData(
  sheets: sheets_v4.Sheets,
  sourceId: string,
  sheetName: string
): Promise<{ index: Record<string, MappingRule[]>; rules: MappingRule[] }> {
  const rows = await getSheetValues(
    sheets,
    sourceId,
    `${quoteSheetName(sheetName)}!A2:M`,
    'FORMATTED_VALUE'
  );
  const index: Record<string, MappingRule[]> = {};
  const rules: MappingRule[] = [];
  rows.forEach((r, i) => {
    const kodeCabang = String(r[1] ?? '').trim();
    const vendorSumber = String(r[2] ?? '').trim();
    if (!kodeCabang && !vendorSumber) return;
    const rule: MappingRule = {
      rowNumber: i + 2,
      kodeCabang,
      vendorSumber,
      targetVendor: String(r[3] ?? '').trim() || vendorSumber,
      polaBayar: String(r[4] ?? '').trim().toUpperCase(),
      namaTFDirect: String(r[5] ?? '').trim(),
      tabTarget: String(r[7] ?? '').trim() || TABS.ADA_DATA,
      jenis: String(r[8] ?? '').trim() || 'NON DATA - GU',
      basis: String(r[9] ?? 'SUDAH_NET').trim().toUpperCase(),
      berlakuMulai: parseDate(r[11]).date,
      status: String(r[10] ?? '').trim().toUpperCase(),
      catatan: String(r[12] ?? '').trim(),
    };
    rules.push(rule);
    if (rule.status === 'AKTIF') {
      const k = `${normKey(rule.kodeCabang)}|${normKey(rule.vendorSumber)}`;
      if (!index[k]) index[k] = [];
      index[k].push(rule);
    }
  });
  return { index, rules };
}

async function loadKodeTTMap(
  sheets: sheets_v4.Sheets,
  sourceId: string,
  sheetName: string
): Promise<Record<string, string>> {
  const rows = await getSheetValues(
    sheets,
    sourceId,
    `${quoteSheetName(sheetName)}!A1:H`,
    'FORMATTED_VALUE'
  );
  const map: Record<string, string> = {};
  if (rows.length < 2) return map;
  const hdr = buildHeaderMap(rows[0]);
  const cTT = hdr['kode tt'] !== undefined ? hdr['kode tt'] : 6;
  const cNama = hdr['nama'] !== undefined ? hdr['nama'] : 1;
  const cKet = hdr['keterangan'] !== undefined ? hdr['keterangan'] : 5;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const tt = normKodeTT(r[cTT]);
    if (!tt || map[tt]) continue;
    const parsed = extractNamaTFKodeTT(r[cNama], r[cKet]);
    if (parsed) map[tt] = parsed;
  }
  return map;
}

async function writeTargetBatches(
  sheets: sheets_v4.Sheets,
  targetId: string,
  adaItems: OutputItem[],
  guItems: OutputItem[],
  potItems: OutputItem[]
): Promise<void> {
  // 1. ADA DATA - GU + POTONG (A..Y = 25 cols)
  if (adaItems.length > 0) {
    const existing = await getSheetValues(
      sheets,
      targetId,
      `${quoteSheetName(TABS.ADA_DATA)}!A2:A`,
      'UNFORMATTED_VALUE'
    );
    const startRow = existing.length + 2;
    let nextNo = nextSeqNoFromColA(existing);
    await ensureSheetRowCapacity(sheets, targetId, TABS.ADA_DATA, startRow + adaItems.length);

    const rows = adaItems.map((it, idx) => {
      const r = startRow + idx;
      const dppF = `=IF(F${r}="GU PPH 23",ROUND(G${r}/0.98,0),IF(F${r}="GU PPH 21",ROUND(G${r}/0.975,0),IF(F${r}="POTONG 23 PPN",ROUND(G${r}/1.011,0),G${r})))`;
      const ppnF = `=IF(F${r}="POTONG 23 PPN",ROUND(I${r}*0.011,0),0)`;
      const pphF = `=IF(OR(F${r}="GU PPH 21",F${r}="POTONG 21"),ROUND(I${r}*0.025,0),ROUND(I${r}*0.02,0))`;
      const bayarF = `=IF(F${r}="POTONG 23 PPN",G${r}-K${r},I${r}-K${r})`;
      const cekF = `=IF(F${r}="POTONG 23 PPN",G${r}-K${r},I${r}-K${r})=L${r}`;
      return [
        nextNo++,
        it.namaEkspedisi,
        it.namaTF,
        it.tanggalTF,
        it.keterangan,
        it.jenis,
        it.jumlahInput,
        it.kodeTT ? `'${it.kodeTT}` : '',
        dppF,
        ppnF,
        pphF,
        bayarF,
        it.bulan,
        extractFotoFormula(it.fotoUrl),
        cekF,
        false,
        '',
        '',
        it.idPE,
        it.sourceKey,
        it.noSumber,
        it.cabang,
        it.metodeMapping,
        it.flagStr,
        it.syncAt,
      ];
    });

    await sheets.spreadsheets.values.update({
      spreadsheetId: targetId,
      range: `${quoteSheetName(TABS.ADA_DATA)}!A${startRow}:Y${startRow + rows.length - 1}`,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: rows },
    });
  }

  // 2. NON DATA - GU (A..W = 23 cols)
  if (guItems.length > 0) {
    const existing = await getSheetValues(
      sheets,
      targetId,
      `${quoteSheetName(TABS.ND_GU)}!A2:A`,
      'UNFORMATTED_VALUE'
    );
    const startRow = existing.length + 2;
    let nextNo = nextSeqNoFromColA(existing);
    await ensureSheetRowCapacity(sheets, targetId, TABS.ND_GU, startRow + guItems.length);

    const rows = guItems.map((it, idx) => {
      const r = startRow + idx;
      return [
        nextNo++,
        it.namaEkspedisi,
        it.namaTF,
        it.tanggalTF,
        it.keterangan,
        it.jumlahInput,
        it.kodeTT ? `'${it.kodeTT}` : '',
        extractFotoFormula(it.fotoUrl),
        it.bulan,
        `=ROUND(F${r}/0.975,0)`,
        `=ROUND(J${r}*0.025,0)`,
        `=J${r}-K${r}`,
        `=L${r}-F${r}`,
        `=M${r}=0`,
        '',
        '',
        it.idPE,
        it.sourceKey,
        it.noSumber,
        it.cabang,
        it.metodeMapping,
        it.flagStr,
        it.syncAt,
      ];
    });

    await sheets.spreadsheets.values.update({
      spreadsheetId: targetId,
      range: `${quoteSheetName(TABS.ND_GU)}!A${startRow}:W${startRow + rows.length - 1}`,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: rows },
    });
  }

  // 3. NON DATA - POTONG (A..Y = 25 cols)
  if (potItems.length > 0) {
    const existing = await getSheetValues(
      sheets,
      targetId,
      `${quoteSheetName(TABS.ND_POTONG)}!A2:A`,
      'UNFORMATTED_VALUE'
    );
    const startRow = existing.length + 2;
    let nextNo = nextSeqNoFromColA(existing);
    await ensureSheetRowCapacity(sheets, targetId, TABS.ND_POTONG, startRow + potItems.length);

    const rows = potItems.map((it, idx) => {
      const r = startRow + idx;
      return [
        nextNo++,
        it.namaEkspedisi,
        it.namaTF,
        it.tanggalTF,
        it.keterangan,
        it.jumlahInput,
        `=ROUND(F${r}*0.02,0)`,
        `=F${r}-G${r}`,
        it.kodeTT ? `'${it.kodeTT}` : '',
        extractFotoFormula(it.fotoUrl),
        it.bulan,
        `=ROUND(H${r}/0.975,0)`,
        `=ROUND(L${r}*0.025,0)`,
        `=L${r}-M${r}`,
        `=N${r}-H${r}`,
        `=O${r}=0`,
        '',
        '',
        it.idPE,
        it.sourceKey,
        it.noSumber,
        it.cabang,
        it.metodeMapping,
        it.flagStr,
        it.syncAt,
      ];
    });

    await sheets.spreadsheets.values.update({
      spreadsheetId: targetId,
      range: `${quoteSheetName(TABS.ND_POTONG)}!A${startRow}:Y${startRow + rows.length - 1}`,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: rows },
    });
  }
}

export async function fetchDashboardData(): Promise<DashboardPayload> {
  const sheets = getSheetsClient();
  const targetId = getTargetSpreadsheetId();
  const cfg = await loadConfig(sheets, targetId);
  const srcId = getSourceSpreadsheetId(cfg);

  const [adaRows, guRows, potRows, revRows, skipRows, logRows] = await Promise.all([
    getSheetValues(sheets, targetId, `${quoteSheetName(TABS.ADA_DATA)}!G2:S`, 'UNFORMATTED_VALUE'),
    getSheetValues(sheets, targetId, `${quoteSheetName(TABS.ND_GU)}!F2:Q`, 'UNFORMATTED_VALUE'),
    getSheetValues(sheets, targetId, `${quoteSheetName(TABS.ND_POTONG)}!H2:S`, 'UNFORMATTED_VALUE'),
    getSheetValues(sheets, targetId, `${quoteSheetName(TABS.REVIEW)}!A2:X`, 'FORMULA'),
    getSheetValues(sheets, targetId, `${quoteSheetName(TABS.SKIP)}!B2:L`, 'FORMATTED_VALUE'),
    getSheetValues(sheets, targetId, `${quoteSheetName(TABS.LOG)}!A2:M`, 'FORMATTED_VALUE'),
  ]);

  let adaData = 0;
  let jumlahAda = 0;
  let dppAda = 0;
  let ppnAda = 0;
  let pphAda = 0;
  let bayarAda = 0;
  adaRows.forEach((r) => {
    const idPE = String(r[12] ?? '').trim(); // col S relative to G
    if (idPE) adaData++;
    jumlahAda += parseNumber(r[0]); // G
    dppAda += parseNumber(r[2]); // I
    ppnAda += parseNumber(r[3]); // J
    pphAda += parseNumber(r[4]); // K
    bayarAda += parseNumber(r[5]); // L
  });

  let ndGu = 0;
  let tfGu = 0;
  guRows.forEach((r) => {
    const idPE = String(r[11] ?? '').trim(); // col Q relative to F
    if (idPE) ndGu++;
    tfGu += parseNumber(r[0]); // F
  });

  let ndPotong = 0;
  let tfPot = 0;
  potRows.forEach((r) => {
    const idPE = String(r[11] ?? '').trim(); // col S relative to H
    if (idPE) ndPotong++;
    tfPot += parseNumber(r[0]); // H
  });

  const reviews: ReviewItem[] = [];
  revRows.forEach((r, idx) => {
    const idPE = String(r[1] ?? '').trim();
    const status = String(r[22] ?? '').trim().toUpperCase();
    if (!idPE || status !== 'MENUNGGU_REVIEW') return;
    reviews.push({
      rowNumber: idx + 2,
      approve: r[0] === true || String(r[0]).toUpperCase() === 'TRUE',
      idPE,
      sourceKey: String(r[2] ?? ''),
      noSumber: String(r[3] ?? ''),
      cabang: String(r[4] ?? ''),
      namaPic: String(r[5] ?? ''),
      tanggalTF: String(r[6] ?? ''),
      vendorSumber: String(r[7] ?? ''),
      namaEkspedisi: String(r[8] ?? ''),
      namaTF: String(r[9] ?? ''),
      keterangan: String(r[10] ?? ''),
      totalBersih: Math.round(parseNumber(r[11])),
      jumlahInput: Math.round(parseNumber(r[12])),
      tabTarget: String(r[13] ?? TABS.ADA_DATA),
      jenis: String(r[14] ?? 'NON DATA - GU'),
      basisNominal: String(r[15] ?? 'SUDAH_NET'),
      kodeTT: normKodeTT(r[16]),
      fotoUrl: extractUrlFromHyperlinkFormula(String(r[17] ?? '')),
      alasanFlag: String(r[18] ?? ''),
      namaTFKodeTT: String(r[19] ?? ''),
      namaTFMaster: String(r[20] ?? ''),
      bulan: String(r[21] ?? ''),
      statusReview: status,
      syncAt: String(r[23] ?? ''),
    });
  });

  const skips: SkipItem[] = skipRows
    .slice(0, 200)
    .filter((r) => String(r[0] ?? r[5] ?? '').trim() !== '')
    .map((r) => ({
      noSumber: String(r[0] ?? ''),
      tglCair: String(r[1] ?? ''),
      cabang: String(r[2] ?? ''),
      namaPic: String(r[3] ?? ''),
      kategori: String(r[4] ?? ''),
      vendor: String(r[5] ?? ''),
      deskripsi: String(r[6] ?? ''),
      totalBersih: Math.round(parseNumber(r[7])),
      verifikasi: String(r[8] ?? ''),
      kodeTT: normKodeTT(r[9]),
      alasan: String(r[10] ?? ''),
    }));

  const logs: LogItem[] = logRows
    .slice(-15)
    .reverse()
    .map((r) => ({
      timestamp: String(r[0] ?? ''),
      trigger: String(r[1] ?? ''),
      user: String(r[2] ?? ''),
      dipindai: Math.round(parseNumber(r[3])),
      ada: Math.round(parseNumber(r[4])),
      gu: Math.round(parseNumber(r[5])),
      pot: Math.round(parseNumber(r[6])),
      rev: Math.round(parseNumber(r[7])),
      skip: Math.round(parseNumber(r[8])),
      dup: Math.round(parseNumber(r[9])),
      writeBack: String(r[10] ?? ''),
      status: String(r[11] ?? ''),
      catatan: String(r[12] ?? ''),
    }));

  return {
    targetSpreadsheetUrl: `https://docs.google.com/spreadsheets/d/${targetId}/edit`,
    sourceSpreadsheetUrl: srcId
      ? `https://docs.google.com/spreadsheets/d/${srcId}/edit`
      : cfg.values.SOURCE_SPREADSHEET_URL || '',
    config: {
      writeBack: toBool(cfg.values.WRITE_BACK_SUMBER),
      flagToReview: toBool(cfg.values.KIRIM_FLAG_KE_REVIEW),
      autoReverse: toBool(cfg.values.AUTO_REVERSE_POTONG),
      requirePaid: toBool(cfg.values.REQUIRE_PAID_STATUS),
      requireTglCair: toBool(cfg.values.REQUIRE_TGL_CAIR),
      nextIdSeq: Math.max(1, parseInt(cfg.values.NEXT_ID_SEQ || '1', 10) || 1),
      lastSyncAt: cfg.values.LAST_SYNC_AT || 'Belum pernah',
      lastSyncStatus: cfg.values.LAST_SYNC_STATUS || 'Belum dijalankan',
      validCategories: cfg.values.VALID_CATEGORIES || '',
      exceptionKeywords: cfg.values.EXCEPTION_KEYWORDS || '',
    },
    counts: {
      adaData,
      ndGu,
      ndPotong,
      totalFinal: adaData + ndGu + ndPotong,
      pendingReview: reviews.length,
      skipped: skipRows.filter((r) => String(r[5] ?? r[10] ?? '').trim() !== '').length,
    },
    totals: {
      jumlahAda,
      dppAda,
      ppnAda,
      pphAda,
      bayarAda,
      tfGu,
      tfPot,
      grandTotal: bayarAda + tfGu + tfPot,
    },
    reviews,
    skips,
    logs,
  };
}

export async function toggleConfig(key: ToggleKey, boolVal: boolean): Promise<DashboardPayload> {
  const sheets = getSheetsClient();
  const targetId = getTargetSpreadsheetId();
  const cfg = await loadConfig(sheets, targetId);
  await updateConfigValues(sheets, targetId, cfg, { [key]: boolVal ? 'YA' : 'TIDAK' });
  return fetchDashboardData();
}

export async function fetchMasters() {
  const sheets = getSheetsClient();
  const targetId = getTargetSpreadsheetId();
  const cfg = await loadConfig(sheets, targetId);
  const srcId = getSourceSpreadsheetId(cfg);
  if (!srcId) throw new Error('SOURCE_SPREADSHEET_ID belum diset.');
  const picTab = cfg.values.SOURCE_SHEET_PIC || 'Master PIC Cabang';
  const mapTab = cfg.values.SOURCE_SHEET_MAPPING || 'Master Mapping Ekspedisi';
  const [pics, mapping] = await Promise.all([
    loadPicMap(sheets, srcId, picTab),
    loadMappingData(sheets, srcId, mapTab),
  ]);
  return { pics: pics.list, rules: mapping.rules };
}

export interface NewMappingInput {
  kodeCabang: string;
  vendorSumber: string;
  targetVendor: string;
  polaBayar: string;
  namaTFDirect: string;
  tabTarget: string;
  jenis: string;
  basis: string;
  berlakuMulai?: string;
  catatan?: string;
}

export async function addMasterMappingRule(input: NewMappingInput) {
  const sheets = getSheetsClient();
  const targetId = getTargetSpreadsheetId();
  const cfg = await loadConfig(sheets, targetId);
  const srcId = getSourceSpreadsheetId(cfg);
  if (!srcId) throw new Error('SOURCE_SPREADSHEET_ID belum diset.');

  const mapTab = cfg.values.SOURCE_SHEET_MAPPING || 'Master Mapping Ekspedisi';
  const picTab = cfg.values.SOURCE_SHEET_PIC || 'Master PIC Cabang';
  const existing = await getSheetValues(
    sheets,
    srcId,
    `${quoteSheetName(mapTab)}!B2:C`,
    'FORMATTED_VALUE'
  );
  const nextRow = existing.length + 2;
  await ensureSheetRowCapacity(sheets, srcId, mapTab, nextRow);

  const keyFormula = `=IF(AND(B${nextRow}="",C${nextRow}=""),"",UPPER(TRIM(B${nextRow}))&"|"&UPPER(TRIM(C${nextRow})))`;
  const picFormula = `=IF(E${nextRow}="","",IF(E${nextRow}="DIRECT_VENDOR",F${nextRow},IF(E${nextRow}="REIMBURSE_PIC",IF(B${nextRow}="ALL","[Ikut PIC Cabang]",IFERROR(INDEX(FILTER('${picTab}'!$C$2:$C,'${picTab}'!$A$2:$A=B${nextRow},'${picTab}'!$E$2:$E="AKTIF"),1),"PIC BELUM TERDAFTAR")),"-")))`;

  await sheets.spreadsheets.values.update({
    spreadsheetId: srcId,
    range: `${quoteSheetName(mapTab)}!A${nextRow}:M${nextRow}`,
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [[
        keyFormula,
        input.kodeCabang.trim(),
        input.vendorSumber.trim(),
        (input.targetVendor || input.vendorSumber).trim(),
        input.polaBayar.trim().toUpperCase(),
        input.namaTFDirect.trim(),
        picFormula,
        input.tabTarget.trim(),
        input.jenis.trim(),
        input.basis.trim().toUpperCase(),
        'AKTIF',
        (input.berlakuMulai || '').trim(),
        (input.catatan || '').trim(),
      ]],
    },
  });

  return { ok: true, rowNumber: nextRow };
}

/**
 * Nilai resi yang sebenarnya bukan nomor resi — dipakai PIC sebagai pengisi
 * sementara. Tidak boleh dipakai menilai dua baris sebagai transaksi yang sama,
 * karena dua pengiriman berbeda bisa sama-sama berisi "-".
 */
const RESI_PLACEHOLDER = new Set(['', '-', '--', '.', 'N/A', 'NA', 'NIHIL', 'TIDAK ADA']);

export function resiNyata(resi: string): boolean {
  const s = normKey(resi);
  if (RESI_PLACEHOLDER.has(s)) return false;
  // Minimal ada satu huruf/angka dan panjangnya masuk akal sebagai nomor resi.
  return s.length >= 4 && /[A-Z0-9]/.test(s);
}

/**
 * Menyusun kunci transaksi dari potongan Cabang|Vendor|Nominal|Resi.
 * Sengaja TIDAK memuat No baris sumber maupun tanggal, supaya dua entri berbeda
 * atas satu transaksi yang sama tetap menghasilkan kunci yang identik.
 */
export function bizKey(cabang: string, vendor: string, net: number | string, resi: string): string {
  return [normKey(cabang), normKey(vendor), String(net), normKey(resi).slice(0, 25).trim()].join('|');
}

/** Mengambil kunci transaksi dari SOURCE KEY yang tersimpan di sheet. */
export function bizKeyDariSourceKey(sourceKey: string): string {
  const seg = (sourceKey || '').split('|');
  if (seg.length < 6) return '';
  const resi = seg.slice(5).join('|'); // resi bisa memuat '|' meski jarang
  if (!resiNyata(resi)) return '';
  return bizKey(seg[2], seg[3], seg[4], resi);
}

function parsePeriodeBulan(raw: string): number | null {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return null;
  const num = parseInt(s, 10);
  if (!Number.isNaN(num) && num >= 1 && num <= 12) return num;
  const map: Record<string, number> = {
    jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7,
    agu: 8, agt: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12,
  };
  return map[s.slice(0, 3)] ?? null;
}

function isInPeriode(isoDate: string, bulan: number | null, tahun: number | null): boolean {
  if (!isoDate) return false;
  const m = isoDate.match(/^(\d{4,5})-(\d{2})-(\d{2})/);
  if (!m) return false;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  if (bulan !== null && mo !== bulan) return false;
  if (tahun !== null && y !== tahun) return false;
  return true;
}

export async function runLiveSync(trigger: string, userLabel = 'vercel-web') {
  const sheets = getSheetsClient();
  const targetId = getTargetSpreadsheetId();
  const cfg = await loadConfig(sheets, targetId);
  const nowStr = getWibTimestamp();

  try {
    const srcId = getSourceSpreadsheetId(cfg);
    if (!srcId) {
      throw new Error('SOURCE_SPREADSHEET_ID kosong dan SOURCE_SPREADSHEET_URL di tab CONFIG belum valid.');
    }

    const klaimTab = cfg.values.SOURCE_SHEET_KLAIM || 'Format Baru Klaim';
    const picTab = cfg.values.SOURCE_SHEET_PIC || 'Master PIC Cabang';
    const mapTab = cfg.values.SOURCE_SHEET_MAPPING || 'Master Mapping Ekspedisi';
    const kttTab = cfg.values.SOURCE_SHEET_KODE_TT || 'Kode TT';

    const validCats = (cfg.values.VALID_CATEGORIES || '')
      .split(',')
      .map((s) => normKey(s))
      .filter(Boolean);
    // Daftar kategori yang di-skip (blacklist, dari tab CONFIG: SKIP_CATEGORIES, pisah koma).
    const skipCats = (cfg.values.SKIP_CATEGORIES || '')
      .split(',')
      .map((s) => normKey(s))
      .filter(Boolean);
    const excKeywords = (cfg.values.EXCEPTION_KEYWORDS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const writeBack = toBool(cfg.values.WRITE_BACK_SUMBER);
    const flagToReview = toBool(cfg.values.KIRIM_FLAG_KE_REVIEW);
    const autoReverse = toBool(cfg.values.AUTO_REVERSE_POTONG);
    const requirePaid = toBool(cfg.values.REQUIRE_PAID_STATUS);
    const requireTglCair = toBool(cfg.values.REQUIRE_TGL_CAIR);
    // Filter periode berdasarkan Tanggal Cair Transfer (opsional, dari tab CONFIG).
    // Kosongkan kedua key ini untuk memproses semua periode.
    const filterBulan = parsePeriodeBulan(cfg.values.FILTER_BULAN_CAIR || '');
    const filterTahunRaw = (cfg.values.FILTER_TAHUN_CAIR || '').trim();
    const filterTahun = /^\d{4}$/.test(filterTahunRaw) ? parseInt(filterTahunRaw, 10) : null;
    const periodeActive = filterBulan !== null || filterTahun !== null;
    const periodeLabel =
      [(cfg.values.FILTER_BULAN_CAIR || '').trim(), filterTahunRaw].filter(Boolean).join(' ') ||
      'periode';

    // 1. Baca Master & Existing Keys secara paralel
    const [picData, mapData, kodeTTMap, adaKeysRows, guKeysRows, potKeysRows, revKeysRows, topRows] =
      await Promise.all([
        loadPicMap(sheets, srcId, picTab),
        loadMappingData(sheets, srcId, mapTab),
        loadKodeTTMap(sheets, srcId, kttTab).catch(() => ({} as Record<string, string>)),
        getSheetValues(sheets, targetId, `${quoteSheetName(TABS.ADA_DATA)}!S2:T`, 'FORMATTED_VALUE'),
        getSheetValues(sheets, targetId, `${quoteSheetName(TABS.ND_GU)}!Q2:R`, 'FORMATTED_VALUE'),
        getSheetValues(sheets, targetId, `${quoteSheetName(TABS.ND_POTONG)}!S2:T`, 'FORMATTED_VALUE'),
        getSheetValues(sheets, targetId, `${quoteSheetName(TABS.REVIEW)}!B2:C`, 'FORMATTED_VALUE'),
        getSheetValues(sheets, srcId, `${quoteSheetName(klaimTab)}!A1:AZ25`, 'FORMATTED_VALUE'),
      ]);

    const existingKeys = new Set<string>();
    const existingIds = new Set<string>();

    // Kunci TRANSAKSI (tanpa No baris sumber & tanpa tanggal): Cabang|Vendor|Nominal|Resi.
    // Sheet sumber bersifat append-only demi audit trail, sehingga satu transaksi
    // yang sama bisa diinput dua kali oleh orang berbeda dengan No berbeda. SOURCE KEY
    // memuat No, jadi kedua baris itu tampak berbeda dan keduanya ikut terkonversi —
    // membuat nominalnya terhitung dua kali. Peta ini mengenali pasangan tersebut.
    const existingBiz = new Map<string, string>();
    [adaKeysRows, guKeysRows, potKeysRows, revKeysRows].forEach((rows) => {
      rows.forEach((r) => {
        const id = String(r[0] ?? '').trim();
        const k = String(r[1] ?? '').trim();
        if (id) existingIds.add(id);
        if (k) existingKeys.add(k);
        const biz = bizKeyDariSourceKey(k);
        if (biz && !existingBiz.has(biz)) existingBiz.set(biz, id || '(tanpa ID)');
      });
    });

    // 2. Temukan baris header dinamis di Format Baru Klaim
    let headerRowIdx = -1; // 1-based
    for (let i = 0; i < topRows.length; i++) {
      const lowered = topRows[i].map((c) => String(c ?? '').trim().toLowerCase());
      if (lowered.includes('kategori biaya') && lowered.includes('nama vendor/supplier')) {
        headerRowIdx = i + 1;
        break;
      }
    }
    if (headerRowIdx === -1) {
      throw new Error(`Header tabel di tab "${klaimTab}" tidak ditemukan pada 25 baris pertama.`);
    }

    const col = buildHeaderMap(topRows[headerRowIdx - 1]);
    const lastColLetter = colIndexToLetter(Math.max(topRows[headerRowIdx - 1].length - 1, 24));
    const dataRows = await getSheetValues(
      sheets,
      srcId,
      `${quoteSheetName(klaimTab)}!A${headerRowIdx + 1}:${lastColLetter}`,
      'FORMATTED_VALUE'
    );

    if (dataRows.length === 0) {
      return { ok: true, summaryText: 'Tidak ada baris data di Format Baru Klaim.', stats: null };
    }

    const buktiColIdx = col['bukti nota / resi'];
    const buktiUrls =
      buktiColIdx !== undefined
        ? await getColumnUrls(sheets, srcId, klaimTab, buktiColIdx, headerRowIdx + 1, dataRows.length)
        : [];

    const wbIdCol = col['id pantau ekspedisi'];
    const wbStatusCol = col['status konversi'];
    const wbIds: string[][] = dataRows.map((r) => [wbIdCol !== undefined ? String(r[wbIdCol] ?? '') : '']);
    const wbStatuses: string[][] = dataRows.map((r) => [
      wbStatusCol !== undefined ? String(r[wbStatusCol] ?? '') : '',
    ]);
    let wbDirty = false;

    let nextSeq = Math.max(1, parseInt(cfg.values.NEXT_ID_SEQ || '1', 10) || 1);
    const adaOut: OutputItem[] = [];
    const guOut: OutputItem[] = [];
    const potOut: OutputItem[] = [];
    const revOut: (string | number | boolean)[][] = [];
    const skipOut: (string | number)[][] = [];
    let dupCount = 0;
    let scannedCount = 0;
    let yearInferredCount = 0;

    const getVal = (row: unknown[], key: string): string => {
      const idx = col[key];
      return idx !== undefined ? String(row[idx] ?? '').trim() : '';
    };

    for (let i = 0; i < dataRows.length; i++) {
      const row = dataRows[i];
      const noSumber = getVal(row, 'no');
      const cabang = getVal(row, 'cabang');
      const vendor = getVal(row, 'nama vendor/supplier');
      const kategori = getVal(row, 'kategori biaya');
      const deskripsi = getVal(row, 'deskripsi transaksi');
      const net = Math.round(parseNumber(getVal(row, 'total bersih klaim (rp)')));

      if (!cabang && !vendor && !kategori && net === 0) continue;
      scannedCount++;

      const pic = getVal(row, 'nama pic');
      const noDok = getVal(row, 'no. dokumen / resi / nota');
      const verifikasi = getVal(row, 'verifikasi finance');
      const pTglTrans = parseDate(getVal(row, 'tgl transaksi'));
      const pTglAju = parseDate(getVal(row, 'tgl pengajuan'));
      // Banyak baris menulis Tanggal Cair Transfer tanpa tahun (mis. "11/12").
      // Tahunnya diambil dari Tgl Transaksi, lalu Tgl Pengajuan sebagai cadangan.
      const refTahunCair = pTglTrans.date || pTglAju.date || null;
      const pTglCair = parseDate(getVal(row, 'tanggal cair transfer'), refTahunCair);
      if (pTglCair.yearInferred) yearInferredCount++;
      const kodeTT = normKodeTT(getVal(row, 'kode tt'));
      const existingSourceId = wbIdCol !== undefined ? String(row[wbIdCol] ?? '').trim() : '';

      const sourceKey = [
        noSumber || `R${headerRowIdx + 1 + i}`,
        pTglTrans.isoDate,
        normKey(cabang),
        normKey(vendor),
        String(net),
        // .trim() wajib: pemotongan 25 karakter bisa menyisakan spasi di ujung,
        // sedangkan kunci yang dibaca ulang dari sheet selalu di-trim. Tanpa ini
        // baris yang resinya berspasi tepat di karakter ke-25 lolos dari
        // pemeriksaan duplikat dan tersalin ulang setiap sinkronisasi.
        normKey(noDok).slice(0, 25).trim(),
      ].join('|');

      if (existingKeys.has(sourceKey) || (existingSourceId && existingIds.has(existingSourceId))) {
        dupCount++;
        continue;
      }

      // Filter skip dasar
      let skipReason = '';
      if (!vendor) skipReason = 'Vendor kosong';
      else if (deskripsi.toUpperCase() === 'CONTOH' || pic.toUpperCase() === 'CONTOH')
        skipReason = 'Baris contoh';
      else if (validCats.length > 0 && !validCats.includes(normKey(kategori)))
        skipReason = `Non-Kategori (${kategori || 'Kosong'})`;
      else if (skipCats.length > 0 && skipCats.includes(normKey(kategori)))
        skipReason = `Kategori Dikecualikan (${kategori})`;
      else if (requirePaid && verifikasi.toLowerCase() !== 'paid')
        skipReason = `Belum Paid (${verifikasi || 'Kosong'})`;
      else if (requireTglCair && !pTglCair.date)
        skipReason = pTglCair.yearMissing
          ? 'Tgl Cair tanpa tahun & tidak ada acuan Tgl Transaksi/Pengajuan'
          : pTglCair.badYear
          ? 'Typo Tahun Tgl Cair'
          : 'Belum ada Tanggal Cair Transfer';
      else if (net <= 0) skipReason = 'Nominal <= 0';
      else if (periodeActive && !isInPeriode(pTglCair.isoDate, filterBulan, filterTahun))
        skipReason = `Luar Periode (${periodeLabel})`;

      // Duplikat TRANSAKSI: baris lain dengan Cabang+Vendor+Nominal+Resi yang sama
      // sudah terkonversi, hanya No baris sumbernya berbeda. Diperiksa paling akhir
      // supaya baris yang memang belum layak konversi tidak salah dilabeli duplikat.
      const kunciBiz = resiNyata(noDok) ? bizKey(cabang, vendor, net, noDok) : '';
      if (!skipReason && kunciBiz && existingBiz.has(kunciBiz)) {
        skipReason = `Duplikat transaksi — sudah terkonversi sebagai ${existingBiz.get(kunciBiz)}`;
      }

      if (skipReason) {
        skipOut.push([
          sourceKey,
          noSumber,
          pTglCair.displayDate,
          cabang,
          pic,
          kategori,
          vendor,
          deskripsi,
          net,
          verifikasi,
          kodeTT ? `'${kodeTT}` : '',
          skipReason,
          nowStr,
        ]);
        if (writeBack && wbStatusCol !== undefined && !existingSourceId) {
          wbStatuses[i][0] = skipReason.startsWith('Non-Kategori') ? 'Non-Kategori' : 'Di-Skip';
          wbDirty = true;
        }
        continue;
      }

      // Lookup komposit Cabang+Vendor -> ALL+Vendor
      const tglRef = pTglCair.date || pTglTrans.date || null;
      const mapMatch = resolveMapping(mapData.index, cabang, vendor, tglRef);
      if (mapMatch.rule && (mapMatch.rule.tabTarget === 'SKIP' || mapMatch.rule.jenis === 'NON PAJAK')) {
        skipOut.push([
          sourceKey,
          noSumber,
          pTglCair.displayDate,
          cabang,
          pic,
          kategori,
          vendor,
          deskripsi,
          net,
          verifikasi,
          kodeTT ? `'${kodeTT}` : '',
          'Vendor di-SKIP (Master Mapping)',
          nowStr,
        ]);
        if (writeBack && wbStatusCol !== undefined && !existingSourceId) {
          wbStatuses[i][0] = 'Skip (Master)';
          wbDirty = true;
        }
        continue;
      }

      const fotoUrl = buktiUrls[i] || '';
      const bulan = getBulanIndo(pTglCair.date);
      const idPE = `PE-${String(nextSeq).padStart(4, '0')}`;
      nextSeq++;

      const flags: string[] = [];
      if (pTglCair.badYear || pTglTrans.badYear) flags.push('CEK TANGGAL (TYPO TAHUN)');

      const kttNamaTF = kodeTT ? kodeTTMap[kodeTT] || '' : '';
      let masterNamaTF = '';
      let metodeMapping = mapMatch.method;
      const targetTab = mapMatch.rule ? mapMatch.rule.tabTarget : TABS.ADA_DATA;
      const jenis = mapMatch.rule ? mapMatch.rule.jenis : 'POTONG 23 NON PPN';
      const basis = mapMatch.rule ? mapMatch.rule.basis : 'CEK_MANUAL';
      const namaEkspedisi = mapMatch.rule ? mapMatch.rule.targetVendor : vendor;

      if (!mapMatch.rule) {
        flags.push('PERLU MAPPING');
      } else {
        if (mapMatch.rule.polaBayar === 'DIRECT_VENDOR') {
          masterNamaTF = isPlaceholder(mapMatch.rule.namaTFDirect) ? '' : mapMatch.rule.namaTFDirect;
        } else if (mapMatch.rule.polaBayar === 'REIMBURSE_PIC') {
          masterNamaTF = picData.map[normKey(cabang)] || '';
          if (!masterNamaTF) flags.push('PIC BELUM TERDAFTAR');
        }
        if (mapMatch.rule.catatan.toUpperCase().includes('NEED TO REVIEW')) {
          flags.push('NEED TO REVIEW (MASTER)');
        }
        if (basis === 'CEK_MANUAL') flags.push('CEK_MANUAL');
      }

      let finalNamaTF = '';
      if (kttNamaTF) {
        finalNamaTF = kttNamaTF;
        metodeMapping += '+KODE_TT';
        if (masterNamaTF && !isSameRecipient(kttNamaTF, masterNamaTF)) {
          flags.push('BEDA NAMA TF');
        }
      } else if (masterNamaTF) {
        finalNamaTF = masterNamaTF;
        metodeMapping += '+MASTER_TF';
      } else {
        finalNamaTF = pic;
        flags.push('NAMA TF BELUM PASTI');
      }

      const descLow = deskripsi.toLowerCase();
      if (excKeywords.some((kw) => kw && descLow.includes(kw))) {
        flags.push('CEK RESI (KHUSUS)');
      }

      let jumlahInput = net;
      if (isJenisPotong(jenis) && autoReverse && basis === 'SUDAH_NET') {
        jumlahInput = reverseGross(net, jenis);
        if (net >= 10000 && net % 5000 === 0 && jumlahInput % 500 !== 0) {
          flags.push('CEK BRUTO/NET');
        }
      }

      const flagStr = flags.join(' | ');
      const sendToReview = flagToReview && flags.length > 0;

      if (sendToReview) {
        revOut.push([
          false,
          idPE,
          sourceKey,
          noSumber,
          cabang,
          pic,
          pTglCair.displayDate,
          vendor,
          namaEkspedisi,
          finalNamaTF,
          deskripsi,
          net,
          jumlahInput,
          targetTab,
          jenis,
          basis,
          kodeTT ? `'${kodeTT}` : '',
          extractFotoFormula(fotoUrl),
          flagStr,
          kttNamaTF,
          masterNamaTF,
          bulan,
          'MENUNGGU_REVIEW',
          nowStr,
        ]);
        if (writeBack && wbIdCol !== undefined) {
          wbIds[i][0] = idPE;
          wbStatuses[i][0] = `Review: ${flagStr.slice(0, 60)}`;
          wbDirty = true;
        }
      } else {
        const outItem: OutputItem = {
          namaEkspedisi,
          namaTF: finalNamaTF,
          tanggalTF: pTglCair.displayDate,
          keterangan: deskripsi,
          jenis,
          jumlahInput,
          kodeTT,
          bulan,
          fotoUrl,
          idPE,
          sourceKey,
          noSumber,
          cabang,
          metodeMapping,
          flagStr,
          syncAt: nowStr,
        };
        if (targetTab === TABS.ND_GU || jenis === 'NON DATA - GU') guOut.push(outItem);
        else if (targetTab === TABS.ND_POTONG || jenis === 'NON DATA - POTONG') potOut.push(outItem);
        else adaOut.push(outItem);

        if (writeBack && wbIdCol !== undefined) {
          wbIds[i][0] = idPE;
          wbStatuses[i][0] = 'Terkonversi';
          wbDirty = true;
        }
      }

      existingKeys.add(sourceKey);
      existingIds.add(idPE);
      // Daftarkan kunci transaksinya supaya entri kembar berikutnya — baik dalam
      // sinkronisasi ini maupun yang berikutnya — langsung dikenali.
      if (kunciBiz && !existingBiz.has(kunciBiz)) existingBiz.set(kunciBiz, idPE);
    }

    // 3. Tulis output ke 3 tab target
    await writeTargetBatches(sheets, targetId, adaOut, guOut, potOut);

    // 4. Append REVIEW & FLAG
    if (revOut.length > 0) {
      const revExist = await getSheetValues(
        sheets,
        targetId,
        `${quoteSheetName(TABS.REVIEW)}!B2:B`,
        'UNFORMATTED_VALUE'
      );
      const revStart = revExist.length + 2;
      await ensureSheetRowCapacity(sheets, targetId, TABS.REVIEW, revStart + revOut.length);
      await sheets.spreadsheets.values.update({
        spreadsheetId: targetId,
        range: `${quoteSheetName(TABS.REVIEW)}!A${revStart}:X${revStart + revOut.length - 1}`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: revOut },
      });
    }

    // 5. Refresh DI-SKIP
    await clearSheetDataRows(sheets, targetId, TABS.SKIP, 'M');
    if (skipOut.length > 0) {
      await ensureSheetRowCapacity(sheets, targetId, TABS.SKIP, 1 + skipOut.length);
      await sheets.spreadsheets.values.update({
        spreadsheetId: targetId,
        range: `${quoteSheetName(TABS.SKIP)}!A2:M${1 + skipOut.length}`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: skipOut },
      });
    }

    // 6. Optional Write-back ke file sumber
    if (writeBack && wbDirty) {
      const wbData: sheets_v4.Schema$ValueRange[] = [];
      const rowStart = headerRowIdx + 1;
      const rowEnd = headerRowIdx + dataRows.length;
      if (wbIdCol !== undefined) {
        const L = colIndexToLetter(wbIdCol);
        wbData.push({
          range: `${quoteSheetName(klaimTab)}!${L}${rowStart}:${L}${rowEnd}`,
          values: wbIds,
        });
      }
      if (wbStatusCol !== undefined) {
        const L = colIndexToLetter(wbStatusCol);
        wbData.push({
          range: `${quoteSheetName(klaimTab)}!${L}${rowStart}:${L}${rowEnd}`,
          values: wbStatuses,
        });
      }
      if (wbData.length > 0) {
        await sheets.spreadsheets.values.batchUpdate({
          spreadsheetId: srcId,
          requestBody: { valueInputOption: 'USER_ENTERED', data: wbData },
        });
      }
    }

    const totalFinal = adaOut.length + guOut.length + potOut.length;
    const statusMsg = `OK (${totalFinal} final, ${revOut.length} review, ${dupCount} duplikat diabaikan)`;
    await updateConfigValues(sheets, targetId, cfg, {
      NEXT_ID_SEQ: nextSeq,
      LAST_SYNC_AT: nowStr,
      LAST_SYNC_STATUS: statusMsg,
    });

    await sheets.spreadsheets.values.append({
      spreadsheetId: targetId,
      range: `${quoteSheetName(TABS.LOG)}!A:M`,
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      requestBody: {
        values: [[
          nowStr,
          trigger,
          userLabel,
          scannedCount,
          adaOut.length,
          guOut.length,
          potOut.length,
          revOut.length,
          skipOut.length,
          dupCount,
          writeBack ? 'YA' : 'TIDAK',
          'OK',
          statusMsg,
        ]],
      },
    });

    return {
      ok: true,
      summaryText: statusMsg,
      stats: {
        scanned: scannedCount,
        ada: adaOut.length,
        gu: guOut.length,
        pot: potOut.length,
        rev: revOut.length,
        skip: skipOut.length,
        dup: dupCount,
        tahunDariAcuan: yearInferredCount,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await updateConfigValues(sheets, targetId, cfg, {
      LAST_SYNC_STATUS: `ERROR: ${msg.slice(0, 120)}`,
    }).catch(() => {});
    await sheets.spreadsheets.values
      .append({
        spreadsheetId: targetId,
        range: `${quoteSheetName(TABS.LOG)}!A:M`,
        valueInputOption: 'USER_ENTERED',
        requestBody: {
          values: [[nowStr, trigger, userLabel, 0, 0, 0, 0, 0, 0, 0, '-', 'ERROR', msg.slice(0, 200)]],
        },
      })
      .catch(() => {});
    throw err;
  }
}

export interface ReviewDecision {
  rowNumber: number;
  action: 'APPROVE' | 'SKIP';
  namaEkspedisi?: string;
  namaTF?: string;
  jumlahInput?: number;
  tabTarget?: string;
  jenis?: string;
}

export async function processReviewDecisions(decisions: ReviewDecision[], userLabel = 'vercel-web') {
  if (!decisions.length) {
    return { ok: true, approved: 0, skipped: 0, summaryText: 'Tidak ada baris dipilih.' };
  }

  const sheets = getSheetsClient();
  const targetId = getTargetSpreadsheetId();
  const cfg = await loadConfig(sheets, targetId);
  const nowStr = getWibTimestamp();

  const revRows = await getSheetValues(
    sheets,
    targetId,
    `${quoteSheetName(TABS.REVIEW)}!A2:X`,
    'FORMULA'
  );

  const adaOut: OutputItem[] = [];
  const guOut: OutputItem[] = [];
  const potOut: OutputItem[] = [];
  const updateRanges: sheets_v4.Schema$ValueRange[] = [];
  const wbMap: Record<string, string> = {};
  let approved = 0;
  let skipped = 0;

  for (const dec of decisions) {
    const idx = dec.rowNumber - 2;
    if (idx < 0 || idx >= revRows.length) continue;
    const r = revRows[idx];
    const currentStatus = String(r[22] ?? '').trim().toUpperCase();
    if (currentStatus !== 'MENUNGGU_REVIEW') continue;

    const idPE = String(r[1] ?? '').trim();
    const sourceKey = String(r[2] ?? '').trim();
    const noSumber = String(r[3] ?? '').trim();
    const cabang = String(r[4] ?? '').trim();
    const tglTF = String(r[6] ?? '').trim();
    const vendorSumber = String(r[7] ?? '').trim();
    const namaEkspedisi = (dec.namaEkspedisi ?? String(r[8] ?? vendorSumber)).trim() || vendorSumber;
    const namaTF = (dec.namaTF ?? String(r[9] ?? '')).trim();
    const keterangan = String(r[10] ?? '').trim();
    const totalBersih = Math.round(parseNumber(r[11]));
    const jumlahInput = Math.round(dec.jumlahInput ?? parseNumber(r[12])) || totalBersih;
    const tabTarget = (dec.tabTarget ?? String(r[13] ?? TABS.ADA_DATA)).trim();
    const jenis = (dec.jenis ?? String(r[14] ?? 'NON DATA - GU')).trim();
    const kodeTT = normKodeTT(r[16]);
    const fotoUrl = extractUrlFromHyperlinkFormula(String(r[17] ?? ''));
    const bulan = String(r[21] ?? '').trim();

    if (dec.action === 'SKIP' || tabTarget === 'SKIP' || jenis === 'NON PAJAK') {
      updateRanges.push({
        range: `${quoteSheetName(TABS.REVIEW)}!A${dec.rowNumber}`,
        values: [[false]],
      });
      updateRanges.push({
        range: `${quoteSheetName(TABS.REVIEW)}!W${dec.rowNumber}:X${dec.rowNumber}`,
        values: [['DI_SKIP', nowStr]],
      });
      skipped++;
      if (idPE) wbMap[idPE] = 'Di-Skip (Review)';
      continue;
    }

    const item: OutputItem = {
      namaEkspedisi,
      namaTF,
      tanggalTF: tglTF,
      keterangan,
      jenis,
      jumlahInput,
      kodeTT,
      bulan,
      fotoUrl,
      idPE,
      sourceKey,
      noSumber,
      cabang,
      metodeMapping: 'APPROVED_REVIEW',
      flagStr: 'Approved via Web App',
      syncAt: nowStr,
    };

    if (tabTarget === TABS.ND_GU || jenis === 'NON DATA - GU') guOut.push(item);
    else if (tabTarget === TABS.ND_POTONG || jenis === 'NON DATA - POTONG') potOut.push(item);
    else adaOut.push(item);

    // Update nilai editable & status pada tab REVIEW & FLAG
    updateRanges.push({
      range: `${quoteSheetName(TABS.REVIEW)}!A${dec.rowNumber}`,
      values: [[false]],
    });
    updateRanges.push({
      range: `${quoteSheetName(TABS.REVIEW)}!I${dec.rowNumber}:J${dec.rowNumber}`,
      values: [[namaEkspedisi, namaTF]],
    });
    updateRanges.push({
      range: `${quoteSheetName(TABS.REVIEW)}!M${dec.rowNumber}:O${dec.rowNumber}`,
      values: [[jumlahInput, tabTarget, jenis]],
    });
    updateRanges.push({
      range: `${quoteSheetName(TABS.REVIEW)}!W${dec.rowNumber}:X${dec.rowNumber}`,
      values: [['APPROVED', nowStr]],
    });

    approved++;
    if (idPE) wbMap[idPE] = 'Terkonversi (Approved)';
  }

  await writeTargetBatches(sheets, targetId, adaOut, guOut, potOut);
  if (updateRanges.length > 0) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: targetId,
      requestBody: { valueInputOption: 'USER_ENTERED', data: updateRanges },
    });
  }

  // Write-back status ke file sumber jika toggle YA
  if (toBool(cfg.values.WRITE_BACK_SUMBER) && Object.keys(wbMap).length > 0) {
    const srcId = getSourceSpreadsheetId(cfg);
    if (srcId) {
      const klaimTab = cfg.values.SOURCE_SHEET_KLAIM || 'Format Baru Klaim';
      const top = await getSheetValues(sheets, srcId, `${quoteSheetName(klaimTab)}!A1:AZ25`, 'FORMATTED_VALUE');
      let hRow = -1;
      for (let i = 0; i < top.length; i++) {
        const lo = top[i].map((c) => String(c ?? '').trim().toLowerCase());
        if (lo.includes('id pantau ekspedisi') && lo.includes('status konversi')) {
          hRow = i + 1;
          break;
        }
      }
      if (hRow !== -1) {
        const hdr = buildHeaderMap(top[hRow - 1]);
        const cId = hdr['id pantau ekspedisi'];
        const cSt = hdr['status konversi'];
        const idLetter = colIndexToLetter(cId);
        const stLetter = colIndexToLetter(cSt);
        const [ids, sts] = await Promise.all([
          getSheetValues(sheets, srcId, `${quoteSheetName(klaimTab)}!${idLetter}${hRow + 1}:${idLetter}`, 'FORMATTED_VALUE'),
          getSheetValues(sheets, srcId, `${quoteSheetName(klaimTab)}!${stLetter}${hRow + 1}:${stLetter}`, 'FORMATTED_VALUE'),
        ]);
        const outSt: string[][] = [];
        let dirty = false;
        for (let i = 0; i < ids.length; i++) {
          const id = String(ids[i]?.[0] ?? '').trim();
          const cur = String(sts[i]?.[0] ?? '');
          if (id && wbMap[id]) {
            outSt.push([wbMap[id]]);
            dirty = true;
          } else {
            outSt.push([cur]);
          }
        }
        if (dirty) {
          await sheets.spreadsheets.values.update({
            spreadsheetId: srcId,
            range: `${quoteSheetName(klaimTab)}!${stLetter}${hRow + 1}:${stLetter}${hRow + outSt.length}`,
            valueInputOption: 'USER_ENTERED',
            requestBody: { values: outSt },
          });
        }
      }
    }
  }

  await sheets.spreadsheets.values.append({
    spreadsheetId: targetId,
    range: `${quoteSheetName(TABS.LOG)}!A:M`,
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [[
        nowStr,
        'APPROVE_REVIEW',
        userLabel,
        approved + skipped,
        adaOut.length,
        guOut.length,
        potOut.length,
        0,
        skipped,
        0,
        toBool(cfg.values.WRITE_BACK_SUMBER) ? 'YA' : 'TIDAK',
        'OK',
        `Approved ${approved}, Di-Skip ${skipped}`,
      ]],
    },
  });

  return {
    ok: true,
    approved,
    skipped,
    summaryText: `Approved: ${approved} baris | Di-Skip: ${skipped} baris.`,
  };
}

export interface ResetResult {
  ok: true;
  cleared: {
    adaData: number;
    nonDataGu: number;
    nonDataPotong: number;
    review: number;
    skip: number;
    log: number;
  };
  total: number;
  summaryText: string;
}

/**
 * Mengosongkan seluruh data hasil di spreadsheet target (baris 2 ke bawah) lalu
 * mereset NEXT_ID_SEQ ke 1, supaya sync berikutnya mulai benar-benar dari awal.
 * Header (baris 1), tab CONFIG, Master Mapping, dan file sumber TIDAK disentuh.
 */
export async function resetAllData(includeLog = false): Promise<ResetResult> {
  const sheets = getSheetsClient();
  const targetId = getTargetSpreadsheetId();
  const cfg = await loadConfig(sheets, targetId);
  const nowStr = getWibTimestamp();

  const [adaRows, guRows, potRows, revRows, skipRows, logRows] = await Promise.all([
    getSheetValues(sheets, targetId, `${quoteSheetName(TABS.ADA_DATA)}!A2:A`, 'UNFORMATTED_VALUE'),
    getSheetValues(sheets, targetId, `${quoteSheetName(TABS.ND_GU)}!A2:A`, 'UNFORMATTED_VALUE'),
    getSheetValues(sheets, targetId, `${quoteSheetName(TABS.ND_POTONG)}!A2:A`, 'UNFORMATTED_VALUE'),
    getSheetValues(sheets, targetId, `${quoteSheetName(TABS.REVIEW)}!B2:B`, 'UNFORMATTED_VALUE'),
    getSheetValues(sheets, targetId, `${quoteSheetName(TABS.SKIP)}!B2:B`, 'UNFORMATTED_VALUE'),
    getSheetValues(sheets, targetId, `${quoteSheetName(TABS.LOG)}!A2:A`, 'UNFORMATTED_VALUE'),
  ]);

  const cleared = {
    adaData: adaRows.length,
    nonDataGu: guRows.length,
    nonDataPotong: potRows.length,
    review: revRows.length,
    skip: skipRows.length,
    log: includeLog ? logRows.length : 0,
  };

  await clearSheetDataRows(sheets, targetId, TABS.ADA_DATA, 'Y');
  await clearSheetDataRows(sheets, targetId, TABS.ND_GU, 'W');
  await clearSheetDataRows(sheets, targetId, TABS.ND_POTONG, 'Y');
  await clearSheetDataRows(sheets, targetId, TABS.REVIEW, 'X');
  await clearSheetDataRows(sheets, targetId, TABS.SKIP, 'M');
  if (includeLog) {
    await clearSheetDataRows(sheets, targetId, TABS.LOG, 'M');
  }

  await updateConfigValues(sheets, targetId, cfg, {
    NEXT_ID_SEQ: 1,
    LAST_SYNC_AT: nowStr,
    LAST_SYNC_STATUS: 'RESET DATA - semua tab output dikosongkan',
  });

  const total =
    cleared.adaData +
    cleared.nonDataGu +
    cleared.nonDataPotong +
    cleared.review +
    cleared.skip +
    cleared.log;

  return {
    ok: true,
    cleared,
    total,
    summaryText: `${total} baris dihapus (ADA DATA ${cleared.adaData}, NON DATA GU ${cleared.nonDataGu}, NON DATA POTONG ${cleared.nonDataPotong}, REVIEW ${cleared.review}, DI-SKIP ${cleared.skip}${includeLog ? `, LOG ${cleared.log}` : ''}). NEXT_ID_SEQ direset ke 1.`,
  };
}
