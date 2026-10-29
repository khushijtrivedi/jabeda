import type { Job, JobStatus, SavedRow } from './type';

const COLUMNS: (keyof Job)[] = [
  'id', 'company', 'role', 'link', 'location', 'source', 'channel',
  'status', 'dateSaved', 'dateApplied', 'lastEmailDate', 'notes',
];

export async function getOrCreateSheet(token: string): Promise<string> {
  const { sheetId } = await browser.storage.local.get('sheetId');
  if (typeof sheetId === 'string') return sheetId;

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
  return data.spreadsheetId;
}

export async function appendJob(token: string, sheetId: string, job: Job): Promise<void> {
  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Jobs!A1:append?valueInputOption=RAW`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [COLUMNS.map((c) => job[c] ?? '')] }),
    },
  );
}

export async function getSavedJobs(token: string, sheetId: string): Promise<SavedRow[]> {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Jobs!A2:L`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const data: { values?: string[][] } = await res.json();
  return (data.values ?? []).map((cells, i) => ({
    row: i + 2,
    company: cells[1] ?? '',
    role: cells[2] ?? '',
    status: cells[7] ?? '',
    dateApplied: cells[9] ?? '',
    lastEmailDate: cells[10] ?? '',
  }));
}
export async function updateJobStatus(
  token: string,
  sheetId: string,
  row: number,
  status: JobStatus,
    date?: string,
): Promise<void> {
  await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values:batchUpdate`, {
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
}