import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getServerEnv } from "@/lib/env";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { __pg?: ReturnType<typeof postgres> };

function createClient() {
  const { DATABASE_URL, NODE_ENV } = getServerEnv();
  return postgres(DATABASE_URL, {
    max: NODE_ENV === "production" ? 10 : 5,
    idle_timeout: 20,
    // Supabase's transaction pooler does not support prepared statements.
    prepare: false,
  });
}

const client = globalForDb.__pg ?? createClient();
if (process.env.NODE_ENV !== "production") globalForDb.__pg = client;

export const db = drizzle(client, { schema });
export type Database = typeof db;
export { client as sql };
