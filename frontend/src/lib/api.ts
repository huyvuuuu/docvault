const configuredApiUrl = import.meta.env.VITE_API_URL?.replace(/\/$/, "") ?? "";

export function apiBaseUrl(): string {
  if (configuredApiUrl) return configuredApiUrl;
  if (window.location.protocol === "file:") return "http://localhost:3000";
  return window.location.origin;
}

export function apiUrl(path: string): string {
  if (!path.startsWith("/")) return path;
  if (configuredApiUrl || window.location.protocol === "file:") return `${apiBaseUrl()}${path}`;
  return path;
}

export function apiHeaders(headers?: HeadersInit): Headers {
  const nextHeaders = new Headers(headers);
  nextHeaders.set("ngrok-skip-browser-warning", "true");
  return nextHeaders;
}

export function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(apiUrl(input), { ...init, headers: apiHeaders(init?.headers) });
}
