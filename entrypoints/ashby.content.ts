import type { ScrapedJob } from '@/utils/type';

const DONE = /application (was )?(successfully )?submitted|thanks? (you )?for applying/i;

// Ashby job pages (jobs.ashbyhq.com/<company>/<job id>): save the job once the success message shows
export default defineContentScript({
    matches: ['*://jobs.ashbyhq.com/*'],
    main() {
        const sent = new Set<string>();
        let scheduled = false;

        const check = () => {
            scheduled = false;
            if (!DONE.test(document.body.innerText)) return;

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

function readJob(): ScrapedJob | null {
    const [, slug, id] = window.location.pathname.split('/');
    if (!slug || !id) return null;

    const company = slug.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const role = document.querySelector('h1')?.textContent?.trim() || document.title.split(/ [@|-] /)[0]?.trim() || '';

    // same link for the job page and its /application tab, so it's saved once
    return { company, role, location: '', link: `https://jobs.ashbyhq.com/${slug}/${id}`, source: 'ashby' };
}