import type { ScrapedJob } from '@/utils/type';

const KEY = 'jabeda-form-job';
// a job form asks for these things (title or questions)
const JOB_WORDS = /\b(apply|applications?|applicants?|hiring|jobs?|roles?|interns?|internship|careers?|recruit\w*|positions?|openings?|resume|cv|linkedin|github|portfolio|notice period|ctc|salary|experience)\b/i;
// Google Forms: remember a job form, save it after "Your response has been recorded"
export default defineContentScript({
    matches: ['*://docs.google.com/forms/*'],
    main() {
        // the panel asks "what job is this page?" so it can show the Save card
        browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
            if (msg === 'getJob') sendResponse(readJob());
        });

        // submitting a form opens a new page ending in /formResponse
        if (!window.location.pathname.endsWith('/formResponse')) {
            const job = readJob();
            if (job) sessionStorage.setItem(KEY, JSON.stringify(job));
            return;
        }

        const stored = sessionStorage.getItem(KEY);
        if (!stored) return;
        sessionStorage.removeItem(KEY);
        browser.runtime.sendMessage({ type: 'applied', job: JSON.parse(stored) as ScrapedJob });
    },
});

function readJob(): ScrapedJob | null {
    const title = document.title.replace(/\s*-\s*Google Forms$/i, '').trim();
    const isJob = !!title && JOB_WORDS.test(`${title} ${document.body.innerText}`);
    console.log('[Jabeda] form check', { title, isJob });
    if (!isJob) return null;
    // "Acme - Backend Intern Application" -> company "Acme", role "Backend Intern Application"
    const [first = title, ...rest] = title.split(/\s+[-|:–]\s+/);
    const id = window.location.pathname.match(/\/forms\/d\/(?:e\/)?([^/]+)/)?.[1];

    return {
        company: rest.length ? first.trim() : title,
        role: rest.join(' - ').trim(),
        location: '',
        link: id ? `https://docs.google.com/forms/d/e/${id}/viewform` : window.location.href.split('?')[0] ?? '',
        source: 'google forms',
    };
}