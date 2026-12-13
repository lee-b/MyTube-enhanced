import type Database from "better-sqlite3";

const MIGRATIONS_TABLE = "__drizzle_migrations";

/**
 * Journal timestamps of fork migrations that were applied under an earlier
 * number and have since been renumbered to follow upstream's migrations.
 *
 * The fork's blocked_channels migration was first released as 0029 (journal
 * `when` 1797176179048). Upstream later shipped its own 0029-0035, all dated
 * before that, so it became 0036. drizzle applies only migrations newer than
 * the most recently recorded one: left alone, the stale 0029 record would make
 * every upstream migration look already applied and skip them all.
 */
export const RENUMBERED_FORK_MIGRATIONS: readonly number[] = [1797176179048];

/**
 * Forget the records of renumbered fork migrations, so drizzle applies the
 * upstream migrations dated before them, then the renumbered migration again
 * (written to be idempotent). Returns how many records were removed. A no-op
 * on fresh databases and on ones that never ran the old numbering.
 */
export function forgetRenumberedForkMigrations(sqlite: Database.Database): number {
  const table = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(MIGRATIONS_TABLE);
  if (!table) return 0;

  const remove = sqlite.prepare(
    `DELETE FROM "${MIGRATIONS_TABLE}" WHERE created_at = ?`
  );
  let removed = 0;
  for (const createdAt of RENUMBERED_FORK_MIGRATIONS) {
    removed += remove.run(createdAt).changes;
  }
  return removed;
}
