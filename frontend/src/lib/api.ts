// Đọc VITE_API_URL (bỏ dấu / cuối); không có thì rỗng
import { demoFetch, isDemo } from "./demo";

const configuredApiUrl = import.meta.env.VITE_API_URL?.replace(/\/$/, "") ?? "";

// apiUrl(path): đã là địa chỉ đầy đủ → giữ nguyên; có VITE_API_URL → ghép vào trước
// apiHeaders: tạo object Headers
export function apiUrl(path: string): string {
  if (!path.startsWith("/")) return path;
  return configuredApiUrl ? `${configuredApiUrl}${path}` : path;
}

export function apiHeaders(headers?: HeadersInit): Headers {
  return new Headers(headers);
}

// apiFetch: chế độ demo → dữ liệu giả; còn lại gọi fetch với địa chỉ đầy đủ
export function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  if (isDemo) return demoFetch(input, init);
  return fetch(apiUrl(input), { ...init, headers: apiHeaders(init?.headers) });
}
