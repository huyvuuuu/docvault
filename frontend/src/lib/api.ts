import { demoFetch, isDemo } from "./demo";

const configuredApiUrl = import.meta.env.VITE_API_URL?.replace(/\/$/, "") ?? "";

export function apiUrl(path: string): string {
  if (!path.startsWith("/")) return path;
  return configuredApiUrl ? `${configuredApiUrl}${path}` : path;
}

export function apiHeaders(headers?: HeadersInit): Headers {
  return new Headers(headers);
}

export function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  if (isDemo) return demoFetch(input, init);
  return fetch(apiUrl(input), { ...init, headers: apiHeaders(init?.headers) });
}
