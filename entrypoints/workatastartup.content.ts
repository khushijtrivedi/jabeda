import type { ScrapedJob } from '@/utils/type';
import { CONFIRM } from '@/utils/confirm';

const KEY = 'jabeda-waas';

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

  return {
    company,
    role,
    location: label?.nextElementSibling?.textContent?.trim() ?? '',
    link: window.location.href.split('?')[0] ?? window.location.href,
    source: 'workatastartup',
  };
}

// The button turns into "Applied", or the page says the application went through
function hasApplied(): boolean {
  const button = [...document.querySelectorAll('button, a, span, div')].some(
    (el) => el.childElementCount === 0 && /^applied!?$/i.test(el.textContent?.trim() ?? ''),
  );
  const text = document.body.innerText;
  return button || CONFIRM.test(text) || /application (sent|submitted)|you applied/i.test(text);
}

export default defineContentScript({
  matches: ['*://*.workatastartup.com/*'],
  main() {
    // Remember the job when you click Apply (not overwritten by a later "Apply"/"Send" step)
    document.addEventListener(
      'click',
      (e) => {
        const el = (e.target as HTMLElement | null)?.closest('button, a, [role="button"]');
        if (!/^apply/i.test(el?.textContent?.trim() ?? '')) return;
        const job = readWaas();
        if (job) sessionStorage.setItem(KEY, JSON.stringify(job));
      },
      true,
    );

    // Save it once the page shows "Applied"
    let scheduled = false;
    const check = () => {
      scheduled = false;
      const stored = sessionStorage.getItem(KEY);
      if (!stored || !hasApplied()) return;
      sessionStorage.removeItem(KEY);
      browser.runtime.sendMessage({ type: 'applied', job: JSON.parse(stored) as ScrapedJob });
    };
    new MutationObserver(() => {
      if (!scheduled) {
        scheduled = true;
        setTimeout(check, 800);
      }
    }).observe(document.body, { childList: true, subtree: true });

    browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg === 'getJob') sendResponse(readWaas());
    });
  },
});