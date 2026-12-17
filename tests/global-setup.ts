import { execSync } from "node:child_process";

const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgres://mian:mian_dev_pw@localhost:5432/mian_tours_test";

/** Migrates and seeds the dedicated TEST database. The development database is never touched by tests. */
export default function setup() {
  if (!/_test(\?|$)/.test(TEST_DB)) throw new Error("Refusing to run tests against a database whose name does not end in _test");
  const env = { ...process.env, DATABASE_URL: TEST_DB };
  execSync("npx drizzle-kit migrate", { env, stdio: "pipe" });
  execSync("npx tsx src/db/seed/run.ts", { env, stdio: "pipe" });
}
