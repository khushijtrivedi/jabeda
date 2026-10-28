import type { JobEmail, ScrapedJob } from './type';
import { saveAppliedJob } from './jobs';

const FIRST_SYNC = new Date().setHours(0, 0, 0, 0);
const QUERY =
  'from:(greenhouse.io OR lever.co OR myworkday.com OR ashbyhq.com OR wellfound.com OR ycombinator.com OR jobs-noreply@linkedin.com) ' +
  'OR subject:(application OR applying OR interview OR "your interest")';

function decode(s: string): string {
  return s
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseConfirmation(e: JobEmail): ScrapedJob | null {
  const subject = decode(e.subject);
  const snippet = decode(e.snippet);

  // Wellfound: "Application to Teal India successfully submitted"
  const wellfound = subject.match(/^Application to (.+) successfully submitted/i);
  if (wellfound) {
    const company = wellfound[1]?.trim() ?? '';
    const details = snippet.split('email introduction. ')[1] ?? '';
    const [role = '', rest = ''] = details.split(` ${company} · `);
    const location = rest.split(/ [₹$€£]| You applied/)[0] ?? '';
    return { company, role: role.trim(), location: location.trim(), link: '', source: 'wellfound' };
  }

  // LinkedIn: "Khushi, your application was sent to Acme"
  const linkedin = subject.match(/your application was sent to (.+)$/i);
  if (linkedin) {
    return { company: linkedin[1]?.trim() ?? '', role: '', location: '', link: '', source: 'linkedin' };
  }

  // Any company: "We have received your application for AI Engineer."
  if (/(received|thank you for) your application/i.test(`${subject} ${snippet}`)) {
    const role =
      snippet.match(/application for (?:the )?(.+?)(?: position| role)?(?:\.|,| at )/i)?.[1]?.trim() ?? '';
    const company = e.from.match(/@([\w.-]+)/)?.[1]?.split('.').at(-2) ?? '';
    if (!company) return null;
    return { company, role, location: '', link: '', source: 'email' };
  }

  return null;
}

async function fetchJobEmails(token: string, afterSeconds: number): Promise<JobEmail[]> {
  const headers = { Authorization: `Bearer ${token}` };
  const q = encodeURIComponent(`after:${afterSeconds} (${QUERY})`);

  const ids: string[] = [];
  let pageToken = '';
  do {
    const res = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=100&q=${q}${pageToken ? `&pageToken=${pageToken}` : ''}`,
      { headers },
    );
    const data: { messages?: { id: string }[]; nextPageToken?: string } = await res.json();
    ids.push(...(data.messages ?? []).map((m) => m.id));
    pageToken = data.nextPageToken ?? '';
  } while (pageToken);

  const emails: JobEmail[] = [];
  for (let i = 0; i < ids.length; i += 20) {
    const batch = await Promise.all(
      ids.slice(i, i + 20).map(async (id) => {
        const res = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
          { headers },
        );
        const msg: { snippet: string; payload: { headers: { name: string; value: string }[] } } =
          await res.json();
        const header = (name: string) => msg.payload.headers.find((h) => h.name === name)?.value ?? '';
        return {
          id,
          from: header('From'),
          subject: decode(header('Subject')),
          date: header('Date'),
          snippet: decode(msg.snippet),
        };
      }),
    );
    emails.push(...batch);
  }
  return emails;
}

export async function syncGmail(token: string): Promise<JobEmail[]> {
  const stored = await browser.storage.local.get(['lastSync', 'emails']);
  const lastSync = typeof stored.lastSync === 'number' ? stored.lastSync : FIRST_SYNC;
  const old: JobEmail[] = Array.isArray(stored.emails) ? stored.emails : [];

  const fresh = await fetchJobEmails(token, Math.floor(lastSync / 1000));
  const known = new Set(old.map((e) => e.id));
  const newOnes = fresh.filter((e) => !known.has(e.id));
  const all = [...newOnes, ...old];

  // Save first, then mark as synced, so a failed save gets retried next time
  for (const e of newOnes) {
    const job = parseConfirmation(e);
    if (!job) continue;
    const date = new Date(e.date);
    await saveAppliedJob(token, job, isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10));
  }

  await browser.storage.local.set({ emails: all, lastSync: Date.now() });
  return all;
}

export async function getStoredEmails(): Promise<JobEmail[]> {
  const { emails } = await browser.storage.local.get('emails');
  return Array.isArray(emails) ? emails : [];
}