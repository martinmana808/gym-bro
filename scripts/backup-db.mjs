#!/usr/bin/env node
/**
 * A JSON copy of every table, before a migration touches production.
 *
 *   node scripts/backup-db.mjs            # .backups/gym-bro-prod-YYYYMMDD-HHMM.json
 *   node scripts/backup-db.mjs pre0009    # .backups/gym-bro-prod-YYYYMMDD-pre0009.json
 *
 * Reads LIFEDATA_DATABASE_URL (environment, or `.env.lifedata` like the Life
 * data job) inside a `read only` transaction, so it cannot change anything.
 * The file is the same shape as the earlier backups: { table: [rows] }.
 * It never overwrites a file that is already there.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function loadUrl(env = process.env) {
  if (env.LIFEDATA_DATABASE_URL) return env.LIFEDATA_DATABASE_URL;
  const file = path.join(REPO, ".env.lifedata");
  if (!fs.existsSync(file)) return null;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = /^\s*LIFEDATA_DATABASE_URL\s*=\s*(.*)$/.exec(line);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  return null;
}

async function main(label) {
  const url = loadUrl();
  if (!url) throw new Error("no LIFEDATA_DATABASE_URL (env or .env.lifedata)");
  const now = new Date();
  const stamp = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .formatToParts(now)
    .reduce((o, p) => ({ ...o, [p.type]: p.value }), {});
  const day = `${stamp.year}${stamp.month}${stamp.day}`;
  const name = `gym-bro-prod-${day}-${label || `${stamp.hour}${stamp.minute}`}.json`;
  const dir = path.join(REPO, ".backups");
  const file = path.join(dir, name);
  if (fs.existsSync(file)) throw new Error(`${file} already exists — pick another label`);

  const { default: postgres } = await import("postgres");
  const sql = postgres(url, { max: 1, prepare: false, connect_timeout: 20 });
  try {
    const dump = await sql.begin("read only", async (sql) => {
      const tables = await sql`
        select table_name from information_schema.tables
         where table_schema = 'public' and table_type = 'BASE TABLE'
           and table_name not like '\\_\\_%'
         order by table_name`;
      const out = {};
      for (const { table_name: t } of tables) out[t] = await sql`select * from ${sql(t)}`;
      return out;
    });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(dump, null, 2) + "\n", { flag: "wx" });
    const counts = Object.entries(dump).map(([t, rows]) => `${t} ${rows.length}`);
    console.log(`backed up ${counts.join(", ")}\n→ ${file}`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main(process.argv[2]).catch((e) => {
  console.error(`[backup] ${e?.message ?? e}`);
  process.exit(1);
});
