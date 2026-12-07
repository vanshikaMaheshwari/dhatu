// Never show raw database or API errors to users. Map them to a short,
// translated message that says what happened and what to do. Our database
// functions raise custom SQLSTATE codes DH001..DH008 for expected failures.

interface ErrorLike {
  code?: string;
  message?: string;
  name?: string;
  status?: number;
}

export function errorKey(err: unknown): string {
  const e = (err ?? {}) as ErrorLike;
  const code = e.code ?? '';
  const msg = e.message ?? '';

  if (/^DH\d{3}$/.test(code)) return `errors.${code}`;
  if (code === 'invalid_credentials' || /invalid login credentials/i.test(msg)) return 'errors.invalidLogin';
  if (code === 'user_already_exists' || code === 'email_exists' || /already (been )?registered/i.test(msg)) {
    return 'errors.emailTaken';
  }
  if (code === 'weak_password' || /password should/i.test(msg)) return 'errors.weakPassword';
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (offline) return 'errors.network';
  // Online but the request never got an answer: the Dhatu server is unreachable
  // (wrong URL in .env, project paused or down), not the user's internet.
  if (/failed to fetch|network|load failed|fetch failed/i.test(msg)) return 'errors.server';
  return 'errors.generic';
}

/** Details go to the developer console in dev only; users see errorKey(). */
export function logError(context: string, err: unknown) {
  if (import.meta.env.DEV) console.error(`[dhatu] ${context}`, err);
}
