import type { ScrapedJob } from '@/utils/type';

interface LdPlace { address?: { addressLocality?: string } }
interface LdJob {
  '@type'?: string | string[];
  title?: string;
  hiringOrganization?: { name?: string };
  jobLocation?: LdPlace | LdPlace[];
}

const KEY = 'jabeda-job';
const JOB_URL = /\/(jobs?|careers?|positions?|openings?|apply)\b/i;
const CONFIRM =
  /thank(s| you) for (applying|your application|your interest)|application (has been |was )?(submitted|received|sent)|(we('ve| have)|successfully) (received|submitted) your application/i;

export default defineContentScript({
  matches: ['<all_urls>'],
  excludeMatches: ['*://*.linkedin.com/*'],
  main() {
    let lastUrl = '';
    let scheduled = false;

    // YC Work at a Startup has its own Apply flow (the button turns into "Applied")
    const checkWaas = WAAS.test(window.location.hostname)
      ? watchWaas((job) => browser.runtime.sendMessage({ type: 'applied', job }))
      : null;

    // Alignerr: a job shows "Application submitted" once you've applied
    const alignerrSent = new Set<string>();
    const checkAlignerr = () => {
      const job = readAlignerr();
      if (!job || alignerrSent.has(job.link)) return;
      alignerrSent.add(job.link);
      console.log('[Jabeda] Alignerr application', job);
      browser.runtime.sendMessage({ type: 'applied', job });
    };

    const check = () => {
      scheduled = false;
      if (checkWaas) return checkWaas();
      if (ALIGNERR.test(window.location.hostname)) return checkAlignerr();

      if (window.location.href !== lastUrl) {
        lastUrl = window.location.href;
        const job = readJob();
        if (job) sessionStorage.setItem(KEY, JSON.stringify(job));
      }

      const stored = sessionStorage.getItem(KEY);
      if (stored && CONFIRM.test(document.body.innerText)) {
        sessionStorage.removeItem(KEY);
        const job: ScrapedJob = JSON.parse(stored);
        browser.runtime.sendMessage({ type: 'applied', job });
      }
    };

    check();
    new MutationObserver(() => {
      if (!scheduled) {
        scheduled = true;
        setTimeout(check, 800);
      }
    }).observe(document.body, { childList: true, subtree: true });

    browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg === 'getJob') sendResponse(readJob());
    });
  },
});

function findJobPosting(): LdJob | null {
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const data = JSON.parse(script.textContent ?? '');
      const items: LdJob[] = Array.isArray(data) ? data : data['@graph'] ?? [data];
      const job = items.find((i) => [i['@type']].flat().includes('JobPosting'));
      if (job) return job;
    } catch {
      // ignore broken blocks
    }
  }
  return null;
}

function readJob(): ScrapedJob | null {
  if (WAAS.test(window.location.hostname)) return readWaas();
  if (ALIGNERR.test(window.location.hostname)) return readAlignerr(false);

  const host = window.location.hostname.replace(/^www\./, '');
  const link = window.location.href.split('?')[0] ?? window.location.href;
  const job = findJobPosting();

  if (job) {
    const place = [job.jobLocation].flat()[0];
    return {
      role: job.title?.trim() ?? '',
      company: job.hiringOrganization?.name?.trim() ?? '',
      location: place?.address?.addressLocality ?? '',
      link,
      source: host,
    };
  }

  if (JOB_URL.test(window.location.pathname)) {
    const siteName = document
      .querySelector<HTMLMetaElement>('meta[property="og:site_name"]')
      ?.content?.trim();
    return {
      role: document.querySelector('h1')?.textContent?.trim() ?? '',
      company: siteName ?? host.split('.')[0] ?? host,
      location: '',
      link,
      source: host,
    };
  }

  return null;
}

// ── YC Work at a Startup ────────────────────────────────────────────────────
const WAAS = /(^|\.)workatastartup\.com$/;
const WAAS_KEY = 'jabeda-waas';

