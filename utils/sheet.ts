import type { Job, JobStatus, SavedRow } from './type';

const COLUMNS: (keyof Job)[] = [
  'id', 'company', 'role', 'link', 'location', 'source', 'channel',
  'status', 'dateSaved', 'dateApplied', 'lastEmailDate', 'notes', 'workMode',
];

const STATUSES: JobStatus[] = ['saved', 'applied', 'interview', 'offer', 'rejected', 'ghosted'];
const CHANNELS = ['portal', 'referral', 'cold_email'];
const WORK_MODES = ['remote', 'hybrid', 'on-site'];

// Bump when the styling below changes, so existing Sheets get restyled once
const STYLE_VERSION = 1;

// "Hong Kong · Remote" → remote, "Bengaluru" → on-site
export function workModeOf(location: string): string {
  if (/remote/i.test(location)) return 'remote';
  if (/hybrid/i.test(location)) return 'hybrid';
  return location.trim() ? 'on-site' : '';
}

export async function getOrCreateSheet(token: string): Promise<string> {
  const { sheetId } = await browser.storage.local.get('sheetId');
  if (typeof sheetId === 'string') {
    await ensureStyled(token, sheetId);
    return sheetId;
  }

  // After a reinstall, find the Jabeda Sheet already in Drive instead of making a new one
  const q = encodeURIComponent(
    "name='Jabeda' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
  );
  const found = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=createdTime&fields=files(id)`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const { files = [] }: { files?: { id: string }[] } = await found.json();
  const existing = files[0]?.id;
  if (existing) {
    await browser.storage.local.set({ sheetId: existing });
    await ensureStyled(token, existing);
    return existing;
  }

  const res = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: { title: 'Jabeda' },
      sheets: [{
        properties: { title: 'Jobs' },
        data: [{
          rowData: [{
            values: COLUMNS.map((c) => ({ userEnteredValue: { stringValue: c } })),
          }],
        }],
      }],
    }),
  });
  const data: { spreadsheetId: string } = await res.json();
  await browser.storage.local.set({ sheetId: data.spreadsheetId });
  await ensureStyled(token, data.spreadsheetId);
  return data.spreadsheetId;
}

export async function appendJob(token: string, sheetId: string, job: Job): Promise<void> {
  const row = COLUMNS.map((c) => (c === 'workMode' ? job.workMode || workModeOf(job.location) : job[c] ?? ''));
  // INSERT_ROWS: always add a new row at the end, never write over an existing one
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Jobs!A:M:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [row] }),
    },
  );
  if (!res.ok) throw new Error(`Sheet append failed: ${res.status} ${await res.text()}`);
}

export async function getSavedJobs(token: string, sheetId: string): Promise<SavedRow[]> {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Jobs!A2:M`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const data: { values?: string[][] } = await res.json();
   return (data.values ?? []).map((cells, i) => ({
    row: i + 2,
    company: cells[1] ?? '',
    role: cells[2] ?? '',
    source: cells[5] ?? '',
    channel: cells[6] ?? '',
    status: cells[7] ?? '',
    dateSaved: cells[8] ?? '',
    dateApplied: cells[9] ?? '',
    lastEmailDate: cells[10] ?? '',
    workMode: cells[12] ?? '',
  }));
}

export async function updateJobStatus(
  token: string,
  sheetId: string,
  row: number,
  status: JobStatus,
  date?: string,
): Promise<void> {
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values:batchUpdate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      valueInputOption: 'RAW',
      data: [
        { range: `Jobs!H${row}`, values: [[status]] },
        ...(date ? [{ range: `Jobs!K${row}`, values: [[date]] }] : []),
      ],
    }),
  });
  if (!res.ok) throw new Error(`Sheet update failed: ${res.status} ${await res.text()}`);
}

// ── Styling ──────────────────────────────────────────────────────────────────

type Rgb = { red: number; green: number; blue: number };
export const hex = (h: string): Rgb => ({
  red: parseInt(h.slice(1, 3), 16) / 255,
  green: parseInt(h.slice(3, 5), 16) / 255,
  blue: parseInt(h.slice(5, 7), 16) / 255,
});

// Soft background + darker text per value
const STATUS_COLORS: Record<JobStatus, [string, string]> = {
  saved: ['#eceff1', '#455a64'],
  applied: ['#e3f2fd', '#1565c0'],
  interview: ['#fff3e0', '#e65100'],
  offer: ['#e8f5e9', '#2e7d32'],
  rejected: ['#ffebee', '#c62828'],
  ghosted: ['#f3e5f5', '#6a1b9a'],
};
const MODE_COLORS: Record<string, [string, string]> = {
  remote: ['#e0f2f1', '#00695c'],
  hybrid: ['#ede7f6', '#4527a0'],
  'on-site': ['#fff8e1', '#ff8f00'],
};

const col = (name: keyof Job) => COLUMNS.indexOf(name);

