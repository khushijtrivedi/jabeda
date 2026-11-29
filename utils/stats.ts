import type { SavedRow } from './type';

// A reply = the company answered, good or bad
const REPLIED = new Set(['interview', 'offer', 'rejected']);
const INTERVIEWED = new Set(['interview', 'offer']);
const DAY = 86_400_000;
const STALE_DAYS = 21;
const WEEKS = 8;

export interface Group {
  name: string;
  applied: number;
  replied: number;
  interviews: number;
  rate: number; // replied / applied
}

export interface Stats {
  applied: number;
  replied: number;
  interviews: number;
  offers: number;
  rejected: number;
  ghosted: number;
  responseRate: number;
  interviewRate: number;
  weekly: { week: string; count: number }[];
  thisWeek: number;
  funnel: { stage: string; count: number }[];
  bySource: Group[];
  byChannel: Group[];
  byMode: Group[];
  medianDaysToReply: number | null;
  stale: number;
  insights: string[];
}

export const NAMES: Record<string, string> = { cold_email: 'Cold emails', portal: 'Portals', referral: 'Referrals' };

const SOURCE_NAMES: Record<string, string> = {
  wellfound: 'Wellfound',
  workatastartup: 'YC Work at a Startup',
  yc: 'YC Work at a Startup',
  linkedin: 'LinkedIn',
  alignerr: 'Alignerr',
  email: 'Email',
  naukri: 'Naukri',
  indeed: 'Indeed',
};

// "jobs.ashbyhq.com" → "Company sites", "linkedin" → "LinkedIn"
export function sourceName(raw: string): string {
  const key = raw.trim().toLowerCase();
  if (!key) return 'unknown';
  if (SOURCE_NAMES[key]) return SOURCE_NAMES[key];
  if (key.includes('.')) return 'Company sites';
  return key.charAt(0).toUpperCase() + key.slice(1);
}
const pct = (n: number) => `${Math.round(n * 100)}%`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function appliedOn(r: SavedRow): number | null {
  const t = Date.parse(r.dateApplied || r.dateSaved);
  return Number.isNaN(t) ? null : t;
}

// Monday 00:00 (UTC) of the week t falls in
function weekStart(t: number): number {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
}

function group(rows: SavedRow[], key: (r: SavedRow) => string): Group[] {
  const groups = new Map<string, Group>();
  for (const r of rows) {
    const name = key(r).trim() || 'unknown';
    const g = groups.get(name) ?? { name, applied: 0, replied: 0, interviews: 0, rate: 0 };
    g.applied += 1;
    if (REPLIED.has(r.status)) g.replied += 1;
    if (INTERVIEWED.has(r.status)) g.interviews += 1;
    groups.set(name, g);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, rate: g.replied / g.applied }))
    .sort((a, b) => b.applied - a.applied || a.name.localeCompare(b.name));
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const hi = s[mid] ?? 0;
  return s.length % 2 ? hi : ((s[mid - 1] ?? hi) + hi) / 2;
}

