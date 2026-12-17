/* Creates the FIRST Super Admin. Run once, in a terminal: npm run admin:create */
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as s from "../src/db/schema";
import { SetupError, createFirstSuperAdmin, superAdminExists } from "../src/server/auth/first-super-admin";

config({ path: ".env.local" });
config();

async function main() {
  if (!process.stdin.isTTY) throw new SetupError("Run this in an interactive terminal (passwords are never read from arguments or files).");
  const url = process.env.DATABASE_URL;
  if (!url) throw new SetupError("DATABASE_URL is not set.");
  const client = postgres(url, { max: 1, prepare: false });
  const db = drizzle(client, { schema: s });

  let hidden = false;
  const output = new Writable({ write(chunk, _enc, done) { if (!hidden) process.stdout.write(chunk); done(); } });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  const secret = async (label: string) => {
    process.stdout.write(label);
    hidden = true;
    try { return await rl.question(""); } finally { hidden = false; process.stdout.write("\n"); }
  };
  try {
    if (await superAdminExists(db)) throw new SetupError("A Super Admin already exists. Nothing was changed.");
    console.log(`Database: ${new URL(url).host}${new URL(url).pathname}`);
    const fullName = await rl.question("Full name: ");
    const email = await rl.question("Email: ");
    const password = await secret("Password (at least 12 characters, not shown): ");
    if ((await secret("Repeat the password: ")) !== password) throw new SetupError("The passwords do not match.");
    const user = await createFirstSuperAdmin(db, { fullName, email, password });
    console.log(`Super Admin created: ${user.email}. Sign in at /admin/login.`);
  } finally {
    rl.close();
    await client.end();
  }
}

main().catch((err) => {
  console.error(err instanceof SetupError ? err.message : err);
  process.exit(1);
});