// Style the Sheet once per STYLE_VERSION (header, dropdowns, colours, work mode column)
async function ensureStyled(token: string, spreadsheetId: string): Promise<void> {
  const { styleVersion } = await browser.storage.local.get('styleVersion');
  if (styleVersion === STYLE_VERSION) return;

  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`;

  const meta = await fetch(`${base}?fields=sheets(properties(sheetId,title),bandedRanges(bandedRangeId),conditionalFormats)`, { headers });
  const info: {
    sheets?: {
      properties: { sheetId: number; title: string };
      bandedRanges?: { bandedRangeId: number }[];
      conditionalFormats?: unknown[];
    }[];
  } = await meta.json();
  const sheet = info.sheets?.find((s) => s.properties.title === 'Jobs');
  if (!sheet) return;
  const gid = sheet.properties.sheetId;

  // Fill in the work mode for rows saved before this column existed
  const rows = await fetch(`${base}/values/Jobs!A1:M`, { headers });
  const { values = [] }: { values?: string[][] } = await rows.json();
  const backfill = values
    .map((cells, i) => ({ row: i + 1, location: cells[col('location')] ?? '', mode: cells[col('workMode')] ?? '' }))
    .filter((r) => r.row > 1 && !r.mode && r.location)
    .map((r) => ({ range: `Jobs!M${r.row}`, values: [[workModeOf(r.location)]] }));
  await fetch(`${base}/values:batchUpdate`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      valueInputOption: 'RAW',
      data: [{ range: 'Jobs!M1', values: [['workMode']] }, ...backfill],
    }),
  });

  const columnRange = (c: number) => ({ sheetId: gid, startRowIndex: 1, startColumnIndex: c, endColumnIndex: c + 1 });
  const dropdown = (c: number, options: string[]) => ({
    setDataValidation: {
      range: columnRange(c),
      // strict: false, so a value Jabeda writes is never rejected
      rule: { condition: { type: 'ONE_OF_LIST', values: options.map((v) => ({ userEnteredValue: v })) }, showCustomUi: true, strict: false },
    },
  });
  const colourRule = (c: number, value: string, [bg, fg]: [string, string]) => ({
    addConditionalFormatRule: {
      index: 0,
      rule: {
        ranges: [columnRange(c)],
        booleanRule: {
          condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: value }] },
          format: { backgroundColor: hex(bg), textFormat: { foregroundColor: hex(fg), bold: true } },
        },
      },
    },
  });

  const requests = [
    // Start clean: remove old stripes and colour rules (also left over from a table)
    ...(sheet.bandedRanges ?? []).map((b) => ({ deleteBanding: { bandedRangeId: b.bandedRangeId } })),
    ...(sheet.conditionalFormats ?? []).map(() => ({ deleteConditionalFormatRule: { sheetId: gid, index: 0 } })),

    // Header: dark green, white bold text, frozen
    {
      repeatCell: {
        range: { sheetId: gid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: COLUMNS.length },
        cell: {
          userEnteredFormat: {
            backgroundColor: hex('#2e5e4e'),
            textFormat: { foregroundColor: hex('#ffffff'), bold: true },
            verticalAlignment: 'MIDDLE',
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment)',
      },
    },
    { updateSheetProperties: { properties: { sheetId: gid, gridProperties: { frozenRowCount: 1 } }, fields: 'gridProperties.frozenRowCount' } },

    // Soft stripes on the rows
    {
      addBanding: {
        bandedRange: {
          range: { sheetId: gid, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: COLUMNS.length },
          rowProperties: { firstBandColor: hex('#ffffff'), secondBandColor: hex('#f6f8f7') },
        },
      },
    },

    // Dropdowns
    dropdown(col('status'), STATUSES),
    dropdown(col('channel'), CHANNELS),
    dropdown(col('workMode'), WORK_MODES),

    // Colours
    ...STATUSES.map((s) => colourRule(col('status'), s, STATUS_COLORS[s])),
    ...WORK_MODES.map((m) => colourRule(col('workMode'), m, MODE_COLORS[m] ?? ['#ffffff', '#000000'])),

    // Column widths: narrow id, wider company/role/link
    ...([
      ['id', 90], ['company', 160], ['role', 260], ['link', 220], ['location', 170],
      ['status', 110], ['workMode', 100],
    ] as [keyof Job, number][]).map(([name, px]) => ({
      updateDimensionProperties: {
        range: { sheetId: gid, dimension: 'COLUMNS', startIndex: col(name), endIndex: col(name) + 1 },
        properties: { pixelSize: px },
        fields: 'pixelSize',
      },
    })),
  ];

  const res = await fetch(`${base}:batchUpdate`, { method: 'POST', headers, body: JSON.stringify({ requests }) });
  if (!res.ok) {
    console.log('[Jabeda] styling failed', res.status, await res.text());
    return;
  }
  await browser.storage.local.set({ styleVersion: STYLE_VERSION });
}