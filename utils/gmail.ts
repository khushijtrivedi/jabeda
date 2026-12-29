import type { JobChannel, JobEmail, JobStatus, ScrapedJob } from './type';
import { saveJob, markGhosted } from './jobs';

const FIRST_SYNC = new Date().setHours(0, 0, 0, 0);
const QUERY =
  'from:(greenhouse.io OR lever.co OR myworkday.com OR ashbyhq.com OR wellfound.com OR ycombinator.com OR jobs-noreply@linkedin.com) ' +
  'OR subject:(application OR applying OR interview OR "your interest") ' +
  // cold emails you send yourself
  'OR (in:sent (resume OR cv OR applying OR application OR role OR position OR opening OR opportunity))';

// Bump this whenever RULES or extractJob change, so emails already synced get checked again
const RULES_VERSION = 7;

// Emails that didn't make a row are tried again on later syncs, for this long
const RETRY_DAYS = 14;

// Personal mail domains: the company can't come from these
const PERSONAL = /^(gmail|googlemail|yahoo|outlook|hotmail|icloud|live|proton|protonmail)$/i;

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
  [
    'rejected',
    /unfortunately|not (to )?(be )?mov(e|ing) forward|won'?t be (moving|proceeding)|other candidates|decided (not )?to (pursue|proceed|go with|move forward with)|not (been )?selected|position has been filled|regret to inform|no longer (being )?consider|not (a|the right) (fit|match)|unable to (offer|move)/i,
  ],
  [
    'interview',
    /interview (with|invitation)|application to .+ (was|has been) accepted|schedule (a |an |your )?(call|interview|chat|time)|invite you to (an )?interview|your availability|(book|pick|choose|select) a (time|slot)|calendly|coding (challenge|test)|take[- ]home|next round/i,
  ],
  [
    'applied',
    /successfully submitted|submitted successfully|application was sent|(received|thank you for) your application|thanks for applying|thank you for applying|application (has been )?(received|submitted)|^your application for |thank you for filling out .*application/i,
  ],
];

// Your own cold email: it went out from you and talks about a job
const COLD = /resume|\bcv\b|applying|application|interested in|role|position|opening|opportunit|engineer/i;

function detectStatus(e: JobEmail, body = ''): JobStatus | null {
  // Replies you send ("Re: ...") are part of an existing thread, not a new application
  if (e.sent) return !/^re:/i.test(e.subject) && COLD.test(`${e.subject} ${e.snippet} ${body}`) ? 'applied' : null;
  const text = `${e.subject} ${e.snippet} ${body}`;
  return RULES.find(([, rule]) => rule.test(text))?.[0] ?? null;
}

const ATS = /greenhouse|lever|workday|ashby|workable|smartrecruiters|icims|linkedin|wellfound/i;

// Job sites are never the company you applied to
const PLATFORM = /^(wellfound|angellist|linkedin|greenhouse|lever|ashby|workday|workable|indeed|naukri|ycombinator|y combinator|notion)$/i;

// "Priya <priya@acme.io>" → { name: "Priya", domain: "acme" }
function parseAddress(s: string) {
  const name = (s.match(/^"?([^"<]+?)"?\s*</)?.[1] ?? '').trim();
  const domain = s.match(/@([\w.-]+)/)?.[1]?.split('.').at(-2) ?? '';
  return { name, domain };
}

