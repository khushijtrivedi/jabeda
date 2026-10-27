import type { ScrapedJob } from '@/utils/type';

export default defineContentScript({
  matches: ['*://*.linkedin.com/jobs/*'],
  main() {
    browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg === 'getJob') sendResponse(readJob());
    });
  },
});

function text(selector: string): string {
  return document.querySelector(selector)?.textContent?.trim() ?? '';
}

function readJob(): ScrapedJob | null {
  const url = new URL(window.location.href);
  const id =
    url.searchParams.get('currentJobId') ?? url.pathname.match(/\/jobs\/view\/(\d+)/)?.[1];
  if (!id) return null;

  return {
    company: text('.job-details-jobs-unified-top-card__company-name'),
    role: text('.job-details-jobs-unified-top-card__job-title') || text('h1'),
    location: text('.job-details-jobs-unified-top-card__primary-description-container .tvm__text'),
    link: `https://www.linkedin.com/jobs/view/${id}/`,
  };
}