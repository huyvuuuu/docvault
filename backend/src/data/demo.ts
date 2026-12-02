import { db } from "../db/database";

export const DEMO_USER_ID = "demo-user";
export const DEMO_WORKSPACE_ID = "demo-workspace";

export async function seedDemoData(): Promise<void> {
  await db.run(
    "INSERT INTO users (id, user_code, name, email, password_hash) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
    DEMO_USER_ID, "DVT-8492", "Nguyen", "nguyen@docvault.local", "development-only",
  );
  await db.run("INSERT INTO workspaces (id, owner_id, name) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", DEMO_WORKSPACE_ID, DEMO_USER_ID, "My Workspace");
  await db.run(
    "INSERT INTO workspace_members (id, workspace_id, user_id, role, permission) VALUES (?, ?, ?, 'owner', 'view_download') ON CONFLICT DO NOTHING",
    "demo-workspace-owner", DEMO_WORKSPACE_ID, DEMO_USER_ID,
  );
}
