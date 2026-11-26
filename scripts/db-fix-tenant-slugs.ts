/**
 * Remove single-tenant UNIQUE(slug) constraints left over from before orgs.
 *
 * Catalog sources use the catalog id as their slug (e.g. "afdb-spn"). With a
 * global unique slug, only the first org could ever install a given portal;
 * every other org got a raw "Failed query: insert into sources" error.
 * Uniqueness is per org: (org_id, slug).
 *
 * Safe to run repeatedly. It only drops the global constraints and makes sure
 * the per-org unique indexes exist. It does not touch any rows.
 *
 *   pnpm db:fix-tenant-slugs           # show what would change
 *   pnpm db:fix-tenant-slugs --apply   # make the change
 */
import { neon } from "@neondatabase/serverless";

import { getDatabaseUrl } from "../lib/env";

const TABLES = ["sources", "regions", "countries", "service_lines"] as const;

async function main() {
  const apply = process.argv.includes("--apply");
  const sql = neon(getDatabaseUrl());

  const globalUniques = (await sql`
    select c.relname as table_name, con.conname as constraint_name
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and con.contype = 'u'
      and c.relname = any(${TABLES as unknown as string[]})
      and array_length(con.conkey, 1) = 1
      and (
        select a.attname from pg_attribute a
        where a.attrelid = con.conrelid and a.attnum = con.conkey[1]
      ) = 'slug'
  `) as Array<{ table_name: string; constraint_name: string }>;

  const looseIndexes = (await sql`
    select tablename as table_name, indexname as index_name
    from pg_indexes
    where schemaname = 'public'
      and tablename = any(${TABLES as unknown as string[]})
      and indexdef ilike 'create unique index%(slug)'
      and indexname not in (
        select con.conname from pg_constraint con
        join pg_class c on c.oid = con.conrelid
        where c.relname = any(${TABLES as unknown as string[]})
      )
  `) as Array<{ table_name: string; index_name: string }>;

  if (globalUniques.length === 0 && looseIndexes.length === 0) {
    console.log("Nothing to fix: slugs are already unique per org only.");
  }

  for (const row of globalUniques) {
    console.log(
      `${apply ? "Dropping" : "Would drop"} constraint ${row.constraint_name} on ${row.table_name}`,
    );
    if (apply) {
      await sql.query(
        `ALTER TABLE "${row.table_name}" DROP CONSTRAINT IF EXISTS "${row.constraint_name}"`,
      );
    }
  }

  for (const row of looseIndexes) {
    console.log(
      `${apply ? "Dropping" : "Would drop"} index ${row.index_name} on ${row.table_name}`,
    );
    if (apply) {
      await sql.query(`DROP INDEX IF EXISTS "${row.index_name}"`);
    }
  }

  for (const table of TABLES) {
    const statement = `CREATE UNIQUE INDEX IF NOT EXISTS "${table}_org_slug_idx" ON "${table}" ("org_id", "slug")`;
    if (apply) await sql.query(statement);
  }

  if (!apply && (globalUniques.length > 0 || looseIndexes.length > 0)) {
    console.log("\nDry run only. Re-run with --apply to make these changes.");
  } else if (apply) {
    console.log("Done. Every org can now install every catalog source.");
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
