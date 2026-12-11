// API client:
// - Never stores tokens or user state in localStorage/sessionStorage.
// - Keeps CSRF token strictly in JS module memory.
// - Safely parses responses so non-JSON / HTML never throws SyntaxError.

let memoryCsrfToken = '';

export function setMemoryCsrfToken(token: string): void {
  memoryCsrfToken = token || '';
}

export function hasMemoryCsrfToken(): boolean {
  return Boolean(memoryCsrfToken);
}

export class ApiError extends Error {
  status: number;
  retryAfterSeconds?: number;
  retryable?: boolean;

  constructor(
    message: string,
    status: number,
    retryAfterSeconds?: number,
    retryable?: boolean
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
    this.retryable = retryable;
  }
}

export function getClientTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && typeof tz === 'string' ? tz : 'UTC';
  } catch {
    return 'UTC';
  }
}

async function refreshWorkspaceCsrfToken(clientTz: string): Promise<boolean> {
  try {
    const bootRes = await fetch('/api/learn/dashboard', {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Requested-With': 'LinguaFlow',
        'X-Timezone': clientTz,
      },
      credentials: 'include',
    });
    if (bootRes.ok) {
      const bootJson = (await bootRes.json()) as { csrfToken?: string };
      if (bootJson.csrfToken) {
        setMemoryCsrfToken(bootJson.csrfToken);
        return true;
      }
    }
  } catch {
    // Proceed and let primary request surface network error if offline
  }
  return false;
}

export async function apiFetch<T>(
  url: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    skipUnauthorizedHandler?: boolean;
  } = {}
): Promise<T> {
  const method = options.method || 'GET';
  const clientTz = getClientTimezone();

  // Ensure workspace CSRF token is initialized before workspace mutations
  if (method !== 'GET' && !memoryCsrfToken && !url.startsWith('/api/public/')) {
    await refreshWorkspaceCsrfToken(clientTz);
  }

  const executeRequest = async (): Promise<Response> => {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Requested-With': 'LinguaFlow',
      'X-Timezone': clientTz,
    };

    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (method !== 'GET' && memoryCsrfToken) {
      headers['X-CSRF-Token'] = memoryCsrfToken;
    }

    try {
      return await fetch(url, {
        method,
        headers,
        credentials: 'include',
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
    } catch {
      throw new ApiError('Network unavailable. Check your connection and try again.', 0);
    }
  };

  let response = await executeRequest();
  let contentType = response.headers.get('content-type') || '';
  let rawText = await response.text();

  const parseBody = (ct: string, text: string): Record<string, unknown> | null => {
    if (text && (ct.includes('application/json') || text.trim().startsWith('{'))) {
      try {
        return JSON.parse(text) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  };

  let parsed = parseBody(contentType, rawText);

  // Recover transparently once if server restarted or workspace cookie rotated
  if (
    !response.ok &&
    response.status === 403 &&
    method !== 'GET' &&
    !url.startsWith('/api/public/') &&
    typeof parsed?.error === 'string' &&
    /csrf/i.test(parsed.error)
  ) {
    const refreshed = await refreshWorkspaceCsrfToken(clientTz);
    if (refreshed) {
      response = await executeRequest();
      contentType = response.headers.get('content-type') || '';
      rawText = await response.text();
      parsed = parseBody(contentType, rawText);
    }
  }

  if (!response.ok) {
    const retryAfterHeader = response.headers.get('retry-after');
    const retryAfterSeconds =
      typeof parsed?.retryAfterSeconds === 'number'
        ? parsed.retryAfterSeconds
        : retryAfterHeader
        ? Number(retryAfterHeader)
        : undefined;

    const fallbackMsg =
      response.status === 429
        ? `Too many requests. Please wait ${retryAfterSeconds || 10}s and try again.`
        : response.status >= 500
        ? 'Service temporarily unavailable. Please try again.'
        : 'Request could not be completed.';

    const message =
      typeof parsed?.error === 'string' && parsed.error.trim()
        ? parsed.error
        : fallbackMsg;
    const retryable =
      typeof parsed?.retryable === 'boolean' ? parsed.retryable : undefined;

    throw new ApiError(message, response.status, retryAfterSeconds, retryable);
  }

  if (!parsed) {
    throw new ApiError('Unexpected response from server. Please refresh and try again.', response.status);
  }

  if (typeof parsed.csrfToken === 'string') {
    setMemoryCsrfToken(parsed.csrfToken);
  }

  return parsed as T;
}
