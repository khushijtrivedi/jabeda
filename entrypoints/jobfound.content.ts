import type { ScrapedJob } from '@/utils/type';

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Job page: /job/darwinbox-is-hiring-for-forward-deployed-engineer-hyderabad-telangana-india-11-december-2026
// og:title: "Forward Deployed Engineer at Darwinbox"
function readJobfound(): ScrapedJob | null {
  const slug = window.location.pathname.match(/^\/job\/([^/]+)/)?.[1];
  if (!slug) return null;

  const title = document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content?.trim() ?? '';
  const at = title.lastIndexOf(' at ');
  if (at < 0) return null;
  const role = title.slice(0, at).trim();
  const company = title.slice(at + 4).trim();

  // The place sits between the role and the date in the URL
  const place = (slug.split(`-${slugify(role)}-`)[1] ?? '').replace(/-\d{1,2}-[a-z]+-\d{4}$/, '');
  // Prefer the page's own text for it ("Hyderabad, Telangana"), else the URL words
  const location =
    [...document.querySelectorAll('span, div, p, li')]
      .filter((el) => el.childElementCount === 0)
      .map((el) => el.textContent?.trim() ?? '')
      .filter((t) => {
        const s = slugify(t);
        return s.length > 2 && place.startsWith(s);
      })
      .sort((a, b) => b.length - a.length)[0] ?? place.replace(/-/g, ' ');

  return {
    company,
    role,
    location,
    link: window.location.href.split('?')[0] ?? window.location.href,
    source: 'jobfound',
  };
}

export default defineContentScript({
  matches: ['*://*.jobfound.org/*'],
  main() {
    // Applying happens on the company's own site, so nothing is saved automatically here.
    // Use "Save job" in the side panel once you've applied; Gmail sync also catches the confirmation email.
    browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg === 'getJob') sendResponse(readJobfound());
    });
  },
});