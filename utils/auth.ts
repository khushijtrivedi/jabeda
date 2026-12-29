export async function getToken(interactive: boolean): Promise<string | null> {
  try {
    const result = await browser.identity.getAuthToken({ interactive });
    // keep the token while the browser is open, so closing the panel doesn't log you out
    if (result.token) await browser.storage.session.set({ token: result.token, tokenAt: Date.now() });
    return result.token ?? null;
  } catch (err) {
    console.log('[Jabeda] getAuthToken failed', err);
    // Chrome forgot the grant: reuse the last token while it's still fresh (Google tokens last 1 hour)
    const { token, tokenAt } = await browser.storage.session.get(['token', 'tokenAt']);
    if (typeof token === 'string' && typeof tokenAt === 'number' && Date.now() - tokenAt < 55 * 60e3) return token;
    return null;
  }
}

export async function getEmail(token: string): Promise<string> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data: { email: string } = await res.json();
  return data.email;
}

export async function signOut(token: string): Promise<void> {
  await browser.identity.removeCachedAuthToken({ token });
  await browser.storage.session.remove(['token', 'tokenAt']);
}