function extractJob(e: JobEmail): ScrapedJob {
  const { subject, snippet } = e;

  // Cold email: the company is whoever you sent it to
  if (e.sent) {
    const to = parseAddress((e.to ?? '').split(',')[0] ?? '');
    const company = PERSONAL.test(to.domain) ? to.name : to.domain;
    const role =
      subject.match(/(?:application|applying) for (?:the )?(.+?)(?: position| role)?$/i)?.[1]?.trim() ??
      subject.match(/^(.+?)\s*[-–|]\s*/)?.[1]?.trim() ??
      '';
    return { company, role, location: '', link: '', source: 'email' };
  }

  let company = '';
  let role = '';
  let location = '';
  let source = 'email';

  const wellfound = subject.match(/^Application to (.+) successfully submitted/i);
  const linkedin = subject.match(/your application (?:was sent )?to (.+?)(?: at (.+))?$/i);
  const toCompany = subject.match(/(?:application|applying) (?:to|at|with) (.+?)$/i);
  // Wellfound updates: "An update from Keygate"
  const update = subject.match(/^an update from (.+)$/i);
  // Wellfound: "Your application to Zyka.ai was accepted!"
  const accepted = subject.match(/^your application to (.+?) (?:was|has been) accepted/i);
  // YC: "Your application for AnswerThis - Product Engineer (Remote)"
  const yc = subject.match(/^your application for (.+?) - (.+)$/i);
  // Notion forms: Thank you for filling out "Westra - Software Engineer - Application"
  const notion = subject.match(/thank you for filling out [“"](.+?)[”"]/i);

  if (yc) {
    company = yc[1]?.trim() ?? '';
    role = yc[2]?.trim() ?? '';
    source = 'workatastartup';
  } else if (notion) {
    const [c = '', ...rest] = (notion[1] ?? '').split(' - ');
    company = c.trim();
    role = rest.join(' - ').replace(/\s*-?\s*application$/i, '').trim();
    source = 'notion form';
  } else if (wellfound) {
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
  } else if (accepted) {
    company = accepted[1]?.trim() ?? '';
    source = 'wellfound';
  } else if (update) {
    company = update[1]?.trim() ?? '';
    source = 'wellfound';
  } else if (toCompany) {
    company = toCompany[1]?.trim() ?? '';
  }

  if (!role) {
    // "...your application to the Part-Time Software Engineer (Remote) position at Keygate"
    role = snippet.match(/application to the (.+?) (?:position|role) at /i)?.[1]?.trim() ?? '';
  }
  if (!role) {
    role =
      snippet.match(/(?:application|applying) for (?:the )?(.+?)(?: position| role)?(?:\.|,| at )/i)?.[1]?.trim() ?? '';
  }

  if (!company) {
    const from = parseAddress(e.from);
    // Company mailers (no-reply@, messages@, careers@ ...) put the company in the sender name
    const mailer = /<(no-?reply|messages?|notifications?|careers|jobs|talent|recruiting|hiring)@/i.test(e.from);
    if (ATS.test(e.from) || mailer) {
      // "Acme Hiring Team <no-reply@greenhouse.io>" or "Acme <messages@binary.so>" → "Acme"
      company = from.name
        .replace(/\b(hiring team|recruiting|recruitment|careers|talent acquisition|talent|team|jobs)\b/gi, '')
        .trim();
    } else {
      company = from.domain;
    }
  }

  // "Software Engineer job was submitted successfully" -> "Software Engineer"
  role = role.replace(/\s*job was submitted successfully.*$/i, '').replace(/^apply:\s*/i, '').trim();

  if (PLATFORM.test(company)) company = '';
  return { company, role, location, link: '', source };
}

