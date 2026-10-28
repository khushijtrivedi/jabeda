import { getToken } from '@/utils/auth';
import { getOrCreateSheet, appendJob } from '@/utils/sheet';
import type { ScrapedJob } from '@/utils/type';

export default defineBackground(() => {
  browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  browser.runtime.onMessage.addListener((msg: { type?: string; job?: ScrapedJob }) => {
    if (msg.type === 'applied' && msg.job) saveApplied(msg.job);
  });
});

async function saveApplied(job: ScrapedJob) {
  const token = await getToken(false);
  if (!token) return;

  const stored = await browser.storage.local.get('savedLinks');
  const savedLinks: string[] = Array.isArray(stored.savedLinks) ? stored.savedLinks : [];
  if (savedLinks.includes(job.link)) return;

  const sheetId = await getOrCreateSheet(token);
  const today = new Date().toISOString().slice(0, 10);

  await appendJob(token, sheetId, {
    ...job,
    id: crypto.randomUUID(),
    channel: 'portal',
    status: 'applied',
    dateSaved: today,
    dateApplied: today,
    lastEmailDate: null,
    notes: '',
  });

  await browser.storage.local.set({ savedLinks: [...savedLinks, job.link] });
  await browser.action.setBadgeText({ text: '✓' });
  setTimeout(() => browser.action.setBadgeText({ text: '' }), 4000);
}