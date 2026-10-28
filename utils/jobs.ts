import { getOrCreateSheet, appendJob, getSavedJobs } from './sheet';
import type { ScrapedJob } from './type';

// "Teal India Pvt Ltd" → "teal", "Ziro.digital" → "zirodigital"
function normCompany(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|pvt|private|limited|technologies|technology|labs|india)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function normRole(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function sameCompany(a: string, b: string): boolean {
  const x = normCompany(a);
  const y = normCompany(b);
  if (!x || !y) return false;
  return x === y || (x.length >= 4 && y.length >= 4 && (x.includes(y) || y.includes(x)));
}

export async function saveAppliedJob(
  token: string,
  job: ScrapedJob,
  dateApplied = new Date().toISOString().slice(0, 10),
): Promise<boolean> {
  const sheetId = await getOrCreateSheet(token);
  const existing = await getSavedJobs(token, sheetId);

  const isDuplicate = existing.some(
    (r) =>
      sameCompany(r.company, job.company) &&
      (!job.role || !r.role || normRole(r.role) === normRole(job.role)),
  );
  if (isDuplicate) return false;

  await appendJob(token, sheetId, {
    ...job,
    id: crypto.randomUUID(),
    channel: 'portal',
    status: 'applied',
    dateSaved: new Date().toISOString().slice(0, 10),
    dateApplied,
    lastEmailDate: null,
    notes: '',
  });

  await browser.action.setBadgeText({ text: '✓' });
  setTimeout(() => browser.action.setBadgeText({ text: '' }), 4000);
  return true;
}