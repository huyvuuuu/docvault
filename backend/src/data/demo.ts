import { db } from "../db/database";

export const DEMO_USER_ID = "demo-user";
export const DEMO_WORKSPACE_ID = "demo-workspace";

export function seedDemoData(): void {
  db.prepare(`
    INSERT OR IGNORE INTO users (id, user_code, name, email, password_hash)
    VALUES (?, ?, ?, ?, ?)
  `).run(DEMO_USER_ID, "DVT-8492", "Nguyen", "nguyen@docvault.local", "development-only");

  db.prepare(`
    INSERT OR IGNORE INTO workspaces (id, owner_id, name)
    VALUES (?, ?, ?)
  `).run(DEMO_WORKSPACE_ID, DEMO_USER_ID, "My Workspace");

  db.prepare(`
    INSERT OR IGNORE INTO workspace_members (id, workspace_id, user_id, role, permission)
    VALUES (?, ?, ?, 'owner', 'view_download')
  `).run("demo-workspace-owner", DEMO_WORKSPACE_ID, DEMO_USER_ID);
}
