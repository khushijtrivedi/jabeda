import { useEffect, useState } from 'react';
import { getToken, getEmail, signOut } from '@/utils/auth';
import { getOrCreateSheet, appendJob } from '@/utils/sheet';
import type { ScrapedJob } from '@/utils/type';
export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [scraped, setScraped] = useState<ScrapedJob | null>(null);
  const [saved, setSaved] = useState(false);

  async function loadUser(interactive: boolean) {
    const t = await getToken(interactive);
    if (t) {
      setToken(t);
      setEmail(await getEmail(t));
      setSheetId(await getOrCreateSheet(t));
    }
    setLoading(false);
  }

  useEffect(() => {
    loadUser(false);
  }, []);
  useEffect(() => {
    async function checkTab() {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      setSaved(false);
      if (!tab?.id) return setScraped(null);
      try {
        setScraped(await browser.tabs.sendMessage(tab.id, 'getJob'));
      } catch {
        setScraped(null);
      }
    }

    const onUpdated = (_id: number, info: { status?: string; url?: string }) => {
      if (info.status === 'complete' || info.url) setTimeout(checkTab, 1000);
    };

    checkTab();
    browser.tabs.onActivated.addListener(checkTab);
    browser.tabs.onUpdated.addListener(onUpdated);
    return () => {
      browser.tabs.onActivated.removeListener(checkTab);
      browser.tabs.onUpdated.removeListener(onUpdated);
    };
  }, []);
  async function handleSignOut() {
    if (token) await signOut(token);
    setToken(null);
    setEmail(null);
  }
  async function handleSave() {
    if (!token || !sheetId || !scraped) return;
    await appendJob(token, sheetId, {
      ...scraped,
      id: crypto.randomUUID(),
      source: 'linkedin',
      channel: 'portal',
      status: 'applied',
      dateSaved: new Date().toISOString().slice(0, 10),
      dateApplied: new Date().toISOString().slice(0, 10),
      lastEmailDate: null,
      notes: '',
    });
    setSaved(true);
  }
  if (loading) return null;

  return (
    <div className="min-h-screen bg-white text-gray-900">
      <header className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
        <div>
          <h1 className="text-lg font-semibold">Jabeda</h1>
          <p className="text-xs text-gray-500">The journal of every job you applied to</p>
        </div>
        {email && (
          <button onClick={handleSignOut} className="text-xs text-gray-500 hover:text-gray-900">
            Sign out
          </button>
        )}
      </header>

      <main className="flex flex-col items-center justify-center px-4 py-16 text-center">
        {email ? (
          <>
            <p className="text-xs text-gray-500">Signed in as {email}</p>
            {scraped ? (
              <div className="mt-4 w-full rounded-lg border border-gray-200 p-4 text-left">
                <p className="text-sm font-semibold">{scraped.role}</p>
                <p className="text-sm text-gray-600">{scraped.company}</p>
                <p className="text-xs text-gray-500">{scraped.location}</p>
                <button
                  onClick={handleSave}
                  disabled={saved}
                  className="mt-3 w-full rounded-md bg-gray-900 px-4 py-2 text-sm text-white hover:bg-gray-700 disabled:bg-green-600"
                >
                  {saved ? 'Saved ✓' : 'Save job'}
                </button>
              </div>
            ) : (
              <p className="mt-4 text-sm text-gray-500">Open a job page to save it.</p>
            )}
            {sheetId && (
              <a
                href={`https://docs.google.com/spreadsheets/d/${sheetId}`}
                target="_blank"
                className="mt-2 text-xs text-blue-600 underline"
              >
                Open your Sheet
              </a>
            )}
          </>
        ) : (
          <>
            <p className="text-sm font-medium">Connect your Google account</p>
            <p className="mt-1 text-xs text-gray-500">Jobs are saved to a Sheet in your own Drive.</p>
            <button
              onClick={() => loadUser(true)}
              className="mt-4 rounded-md bg-gray-900 px-4 py-2 text-sm text-white hover:bg-gray-700"
            >
              Sign in with Google
            </button>
          </>
        )}
      </main>
    </div>
  );
}