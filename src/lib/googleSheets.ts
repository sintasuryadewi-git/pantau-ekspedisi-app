import { google, sheets_v4 } from 'googleapis';

let cachedSheets: sheets_v4.Sheets | null = null;

export function getTargetSpreadsheetId(): string {
  const id = (process.env.TARGET_SPREADSHEET_ID || '').trim();
  if (!id) {
    throw new Error('TARGET_SPREADSHEET_ID belum diisi di Environment Variables Vercel.');
  }
  return id;
}

export function extractSpreadsheetIdFromUrl(urlOrId: string): string {
  const s = (urlOrId || '').trim();
  if (!s) return '';
  const match = s.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (match) return match[1];
  return s;
}

export function getSheetsClient(): sheets_v4.Sheets {
  if (cachedSheets) return cachedSheets;

  const clientEmail = (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim();
  let privateKey = process.env.GOOGLE_PRIVATE_KEY || '';

  if (!clientEmail || !privateKey) {
    throw new Error(
      'GOOGLE_SERVICE_ACCOUNT_EMAIL dan GOOGLE_PRIVATE_KEY belum diisi di Environment Variables Vercel.'
    );
  }

  // Handle escaped newlines dan tanda kutip pembungkus yang sering terjadi saat copy-paste ke Vercel
  privateKey = privateKey.trim();
  if (
    (privateKey.startsWith('"') && privateKey.endsWith('"')) ||
    (privateKey.startsWith("'") && privateKey.endsWith("'"))
  ) {
    privateKey = privateKey.slice(1, -1);
  }
  privateKey = privateKey.replace(/\\n/g, '\n');

  const auth = new google.auth.JWT({
    email: clientEmail,
    key: privateKey,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  cachedSheets = google.sheets({ version: 'v4', auth });
  return cachedSheets;
}

export function colIndexToLetter(colIdxZeroBased: number): string {
  let n = colIdxZeroBased + 1;
  let letter = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
}

export function quoteSheetName(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

/**
 * Mengambil seluruh baris dari tab dengan opsi rendering tertentu.
 */
export async function getSheetValues(
  sheets: sheets_v4.Sheets,
  spreadsheetId: string,
  range: string,
  valueRenderOption: 'UNFORMATTED_VALUE' | 'FORMATTED_VALUE' | 'FORMULA' = 'FORMATTED_VALUE'
): Promise<(string | number | boolean | null | undefined)[][]> {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range,
    valueRenderOption,
    dateTimeRenderOption: 'FORMATTED_STRING',
  });
  return (res.data.values || []) as (string | number | boolean | null | undefined)[][];
}

/**
 * Mengambil URL tautan dari kolom Bukti Nota / Resi — mendukung formula =HYPERLINK(...)
 * maupun hyperlink rich-text (Ctrl+K).
 */
export async function getColumnUrls(
  sheets: sheets_v4.Sheets,
  spreadsheetId: string,
  sheetName: string,
  colIdxZeroBased: number,
  startRowOneBased: number,
  rowCount: number
): Promise<string[]> {
  if (rowCount <= 0) return [];
  const colLetter = colIndexToLetter(colIdxZeroBased);
  const endRow = startRowOneBased + rowCount - 1;
  const range = `${quoteSheetName(sheetName)}!${colLetter}${startRowOneBased}:${colLetter}${endRow}`;

  try {
    const meta = await sheets.spreadsheets.get({
      spreadsheetId,
      ranges: [range],
      fields: 'sheets.data.rowData.values(hyperlink,userEnteredValue.formulaValue,formattedValue)',
    });
    const rowData = meta.data.sheets?.[0]?.data?.[0]?.rowData || [];
    const urls: string[] = [];
    for (let i = 0; i < rowCount; i++) {
      const cell = rowData[i]?.values?.[0];
      if (!cell) {
        urls.push('');
        continue;
      }
      if (cell.hyperlink) {
        urls.push(cell.hyperlink.trim());
        continue;
      }
      const formula = cell.userEnteredValue?.formulaValue || '';
      const fMatch = formula.match(/HYPERLINK\(\s*"([^"]+)"/i);
      if (fMatch) {
        urls.push(fMatch[1].trim());
        continue;
      }
      const fv = (cell.formattedValue || '').trim();
      urls.push(/^https?:\/\//i.test(fv) ? fv : '');
    }
    return urls;
  } catch {
    // Fallback ringan ke values.get FORMULA
    const vals = await getSheetValues(sheets, spreadsheetId, range, 'FORMULA');
    return Array.from({ length: rowCount }, (_, i) => {
      const raw = String(vals[i]?.[0] ?? '').trim();
      const m = raw.match(/HYPERLINK\(\s*"([^"]+)"/i);
      if (m) return m[1].trim();
      return /^https?:\/\//i.test(raw) ? raw : '';
    });
  }
}

/**
 * Memastikan jumlah baris grid cukup sebelum melakukan batch write ke baris tertentu.
 */
export async function ensureSheetRowCapacity(
  sheets: sheets_v4.Sheets,
  spreadsheetId: string,
  sheetName: string,
  requiredRowCount: number
): Promise<number> {
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties(sheetId,title,gridProperties.rowCount)',
  });
  const target = (meta.data.sheets || []).find((s) => s.properties?.title === sheetName);
  if (!target || target.properties?.sheetId == null) {
    throw new Error(`Tab "${sheetName}" tidak ditemukan di spreadsheet.`);
  }
  const sheetId = target.properties.sheetId;
  const currentRows = target.properties.gridProperties?.rowCount || 0;
  if (requiredRowCount > currentRows) {
    const addCount = requiredRowCount - currentRows + 50;
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [
          {
            appendDimension: {
              sheetId,
              dimension: 'ROWS',
              length: addCount,
            },
          },
        ],
      },
    });
  }
  return sheetId;
}

export async function clearSheetDataRows(
  sheets: sheets_v4.Sheets,
  spreadsheetId: string,
  sheetName: string,
  lastColLetter: string
): Promise<void> {
  await sheets.spreadsheets.values.clear({
    spreadsheetId,
    range: `${quoteSheetName(sheetName)}!A2:${lastColLetter}`,
  });
}
