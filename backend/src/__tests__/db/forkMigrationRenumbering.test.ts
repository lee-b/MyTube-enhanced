import Database from "better-sqlite3";
import fs from "fs";
import os from "os";
import path from "path";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, describe, expect, it } from "vitest";
import {
  RENUMBERED_FORK_MIGRATIONS,
  forgetRenumberedForkMigrations,
} from "../../db/forkMigrationRenumbering";

const migrationsFolder = path.join(__dirname, "../../../drizzle");
const journal = JSON.parse(
  fs.readFileSync(path.join(migrationsFolder, "meta/_journal.json"), "utf8")
) as { entries: Array<{ tag: string; when: number }> };

const tables = (sqlite: Database.Database) =>
  (sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map(
    (row) => row.name
  );

describe("forgetRenumberedForkMigrations", () => {
  const opened: Database.Database[] = [];
  const open = () => {
    const sqlite = new Database(":memory:");
    opened.push(sqlite);
    return sqlite;
  };
  afterEach(() => {
    opened.splice(0).forEach((sqlite) => sqlite.close());
  });

  it("does nothing on a database without a migrations table", () => {
    expect(forgetRenumberedForkMigrations(open())).toBe(0);
  });

  it("no journal entry still uses a renumbered timestamp", () => {
    const whens = journal.entries.map((entry) => entry.when);
    for (const stale of RENUMBERED_FORK_MIGRATIONS) {
      expect(whens).not.toContain(stale);
    }
  });

  it("lets upstream migrations dated before the old fork record apply", () => {
    const sqlite = open();
    const db = drizzle(sqlite);
    // A fork database from before the renumbering: everything up to 0028,
    // plus blocked_channels recorded as 0029 under its old timestamp.
    const upTo0028 = journal.entries.findIndex((entry) => entry.tag.startsWith("0029_"));
    const partial = fs.mkdtempSync(path.join(os.tmpdir(), "mytube-fork-migrations-"));
    try {
      fs.mkdirSync(path.join(partial, "meta"));
      for (const entry of journal.entries.slice(0, upTo0028)) {
        fs.copyFileSync(path.join(migrationsFolder, `${entry.tag}.sql`), path.join(partial, `${entry.tag}.sql`));
      }
      fs.writeFileSync(
        path.join(partial, "meta/_journal.json"),
        JSON.stringify({ ...journal, entries: journal.entries.slice(0, upTo0028) })
      );
      migrate(db, { migrationsFolder: partial });
    } finally {
      fs.rmSync(partial, { recursive: true, force: true });
    }
    sqlite.exec(
      fs.readFileSync(path.join(migrationsFolder, "0036_blocked_channels.sql"), "utf8").replace(/--> statement-breakpoint/g, "")
    );
    sqlite
      .prepare('INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)')
      .run("old-0029-blocked-channels", RENUMBERED_FORK_MIGRATIONS[0]);
    sqlite.prepare("INSERT INTO blocked_channels VALUES ('u', 'youtube', 'k', NULL, NULL, 'Name', 1)").run();

    expect(forgetRenumberedForkMigrations(sqlite)).toBe(1);
    migrate(db, { migrationsFolder });

    // Upstream's 0029-0035 ran, and the renumbered 0036 re-ran harmlessly.
    expect(tables(sqlite)).toEqual(expect.arrayContaining(["author_profiles", "federation_peers", "blocked_channels"]));
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM blocked_channels").get()).toEqual({ n: 1 });
    const recorded = sqlite.prepare('SELECT COUNT(*) AS n FROM "__drizzle_migrations"').get() as { n: number };
    expect(recorded.n).toBe(journal.entries.length);
    // A second boot finds nothing left to forget.
    expect(forgetRenumberedForkMigrations(sqlite)).toBe(0);
  });
});