function readWaas(): ScrapedJob | null {
  if (!/^\/jobs\/\d+/.test(window.location.pathname)) return null;

  // Breadcrumb: Companies / InferEdge (W22) / Software Engineer - AI Platform
  const companyText = [...document.querySelectorAll<HTMLAnchorElement>('a[href*="/companies/"]')]
    .map((a) => a.textContent?.trim() ?? '')
    .find((t) => t && t.toLowerCase() !== 'companies');
  const company = (companyText ?? '').replace(/\s*\([A-Z]\d{2}\)$/, '').trim();

  const role =
    document.querySelector('h1')?.textContent?.trim() ||
    document.title.split(/ at | \| /)[0]?.trim() ||
    '';
  console.log('[Jabeda] YC page read', { company, role, title: document.title });
  if (!company || !role) return null;

  // "Location" label → the value next to it
  const label = [...document.querySelectorAll('div, span, dt, p')].find(
    (el) => el.childElementCount === 0 && el.textContent?.trim() === 'Location',
  );
  const place = label?.nextElementSibling?.textContent?.trim() ?? '';

  return {
    company,
    role,
    location: place,
    link: window.location.href.split('?')[0] ?? window.location.href,
    source: 'workatastartup',
  };
}

// The button turns into "Applied", or the page says the application went through
function hasApplied(): boolean {
  const button = [...document.querySelectorAll('button, a, span, div')].some(
    (el) => el.childElementCount === 0 && /^applied!?$/i.test(el.textContent?.trim() ?? ''),
  );
  return button || CONFIRM.test(document.body.innerText) || /application (sent|submitted)|you applied/i.test(document.body.innerText);
}

// Remember the job when you click Apply; save it once the page shows "Applied"
function watchWaas(send: (job: ScrapedJob) => void): () => void {
  document.addEventListener(
    'click',
    (e) => {
      const el = (e.target as HTMLElement | null)?.closest('button, a, [role="button"]');
      const text = el?.textContent?.trim() ?? '';
      if (!/^apply/i.test(text)) return;
      const job = readWaas();
      console.log('[Jabeda] clicked', JSON.stringify(text), '→ job', job);
      // Keep the job from the job page; don't overwrite it on a later "Apply"/"Send" step
      if (job) sessionStorage.setItem(WAAS_KEY, JSON.stringify(job));
    },
    true,
  );

  return () => {
    const stored = sessionStorage.getItem(WAAS_KEY);
    if (!stored) return;
    const applied = hasApplied();
    console.log('[Jabeda] waiting for "Applied"…', { applied, url: window.location.pathname });
    if (!applied) return;
    sessionStorage.removeItem(WAAS_KEY);
    console.log('[Jabeda] saving', stored);
    send(JSON.parse(stored) as ScrapedJob);
  };
}

// ── Alignerr ────────────────────────────────────────────────────────────────
const ALIGNERR = /(^|\.)alignerr\.com$/;

// The open job: its title, and whether it says "Application submitted".
// onlyApplied = false lets the side panel save a job you haven't applied to yet.
function readAlignerr(onlyApplied = true): ScrapedJob | null {
  const jobId = new URLSearchParams(window.location.search).get('job-id');
  if (!jobId) return null;

  const leaves = [...document.querySelectorAll('button, a, span, div, p')].filter((el) => el.childElementCount === 0);
  const submitted = leaves.find((el) => /^application submitted$/i.test(el.textContent?.trim() ?? ''));
  if (onlyApplied && !submitted) return null;

  // The job panel is the dialog around that button, or the page itself
  const panel = submitted?.closest('[role="dialog"]') ?? document.querySelector('[role="dialog"]') ?? document.body;
  const role = panel.querySelector('h1, h2, h3')?.textContent?.trim() ?? '';
  if (!role) return null;

  const place = [...panel.querySelectorAll('span, div, p')]
    .map((el) => (el.childElementCount === 0 ? el.textContent?.trim() ?? '' : ''))
    .find((t) => /^(remote|hybrid|on-?site)$/i.test(t)) ?? '';

  return {
    company: 'Alignerr',
    role,
    location: place,
    link: `https://app.alignerr.com/home?job-id=${jobId}`,
    source: 'alignerr',
  };
}