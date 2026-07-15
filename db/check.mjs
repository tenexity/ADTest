// Migration smoke-test: applies every migration to an in-memory PGlite (real
// Postgres, WASM) and asserts row-level security isolates tenants and fails
// closed. Run with:  npm run db:check
//
// This is the fast, DB-less way to catch a broken migration or a missing RLS
// policy before it reaches Neon.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const MIG_DIR = new URL("./migrations/", import.meta.url).pathname;
const db = new PGlite();

const files = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
for (const f of files) {
  const sql = readFileSync(join(MIG_DIR, f), "utf8").split("--> statement-breakpoint").join("\n");
  await db.exec(sql);
  console.log(`applied ${f}`);
}

const tables = (await db.query(
  "select count(*)::int n from information_schema.tables where table_schema='public'",
)).rows[0].n;
const policies = (await db.query("select count(*)::int n from pg_policies where schemaname='public'")).rows[0].n;
console.log(`schema: ${tables} tables, ${policies} RLS policies`);

const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
await db.exec(`insert into tenants (id,name,slug,erp) values ('${A}','Acme','acme','ECLIPSE'),('${B}','Globex','globex','PROPHET_21')`);
await db.exec(`insert into branches (tenant_id,code,name,city,state,zip,lat,lon) values
  ('${A}','CHA','Acme HQ','Chattanooga','TN','37402',35.04,-85.3),
  ('${B}','ATL','Globex HQ','Atlanta','GA','30336',33.74,-84.38)`);
await db.exec("create role app_user nosuperuser");
await db.exec("grant usage on schema public to app_user");
await db.exec("grant select,insert,update,delete on all tables in schema public to app_user");

async function seen(tenant) {
  await db.exec("begin");
  await db.exec("set local role app_user");
  if (tenant) await db.exec(`set local app.tenant_id = '${tenant}'`);
  const r = await db.query("select code from branches order by code");
  await db.exec("commit");
  return r.rows.map((x) => x.code);
}

const a = await seen(A), b = await seen(B), none = await seen(null);
const ok = a.join() === "CHA" && b.join() === "ATL" && none.length === 0;
console.log(`isolation: A=${JSON.stringify(a)} B=${JSON.stringify(b)} none=${JSON.stringify(none)}`);
if (!ok) {
  console.error("FAIL: tenant isolation not enforced");
  process.exit(1);
}
console.log("OK: migrations apply and tenant isolation holds");