export function computeStats(all: SavedRow[], now = Date.now()): Stats {
  // "saved" jobs were never applied to, so they don't count
  const rows = all.filter((r) => r.status && r.status !== 'saved');
  const count = (statuses: Set<string>) => rows.filter((r) => statuses.has(r.status)).length;

  const applied = rows.length;
  const replied = count(REPLIED);
  const interviews = count(INTERVIEWED);
  const offers = count(new Set(['offer']));
  const rejected = count(new Set(['rejected']));
  const ghosted = count(new Set(['ghosted']));

  // Last 8 weeks, oldest first
  const thisWeek = weekStart(now);
  const weekly = Array.from({ length: WEEKS }, (_, i) => {
    const start = thisWeek - (WEEKS - 1 - i) * 7 * DAY;
    const n = rows.filter((r) => {
      const t = appliedOn(r);
      return t !== null && t >= start && t < start + 7 * DAY;
    }).length;
    return { week: new Date(start).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }), count: n };
  });

  const daysToReply = rows
    .filter((r) => REPLIED.has(r.status) && r.lastEmailDate)
    .map((r) => {
      const from = appliedOn(r);
      const to = Date.parse(r.lastEmailDate);
      return from === null || Number.isNaN(to) ? -1 : (to - from) / DAY;
    })
    .filter((d) => d >= 0);
  const medianDays = median(daysToReply);

  // Still "applied" after 3 weeks: no reply was ever detected
  const stale = rows.filter((r) => {
    const t = appliedOn(r);
    return r.status === 'applied' && t !== null && now - t > STALE_DAYS * DAY;
  }).length;

  const bySource = group(rows, (r) => sourceName(r.source));
  const byChannel = group(rows, (r) => r.channel || 'portal');
  const byMode = group(rows, (r) => r.workMode);

  return {
    applied,
    replied,
    interviews,
    offers,
    rejected,
    ghosted,
    responseRate: applied ? replied / applied : 0,
    interviewRate: applied ? interviews / applied : 0,
    weekly,
    thisWeek: weekly[weekly.length - 1]?.count ?? 0,
    funnel: [
      { stage: 'Applied', count: applied },
      { stage: 'Replied', count: replied },
      { stage: 'Interview', count: interviews },
      { stage: 'Offer', count: offers },
    ],
    bySource,
    byChannel,
    byMode,
    medianDaysToReply: medianDays === null ? null : Math.round(medianDays),
    stale,
    insights: insightsFor({ applied, replied, byChannel, bySource, medianDays, stale, weekly }),
  };
}

function insightsFor(s: {
  applied: number;
  replied: number;
  byChannel: Group[];
  bySource: Group[];
  medianDays: number | null;
  stale: number;
  weekly: { count: number }[];
}): string[] {
  if (!s.applied) return ['No applications yet. Apply to a few jobs and sync Gmail.'];

  const lines = [`${s.replied} of ${plural(s.applied, 'application')} got a reply (${pct(s.replied / s.applied)}).`];

  // Cold email vs portal, once both have a few applications
  const cold = s.byChannel.find((g) => g.name === 'cold_email');
  const portal = s.byChannel.find((g) => g.name === 'portal');
  if (cold && portal && cold.applied >= 3 && portal.applied >= 3 && cold.rate !== portal.rate) {
    const [better, worse] = cold.rate > portal.rate ? [cold, portal] : [portal, cold];
    lines.push(
      worse.rate === 0
        ? `${NAMES[better.name]}: ${better.replied} of ${better.applied} replied. ${NAMES[worse.name]}: none of ${worse.applied} yet.`
        : `${NAMES[better.name]} get replies ${(better.rate / worse.rate).toFixed(1)}× more often than ${(NAMES[worse.name] ?? worse.name).toLowerCase()} (${pct(better.rate)} vs ${pct(worse.rate)}).`,
    );
  }

  // The source that works best, and one that isn't working at all
  const tried = s.bySource.filter((g) => g.name !== 'unknown');
  const best = tried.filter((g) => g.applied >= 3 && g.replied > 0).sort((a, b) => b.rate - a.rate)[0];
  if (best) lines.push(`${best.name} works best: ${pct(best.rate)} of applications got a reply.`);
  const dead = tried.filter((g) => g.applied >= 5 && g.replied === 0)[0];
  if (dead) lines.push(`${dead.name}: ${plural(dead.applied, 'application')}, no replies yet.`);

  if (s.medianDays !== null) lines.push(`Replies usually arrive about ${plural(Math.round(s.medianDays), 'day')} after applying.`);
  if (s.stale) lines.push(`${plural(s.stale, 'application')} with no reply for 3+ weeks. Follow up, or mark them ghosted.`);

  const [lastWeek = 0, thisWeek = 0] = s.weekly.slice(-2).map((w) => w.count);
  lines.push(`${plural(thisWeek, 'application')} this week (${lastWeek} last week).`);

  return lines;
}