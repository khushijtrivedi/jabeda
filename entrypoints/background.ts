import { getToken } from '@/utils/auth';
import { syncGmail } from '@/utils/gmail';
import { saveJob } from '@/utils/jobs';
import { getOrCreateSheet } from '@/utils/sheet';
import { updateDashboard } from '@/utils/dashboard';
import type { ScrapedJob } from '@/utils/type';

export default defineBackground(() => {
  browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  browser.runtime.onMessage.addListener(async (msg: { type?: string; job?: ScrapedJob }) => {
    if (msg.type !== 'applied' || !msg.job) return;
    const token = await getToken(false);
    if (token) await saveJob(token, msg.job);
  });

  browser.alarms.get('gmail-sync').then((alarm) => {
    if (!alarm) browser.alarms.create('gmail-sync', { delayInMinutes: 1, periodInMinutes: 24 * 60 });
  });

  browser.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name !== 'gmail-sync') return;
    const token = await getToken(false);
        if (!token) return;
    await syncGmail(token);
    await updateDashboard(token, await getOrCreateSheet(token));
  });
});