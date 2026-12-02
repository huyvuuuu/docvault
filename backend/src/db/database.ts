import fs from "node:fs";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";
import { env } from "../config/env";

// timestamptz columns come back as ISO strings, 64-bit integers and numerics as numbers.
pg.types.setTypeParser(1184, (value) => new Date(value).toISOString());
pg.types.setTypeParser(20, (value) => Number(value));
pg.types.setTypeParser(1700, (value) => Number(value));

export const pool = new pg.Pool({
  connectionString: env.databaseUrl,
  max: Number(process.env.DATABASE_POOL_SIZE ?? 10),
  // Hosted databases (Supabase, Neon, ...) require TLS; set DATABASE_SSL=true for them.
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
});

// The client of the transaction that is running, so repositories need not pass it around.
const transactionClient = new AsyncLocalStorage<pg.PoolClient>();

type Compiled = { text: string; values: unknown[] };

// Statements are written with `?` (in order) or `@name` (from an object) and turned into $1, $2, ...
function compile(sql: string, params: unknown[]): Compiled {
  const first = params[0];
  const named = params.length === 1 && first !== null && typeof first === "object" && !Array.isArray(first) && !(first instanceof Date) && !Buffer.isBuffer(first);
  const values: unknown[] = [];
  if (named) {
    const positions = new Map<string, number>();
    const text = sql.replace(/@([A-Za-z_][A-Za-z0-9_]*)/g, (_match, name: string) => {
      if (!positions.has(name)) { values.push((first as Record<string, unknown>)[name]); positions.set(name, values.length); }
      return `$${positions.get(name)}`;
    });
    return { text, values };
  }
  let count = 0;
  const text = sql.replace(/\?/g, () => { values.push(params[count]); count += 1; return `$${count}`; });
  return { text, values };
}

async function run(sql: string, params: unknown[]): Promise<pg.QueryResult> {
  const { text, values } = compile(sql, params);
  return (transactionClient.getStore() ?? pool).query(text, values);
}

export type Statement = {
  get: <T = any>(...params: unknown[]) => Promise<T | undefined>;
  all: <T = any>(...params: unknown[]) => Promise<T[]>;
  run: (...params: unknown[]) => Promise<{ changes: number }>;
};

export const db = {
  get: async <T = any>(sql: string, ...params: unknown[]): Promise<T | undefined> => (await run(sql, params)).rows[0] as T | undefined,
  all: async <T = any>(sql: string, ...params: unknown[]): Promise<T[]> => (await run(sql, params)).rows as T[],
  run: async (sql: string, ...params: unknown[]): Promise<{ changes: number }> => ({ changes: (await run(sql, params)).rowCount ?? 0 }),
  /** Runs one or more statements that take no parameters. */
  exec: async (sql: string): Promise<void> => { await (transactionClient.getStore() ?? pool).query(sql); },
  /** A statement written once and used many times: `const find = db.prepare("... WHERE id = ?")`, then `await find.get(id)`. */
  prepare: (sql: string): Statement => ({
    get: async <T = any>(...params: unknown[]) => (await run(sql, params)).rows[0] as T | undefined,
    all: async <T = any>(...params: unknown[]) => (await run(sql, params)).rows as T[],
    run: async (...params: unknown[]) => ({ changes: (await run(sql, params)).rowCount ?? 0 }),
  }),
  /** Everything `work` does against the database commits together, or none of it does. */
  transaction: async <T>(work: () => Promise<T>): Promise<T> => {
    if (transactionClient.getStore()) return work();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await transactionClient.run(client, work);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  },
};

// Creates the tables on a new database. Safe to run on every start.
export const dbReady: Promise<void> = (async () => {
  const schema = fs.readFileSync(path.resolve("src/db/scheme.sql"), "utf8");
  await pool.query(schema);
})();