// Gmail sends base64url; turn it back into text
function fromBase64(data: string): string {
  const bytes = Uint8Array.from(atob(data.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

interface Part {
  mimeType?: string;
  body?: { data?: string };
  parts?: Part[];
}

// The full text of one email, only fetched when the preview isn't enough
async function fetchBody(token: string, id: string): Promise<string> {
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const msg: { payload?: Part } = await res.json();

  const find = (p: Part | undefined, type: string): string => {
    if (!p) return '';
    if (p.mimeType === type && p.body?.data) return fromBase64(p.body.data);
    for (const child of p.parts ?? []) {
      const found = find(child, type);
      if (found) return found;
    }
    return '';
  };

  const text = find(msg.payload, 'text/plain') || find(msg.payload, 'text/html').replace(/<[^>]+>/g, ' ');
  return decode(text).replace(/\s+/g, ' ').slice(0, 5000);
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
    if (!res.ok) throw new Error(`Gmail list failed: ${res.status} ${await res.text()}`);
    const data: { messages?: { id: string }[]; nextPageToken?: string } = await res.json();
    ids.push(...(data.messages ?? []).map((m) => m.id));
    pageToken = data.nextPageToken ?? '';
  } while (pageToken);

  const emails: JobEmail[] = [];
  for (let i = 0; i < ids.length; i += 20) {
    const batch = await Promise.all(
      ids.slice(i, i + 20).map(async (id) => {
        const res = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
          { headers },
        );
        if (!res.ok) throw new Error(`Gmail message failed: ${res.status}`);
        const msg: {
          snippet: string;
          labelIds?: string[];
          payload: { headers: { name: string; value: string }[] };
        } = await res.json();
        const header = (name: string) => msg.payload.headers.find((h) => h.name === name)?.value ?? '';
        return {
          id,
          from: header('From'),
          to: header('To'),
          sent: msg.labelIds?.includes('SENT') ?? false,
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
  const stored = await browser.storage.local.get(['lastSync', 'emails', 'rulesVersion', 'pending']);
  const old: JobEmail[] = Array.isArray(stored.emails) ? stored.emails : [];
  const rerun = stored.rulesVersion !== RULES_VERSION;

  // After a rules change, fetch again from the oldest stored email so every email
  // comes back with the new fields (To, sent) and gets checked once more
  const oldest = Math.min(...old.map((e) => Date.parse(e.date)).filter((t) => !isNaN(t)));
  const since = rerun && isFinite(oldest)
    ? oldest - 864e5
    : typeof stored.lastSync === 'number' ? stored.lastSync : FIRST_SYNC;

  const fresh = await fetchJobEmails(token, Math.floor(since / 1000));
  const freshIds = new Set(fresh.map((e) => e.id));
  const known = new Set(old.map((e) => e.id));
  const all = [...fresh, ...old.filter((e) => !freshIds.has(e.id))];
  // New emails, plus earlier ones that didn't make a row yet (still within RETRY_DAYS)
  const retryAfter = Date.now() - RETRY_DAYS * 864e5;
  const pending = new Set(Array.isArray(stored.pending) ? (stored.pending as string[]) : []);
  const retry = old.filter((e) => pending.has(e.id) && !freshIds.has(e.id) && Date.parse(e.date) > retryAfter);
  const toCheck = rerun ? fresh : [...fresh.filter((e) => !known.has(e.id) || pending.has(e.id)), ...retry];
  const stillPending: string[] = [];

  console.log(`[Jabeda] sync: ${fresh.length} fetched, ${toCheck.length} to check${rerun ? ' (rules changed, checking all)' : ''}`);

  for (const e of toCheck) {
    // Your own replies ("Re: ...") are never a new application: skip for good, no retry
    if (e.sent && /^re:/i.test(e.subject)) continue;
    // Not applications: Wellfound job lists and digests, GitHub notices
    if (/^new jobs:|still interested in these jobs|^an update from .+ and \d+ others|^\[github\]/i.test(e.subject)) continue;

    // Preview first; read the full email only if the preview doesn't say
    let status = detectStatus(e);
    if (!status) status = detectStatus(e, await fetchBody(token, e.id));
    const job = extractJob(e);
    const info = `"${e.subject}" | ${e.from} | status=${status} | company=${job.company} | role=${job.role}`;

    if (!status) {
      console.log('[Jabeda] skipped: no status', info);
      stillPending.push(e.id);
      continue;
    }
    if (!job.company) {
      console.log('[Jabeda] skipped: no company', info);
      stillPending.push(e.id);
      continue;
    }

    const channel: JobChannel = e.sent ? 'cold_email' : 'portal';
    const date = new Date(e.date);
    try {
      const saved = await saveJob(token, job, status, isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10), channel);
      console.log(saved ? '[Jabeda] saved' : '[Jabeda] not saved: row already at this status or later', info);
    } catch (err) {
      console.log('[Jabeda] save failed', info, err);
      stillPending.push(e.id);
    }
  }

  await browser.storage.local.set({
    emails: all,
    lastSync: Date.now(),
    rulesVersion: RULES_VERSION,
    pending: stillPending,
  });
  await markGhosted(token);
  return all;
}

export async function getStoredEmails(): Promise<JobEmail[]> {
  const { emails } = await browser.storage.local.get('emails');
  return Array.isArray(emails) ? emails : [];
}