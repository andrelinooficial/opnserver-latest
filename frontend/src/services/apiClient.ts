export type ServiceHealthState =
  | 'Ativo'
  | 'Inativo'
  | 'Parado'
  | 'Falha'
  | 'Não configurado';

export interface ApiErrorResponse {
  detail: string;
}

export class ApiError extends Error {
  status: number;
  retryAfterSeconds?: number;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

let pendingForegroundGets = 0;
let pendingMutations = 0;
let progressTimer: number | null = null;

const SILENT_GET_PREFIXES = ['/monitoring', '/health', '/network/ipv4/pending'];

function isSilentBackgroundGet(endpoint: string, method: string): boolean {
  if (method !== 'GET') return false;
  return SILENT_GET_PREFIXES.some((prefix) => endpoint.startsWith(prefix));
}

function syncGlobalCursor(): void {
  if (typeof document === 'undefined') return;
  const body = document.body;
  if (!body) return;

  if (pendingMutations > 0) {
    if (progressTimer !== null) {
      window.clearTimeout(progressTimer);
      progressTimer = null;
    }
    body.classList.remove('opn-cursor-progress');
    body.classList.add('opn-cursor-wait');
    return;
  }

  body.classList.remove('opn-cursor-wait');

  if (pendingForegroundGets > 0) {
    if (!body.classList.contains('opn-cursor-progress') && progressTimer === null) {
      progressTimer = window.setTimeout(() => {
        progressTimer = null;
        if (pendingForegroundGets > 0 && pendingMutations === 0) {
          document.body?.classList.add('opn-cursor-progress');
        }
      }, 120);
    }
  } else {
    if (progressTimer !== null) {
      window.clearTimeout(progressTimer);
      progressTimer = null;
    }
    body.classList.remove('opn-cursor-progress');
  }
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const isMutation = method !== 'GET' && method !== 'HEAD';
  const trackGet = !isMutation && !isSilentBackgroundGet(endpoint, method);

  if (isMutation) {
    pendingMutations += 1;
    syncGlobalCursor();
  } else if (trackGet) {
    pendingForegroundGets += 1;
    syncGlobalCursor();
  }

  try {
    const response = await fetch(`/api${endpoint}`, {
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
      ...options,
    });

    if (!response.ok) {
      const errorBody = (await response.json().catch(() => null)) as ApiErrorResponse | null;
      const retryAfterHeader = response.headers.get('Retry-After');
      const retryParsed = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : NaN;
      const retryAfterSeconds = Number.isFinite(retryParsed) && retryParsed > 0 ? retryParsed : undefined;

      throw new ApiError(
        errorBody?.detail ?? `Erro na requisição (${response.status})`,
        response.status,
        retryAfterSeconds
      );
    }

    return (await response.json()) as T;
  } finally {
    if (isMutation) {
      pendingMutations = Math.max(0, pendingMutations - 1);
    } else if (trackGet) {
      pendingForegroundGets = Math.max(0, pendingForegroundGets - 1);
    }
    syncGlobalCursor();
  }
}
