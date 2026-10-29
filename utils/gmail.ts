import type { JobEmail, JobStatus, ScrapedJob } from './type';
import { saveJob ,markGhosted} from './jobs';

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
// Checked top to bottom: the first match wins
const RULES: [JobStatus, RegExp][] = [
  ['offer', /offer letter|pleased to offer|extend(ing)? (you )?an offer|job offer/i],
  ['rejected', /unfortunately|not (to )?(be )?mov(e|ing) forward|other candidates|decided to (pursue|proceed)|not (been )?selected|position has been filled|regret to inform/i],
  ['interview', /schedule (a |an |your )?(call|interview|chat|time)|invite you to (an )?interview|your availability|book a time|calendly|coding (challenge|test)|take[- ]home/i],
  ['applied', /successfully submitted|application was sent|(received|thank you for) your application|thanks for applying|application (has been )?(received|submitted)/i],
];

function detectStatus(e: JobEmail): JobStatus | null {
  const text = `${e.subject} ${e.snippet}`;
  return RULES.find(([, rule]) => rule.test(text))?.[0] ?? null;
}

const ATS = /greenhouse|lever|workday|ashby|workable|smartrecruiters|icims|linkedin|wellfound/i;

function extractJob(e: JobEmail): ScrapedJob {
  const { subject, snippet } = e;
  let company = '';
  let role = '';
  let location = '';
  let source = 'email';

  const wellfound = subject.match(/^Application to (.+) successfully submitted/i);
  const linkedin = subject.match(/your application (?:was sent )?to (.+?)(?: at (.+))?$/i);
  const toCompany = subject.match(/(?:application|applying) (?:to|at|with) (.+?)$/i);

  if (wellfound) {
    company = wellfound[1]?.trim() ?? '';
    const details = snippet.split('email introduction. ')[1] ?? '';
    const [r = '', rest = ''] = details.split(` ${company} · `);
    role = r.trim();
    location = (rest.split(/ [₹$€£]| You applied/)[0] ?? '').trim();
    source = 'wellfound';
  } else if (linkedin && /linkedin/i.test(e.from)) {
    // "Your application to Frontend Engineer at Acme" or "...was sent to Acme"
    if (linkedin[2]) {
      role = linkedin[1]?.trim() ?? '';
      company = linkedin[2].trim();
    } else {
      company = linkedin[1]?.trim() ?? '';
    }
    source = 'linkedin';
  } else if (toCompany) {
    company = toCompany[1]?.trim() ?? '';
  }

  if (!role) {
    role =
      snippet.match(/(?:application|applying) for (?:the )?(.+?)(?: position| role)?(?:\.|,| at )/i)?.[1]?.trim() ?? '';
  }

  if (!company) {
    if (ATS.test(e.from)) {
      // "Acme Hiring Team <no-reply@greenhouse.io>" → "Acme"
      company = (e.from.match(/^"?([^"<]+?)"?\s*</)?.[1] ?? '')
        .replace(/\b(hiring team|recruiting|recruitment|careers|talent acquisition|talent|team|jobs)\b/gi, '')
        .trim();
    } else {
      company = e.from.match(/@([\w.-]+)/)?.[1]?.split('.').at(-2) ?? '';
    }
  }

  return { company, role, location, link: '', source };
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
for (const e of newOnes) {
  const status = detectStatus(e);
  if (!status) continue;
  const job = extractJob(e);
  if (!job.company) continue;
  const date = new Date(e.date);
  await saveJob(token, job, status, isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10));
}

  await browser.storage.local.set({ emails: all, lastSync: Date.now() });
  await markGhosted(token);
  return all;
}

export async function getStoredEmails(): Promise<JobEmail[]> {
  const { emails } = await browser.storage.local.get('emails');
  return Array.isArray(emails) ? emails : [];
}