import type { User } from "../types/user";

// Backup mode ("bản dự phòng"): the same screens with no server behind them.
// Turned on with VITE_DEMO=1 (npm run dev:demo). Every screen looks like a brand-new, empty account;
// only signing in, signing out and collapsing the sidebar do anything.
export const isDemo = import.meta.env.VITE_DEMO === "1";

export const demoToken = "demo-session";

export const demoUser: User = {
  id: "demo-user",
  userCode: "DVT-5372",
  workspaceId: "demo-workspace",
  name: "quang huy vũ",
  email: "demo@stargate.local",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** Stand-in for the server: answers every request as an empty account would. Writes are accepted and ignored. */
export async function demoFetch(path: string, init?: RequestInit): Promise<Response> {
  const method = (init?.method ?? "GET").toUpperCase();
  const route = path.split("?")[0];
  if (method !== "GET") return json({});
  if (route === "/api/auth/me") return json(demoUser);
  if (route.endsWith("/tree")) return json({ folders: [], rootFiles: [] });
  return json([]);
}
