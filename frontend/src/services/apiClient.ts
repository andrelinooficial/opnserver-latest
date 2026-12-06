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

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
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
}
