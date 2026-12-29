import type { ScrapedJob } from '@/utils/type';
import { CONFIRM } from '@/utils/confirm';

const KEY = 'jabeda-binary-job';

// Binary forms (binary.so/xxxx): read the job from the title, save once the page says it's submitted
export default defineContentScript({
    matches: ['*://binary.so/*', '*://*.binary.so/*'],
    main() {
        let scheduled = false;
        let sent = false;

        const check = () => {
            scheduled = false;
            const job = readJob();
            if (job) sessionStorage.setItem(KEY, JSON.stringify(job));

            const stored = sessionStorage.getItem(KEY);
            if (!sent && stored && CONFIRM.test(document.body.innerText)) {
                sent = true;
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
            if (msg !== 'getJob') return;
            const job = readJob();
            if (job) sendResponse(job);
        });
    },
});

function readJob(): ScrapedJob | null {
    const title = document.querySelector('h1')?.textContent?.trim() || document.title.trim();
    if (!title) return null;

    // "Founding engineer @wavelength" -> role "Founding engineer", company "wavelength"
    const [role = title, at = ''] = title.split(/\s*@\s*/);
    const siteName = document.querySelector<HTMLMetaElement>('meta[property="og:site_name"]')?.content?.trim();

    return {
        role: role.trim(),
        company: at.trim() || siteName || title,
        location: '',
        link: window.location.href.split('?')[0] ?? window.location.href,
        source: 'binary.so',
    };
}