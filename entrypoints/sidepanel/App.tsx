import { useEffect, useState } from "react";
import { getToken, getEmail, signOut } from "@/utils/auth";
import { getOrCreateSheet } from "@/utils/sheet";
import { saveJob } from "@/utils/jobs";
import { syncGmail, getStoredEmails } from "@/utils/gmail";
import type { JobEmail, ScrapedJob } from "@/utils/type";
import { updateDashboard } from "@/utils/dashboard";

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [scraped, setScraped] = useState<ScrapedJob | null>(null);
  const [saved, setSaved] = useState(false);
  const [emails, setEmails] = useState<JobEmail[]>([]);
  const [syncing, setSyncing] = useState(false);

  async function loadUser(interactive: boolean) {
    const t = await getToken(interactive);
    if (t) {
      setToken(t);
      setEmail(await getEmail(t));
      setSheetId(await getOrCreateSheet(t));
      setEmails(await getStoredEmails());
    }
    setLoading(false);
  }

  useEffect(() => {
    loadUser(false);
  }, []);

  useEffect(() => {
    async function checkTab() {
      const [tab] = await browser.tabs.query({
        active: true,
        currentWindow: true,
      });
      setSaved(false);
      if (!tab?.id) return setScraped(null);
      try {
        const job = await browser.tabs.sendMessage(tab.id, "getJob");
        console.log("[Jabeda] page job", tab.url, job);
        setScraped(job);
      } catch (err) {
        console.log("[Jabeda] page job failed", tab.url, err);
        setScraped(null);
      }
    }

    const onUpdated = (
      _id: number,
      info: { status?: string; url?: string },
    ) => {
      if (info.status === "complete" || info.url) setTimeout(checkTab, 1000);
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
    if (!token || !scraped) return;
    await saveJob(token, scraped);
    setSaved(true);
  }

  async function handleSync() {
    if (!token) return;
    setSyncing(true);
    try {
      setEmails(await syncGmail(token));
      if (sheetId) await updateDashboard(token, sheetId);
    } catch (err) {
      console.log('[Jabeda] sync failed', err);
    } finally {
      setSyncing(false);
    }
  }

  if (loading) return null;

  return (
    <div className="min-h-screen bg-white text-gray-900">
      <header className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
        <div>
          <h1 className="text-lg font-semibold">Jabeda</h1>
          <p className="text-xs text-gray-500">
            The journal of every job you applied to
          </p>
        </div>
        {email && (
          <button
            onClick={handleSignOut}
            className="text-xs text-gray-500 hover:text-gray-900"
          >
            Sign out
          </button>
        )}
      </header>

      <main className="flex flex-col items-center px-4 py-8 text-center">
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
                  {saved ? "Saved ✓" : "Save job"}
                </button>
              </div>
            ) : (
              <p className="mt-4 text-sm text-gray-500">
                Open a job page to save it.
              </p>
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

            <div className="mt-6 w-full text-left">
              <button
                onClick={handleSync}
                disabled={syncing}
                className="w-full rounded-md border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50 disabled:opacity-50"
              >
                {syncing ? "Syncing…" : "Sync Gmail"}
              </button>
              {emails.length > 0 && (
                <p className="mt-3 text-xs text-gray-500">
                  {emails.length} job emails
                </p>
              )}
              <ul className="mt-2 flex flex-col gap-2">
                {emails.map((e) => (
                  <li
                    key={e.id}
                    className="rounded-md border border-gray-200 p-2"
                  >
                    <p className="truncate text-xs text-gray-500">{e.from}</p>
                    <p className="text-sm font-medium">{e.subject}</p>
                    <p className="line-clamp-2 text-xs text-gray-600">
                      {e.snippet}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm font-medium">Connect your Google account</p>
            <p className="mt-1 text-xs text-gray-500">
              Jobs are saved to a Sheet in your own Drive.
            </p>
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
