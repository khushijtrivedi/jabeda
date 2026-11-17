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

    const check = () => {
      scheduled = false;
      if (checkWaas) return checkWaas();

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

function hasApplied(): boolean {
  return [...document.querySelectorAll('button, a, span')].some(
    (el) => el.childElementCount === 0 && el.textContent?.trim() === 'Applied',
  );
}

// Remember the job when you click Apply; save it once the page shows "Applied"
function watchWaas(send: (job: ScrapedJob) => void): () => void {
  document.addEventListener(
    'click',
    (e) => {
      const el = (e.target as HTMLElement | null)?.closest('button, a');
      if (el?.textContent?.trim() !== 'Apply') return;
      const job = readWaas();
      if (job) sessionStorage.setItem(WAAS_KEY, JSON.stringify(job));
    },
    true,
  );

  return () => {
    const stored = sessionStorage.getItem(WAAS_KEY);
    if (!stored || !hasApplied()) return;
    sessionStorage.removeItem(WAAS_KEY);
    send(JSON.parse(stored) as ScrapedJob);
  };
}