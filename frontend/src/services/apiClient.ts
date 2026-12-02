export type ServiceHealthState =
  | 'Ativo'
  | 'Inativo'
  | 'Parado'
  | 'Falha'
  | 'Não configurado';

export interface ApiErrorResponse {
  detail: string;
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
    throw new Error(errorBody?.detail ?? `Erro na requisição (${response.status})`);
  }

  return (await response.json()) as T;
}
