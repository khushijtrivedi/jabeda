import type { ScrapedJob } from '@/utils/type';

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

export default defineContentScript({
  matches: ['*://*.alignerr.com/*'],
  main() {
    // A job shows "Application submitted" once you've applied
    const sent = new Set<string>();
    let scheduled = false;

    const check = () => {
      scheduled = false;
      const job = readAlignerr();
      if (!job || sent.has(job.link)) return;
      sent.add(job.link);
      browser.runtime.sendMessage({ type: 'applied', job });
    };

    check();
    new MutationObserver(() => {
      if (!scheduled) {
        scheduled = true;
        setTimeout(check, 800);
      }
    }).observe(document.body, { childList: true, subtree: true });

    browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg === 'getJob') sendResponse(readAlignerr(false));
    });
  },
});