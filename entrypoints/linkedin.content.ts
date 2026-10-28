import type { ScrapedJob } from '@/utils/type';

export default defineContentScript({
  matches: ['*://*.linkedin.com/*'],
  main() {
    const sent = new Set<string>();
    let scheduled = false;

    const check = () => {
      scheduled = false;
      const dialog = document.querySelector('[role="dialog"]');
      if (!dialog || !/application (was )?sent/i.test(dialog.textContent ?? '')) return;

      const job = readJob();
      if (!job || sent.has(job.link)) return;
      sent.add(job.link);
      browser.runtime.sendMessage({ type: 'applied', job });
    };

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

function first(...selectors: string[]): string {
  for (const s of selectors) {
    const t = document.querySelector(s)?.textContent?.trim();
    if (t) return t;
  }
  return '';
}

function readJob(): ScrapedJob | null {
  const url = new URL(window.location.href);
  const id =
    url.searchParams.get('currentJobId') ?? url.pathname.match(/\/jobs\/view\/(\d+)/)?.[1];
  if (!id) return null;

  // Page title is often "Role | Company | LinkedIn"
  const [titleRole, titleCompany] = document.title.replace(/^\(\d+\)\s*/, '').split(' | ');

  const role = first(
    '.job-details-jobs-unified-top-card__job-title h1',
    '.job-details-jobs-unified-top-card__job-title',
    '.jobs-unified-top-card__job-title',
  ) || titleRole || '';

  const company = first(
    '.job-details-jobs-unified-top-card__company-name a',
    '.job-details-jobs-unified-top-card__company-name',
    '.jobs-unified-top-card__company-name',
    '.job-details-jobs-unified-top-card__container--two-pane a[href*="/company/"]',
  ) || titleCompany || '';

  const location = first(
    '.job-details-jobs-unified-top-card__tertiary-description-container span',
    '.job-details-jobs-unified-top-card__primary-description-container .tvm__text',
    '.jobs-unified-top-card__bullet',
  ).split(' · ')[0] ?? '';

  console.log('[Jabeda] read job', { role, company, location, id });

 return { company, role, location, source: 'linkedin', link: `https://www.linkedin.com/jobs/view/${id}/` };
}