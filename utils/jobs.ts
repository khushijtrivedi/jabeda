import { getOrCreateSheet, appendJob, getSavedJobs, updateJobStatus } from './sheet';
import type { JobChannel, JobStatus, ScrapedJob } from './type';

// Higher = further along. A status only ever moves up.
const RANK: Record<JobStatus, number> = {
  saved: 0, applied: 1, ghosted: 1, interview: 2, rejected: 3, offer: 3,
};

function isStatus(s: string): s is JobStatus {
  return s in RANK;
}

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
// "Apply: Software Developer (MERN)" and "Software Developer (MERN)" are the same role
function sameRole(a: string, b: string): boolean {
  const x = normRole(a);
  const y = normRole(b);
  return !x || !y || x === y || x.includes(y) || y.includes(x);
}
// One save at a time: two saves at once would both miss each other's new row and add it twice
let queue: Promise<unknown> = Promise.resolve();

export function saveJob(...args: Parameters<typeof saveJobNow>): Promise<boolean> {
  const next = queue.then(() => saveJobNow(...args));
  queue = next.catch(() => { });
  return next;
}

async function saveJobNow(
  token: string,
  job: ScrapedJob,
  status: JobStatus = 'applied',
  date = new Date().toISOString().slice(0, 10),
  channel: JobChannel = 'portal',
): Promise<boolean> {
  const sheetId = await getOrCreateSheet(token);
  const rows = await getSavedJobs(token, sheetId);

  const match = rows
    .filter(
      (r) =>
        sameCompany(r.company, job.company) && sameRole(r.role, job.role),
    )
    .at(-1); // most recent row for that company

  if (match) {
    const current = isStatus(match.status) ? RANK[match.status] : 0;
    if (RANK[status] <= current) return false;
    await updateJobStatus(token, sheetId, match.row, status, date);
  } else {
    await appendJob(token, sheetId, {
      ...job,
      id: crypto.randomUUID(),
      channel,
      status,
      dateSaved: new Date().toISOString().slice(0, 10),
      dateApplied: date,
      lastEmailDate: null,
      notes: '',
    });
  }

  await browser.action.setBadgeText({ text: '✓' });
  setTimeout(() => browser.action.setBadgeText({ text: '' }), 4000);
  return true;
}

const GHOST_DAYS = 21;

export async function markGhosted(token: string): Promise<void> {
  const sheetId = await getOrCreateSheet(token);
  const rows = await getSavedJobs(token, sheetId);
  const cutoff = Date.now() - GHOST_DAYS * 864e5;

  for (const r of rows) {
    if (r.status !== 'applied') continue;
    const lastActivity = Date.parse(r.lastEmailDate || r.dateApplied);
    if (isNaN(lastActivity) || lastActivity > cutoff) continue;
    await updateJobStatus(token, sheetId, r.row, 'ghosted');
  }
}