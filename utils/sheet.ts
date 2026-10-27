import type { Job } from './type';

const COLUMNS: (keyof Job)[] = [
  'id', 'company', 'role', 'link', 'location', 'source', 'channel',
  'status', 'dateSaved', 'dateApplied', 'lastEmailDate', 'notes',
];

export async function getOrCreateSheet(token: string): Promise<string> {
  const { sheetId } = await browser.storage.local.get('sheetId');
  if (typeof sheetId === 'string') return sheetId;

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