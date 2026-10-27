export async function getToken(interactive: boolean): Promise<string | null> {
  try {
    const result = await browser.identity.getAuthToken({ interactive });
    return result.token ?? null;
  } catch {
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
}