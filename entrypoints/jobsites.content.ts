import type { ScrapedJob } from '@/utils/type';
import { CONFIRM } from '@/utils/confirm';

interface LdPlace { address?: { addressLocality?: string } }
interface LdJob {
  '@type'?: string | string[];
  title?: string;
  hiringOrganization?: { name?: string };
  jobLocation?: LdPlace | LdPlace[];
}

const KEY = 'jabeda-job';
const JOB_URL = /\/(jobs?|careers?|positions?|openings?|apply)\b/i;

// Any job site without its own script: remember the job, save it once the page confirms you applied
export default defineContentScript({
  matches: ['<all_urls>'],
  // These have their own content script
  excludeMatches: [
    '*://*.linkedin.com/*',
    '*://*.workatastartup.com/*',
    '*://*.alignerr.com/*',
    '*://*.jobfound.org/*',
    '*://jobs.ashbyhq.com/*',
    '*://docs.google.com/forms/*',
    '*://*.wellfound.com/*',
    '*://binary.so/*',
    '*://*.binary.so/*',
  ],
  main() {
    let lastUrl = '';
    let scheduled = false;

    const check = () => {
      scheduled = false;

      if (window.location.href !== lastUrl) {
        lastUrl = window.location.href;
        const job = readJob();
        if (job) sessionStorage.setItem(KEY, JSON.stringify(job));
      }

      const stored = sessionStorage.getItem(KEY);
      if (stored && CONFIRM.test(document.body.innerText)) {
        sessionStorage.removeItem(KEY);
        browser.runtime.sendMessage({ type: 'applied', job: JSON.parse(stored) as ScrapedJob });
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
    // Lever / Workable / Dover put the company in the link: jobs.lever.co/gushwork/...
    const slug = window.location.pathname.split('/')[1];
    const atsCompany = /^(jobs\.lever\.co|apply\.workable\.com|jobs\.dover\.com)$/.test(host) ? slug : undefined;
    return {
      role: document.querySelector('h1')?.textContent?.trim().replace(/^apply:\s*/i, '') ?? '',
      company: atsCompany || siteName || host.split('.')[0] || host,
      location: '',
      link,
      source: host,
    };
  }

  return null;
}