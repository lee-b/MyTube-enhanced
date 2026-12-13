import Database from "better-sqlite3";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Real in-memory sqlite handed to the self-heal via the mocked db module.
const mocks = vi.hoisted(() => ({ sqlite: undefined as any }));

vi.mock("../../db", () => ({
  get sqlite() {
    return mocks.sqlite;
  },
  db: {},
}));

vi.mock("../../services/storageService/authorCollectionUtils", () => ({
  backfillLegacyCollectionOrigins: vi.fn(),
}));
vi.mock("../../services/storageService/migrations/legacyTwitchDownloads", () => ({
  deduplicateVideoDownloadsBySourceAndPlatform: vi.fn(),
  normalizeLegacyTwitchDownloads: vi.fn(),
}));
vi.mock("../../services/storageService/migrations/dataBackfill", () => ({
  backfillDownloadHistoryMediaTypes: vi.fn(),
  backfillDownloadHistoryVideoIds: vi.fn(),
  populateVideoFileSizes: vi.fn(),
}));

/**
 * Same self-heal as the other table-creating migrations: if drizzle aborted
 * its batch before 0036, blocked_channels must still exist, or every search
 * (which reads the block list) would fail with "no such table".
 */
describe("ensureBlockedChannelsTable (migration 0036 self-heal)", () => {
  let sqlite: Database.Database;
  let ensureBlockedChannelsTable: typeof import("../../services/storageService/migrations/schemaMigrations").ensureBlockedChannelsTable;

  beforeAll(async () => {
    sqlite = new Database(":memory:");
    mocks.sqlite = sqlite;
    ({ ensureBlockedChannelsTable } = await import(
      "../../services/storageService/migrations/schemaMigrations"
    ));
  });

  afterAll(() => sqlite.close());

  it("creates the table and index, idempotently, matching the drizzle schema", () => {
    ensureBlockedChannelsTable();
    ensureBlockedChannelsTable();

    const columns = (
      sqlite.prepare("PRAGMA table_info(blocked_channels)").all() as Array<{ name: string; pk: number }>
    );
    expect(columns.map((column) => column.name)).toEqual([
      "user_id",
      "platform",
      "channel_key",
      "channel_id",
      "channel_url",
      "name",
      "created_at",
    ]);
    expect(columns.filter((column) => column.pk > 0).map((column) => column.name)).toEqual([
      "user_id",
      "platform",
      "channel_key",
    ]);
    expect(
      sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_blocked_channels_user'")
        .get()
    ).toBeTruthy();
  });
});
