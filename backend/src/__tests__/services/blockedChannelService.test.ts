import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  db: undefined as any,
}));

vi.mock("../../db", () => ({
  get db() {
    return mocks.db;
  },
}));

describe("blockedChannelService", () => {
  let sqlite: Database.Database;
  let service: typeof import("../../services/blockedChannelService");

  beforeAll(async () => {
    sqlite = new Database(":memory:");
    sqlite.exec(`
      CREATE TABLE videos (
        id text PRIMARY KEY, title text NOT NULL, author text, source text,
        channel_url text, visibility integer, created_at text NOT NULL
      );
      CREATE TABLE blocked_channels (
        user_id text NOT NULL,
        platform text NOT NULL,
        channel_key text NOT NULL,
        channel_id text,
        channel_url text,
        name text NOT NULL,
        created_at integer NOT NULL,
        PRIMARY KEY (user_id, platform, channel_key)
      );
    `);
    mocks.db = drizzle(sqlite);
    service = await import("../../services/blockedChannelService");
  });

  afterAll(() => sqlite.close());

  beforeEach(() => {
    sqlite.exec("DELETE FROM videos; DELETE FROM blocked_channels;");
  });

  const addVideo = (
    id: string,
    author: string,
    source: string,
    channelUrl: string | null = null,
    visibility = 1,
  ) =>
    sqlite
      .prepare(
        "INSERT INTO videos (id, title, author, source, channel_url, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?, '0')",
      )
      .run(id, `title ${id}`, author, source, channelUrl, visibility);

  const UC = "UCabcdefghijklmnopqrstuv";

  describe("identity helpers", () => {
    it("extracts channel ids from YouTube and Bilibili channel URLs only", () => {
      expect(service.channelIdFromUrl("youtube", `https://www.youtube.com/channel/${UC}/videos`)).toBe(UC);
      expect(service.channelIdFromUrl("YouTube", "https://www.youtube.com/@someone")).toBeUndefined();
      expect(service.channelIdFromUrl("bilibili", "https://space.bilibili.com/12345?spm=x")).toBe("12345");
      expect(service.channelIdFromUrl("youtube", undefined)).toBeUndefined();
    });

    it("normalizes channel URLs and names so equivalents compare equal", () => {
      expect(service.normalizeChannelUrl("https://m.youtube.com/@Foo/videos/?x=1")).toBe(
        service.normalizeChannelUrl("https://www.youtube.com/@foo"),
      );
      expect(service.normalizeChannelName("  Some   Channel ")).toBe("some channel");
    });
  });

  describe("BlockedChannelMatcher", () => {
    const block = (overrides: Partial<import("../../services/blockedChannelService").BlockedChannel>) => ({
      platform: "youtube" as const,
      channelKey: "k",
      name: "Spam Channel",
      createdAt: 0,
      ...overrides,
    });

    it("matches by id when both sides have one, and never by name alone then", () => {
      const matcher = new service.BlockedChannelMatcher([block({ channelId: UC })]);
      expect(matcher.matches({ platform: "youtube", channelId: UC, name: "Renamed" })).toBe(true);
      // Same display name, different channel: not blocked.
      expect(
        matcher.matches({ platform: "youtube", channelId: "UCzzzzzzzzzzzzzzzzzzzzzz", name: "Spam Channel" }),
      ).toBe(false);
    });

    it("falls back to the name when the candidate has no id", () => {
      const matcher = new service.BlockedChannelMatcher([block({ channelId: UC })]);
      expect(matcher.matches({ platform: "youtube", name: "spam  channel" })).toBe(true);
      expect(matcher.matches({ platform: "youtube", name: "Other" })).toBe(false);
    });

    it("matches id-less blocks by name even against candidates with ids", () => {
      const matcher = new service.BlockedChannelMatcher([block({})]);
      expect(matcher.matches({ platform: "youtube", channelId: UC, name: "SPAM CHANNEL" })).toBe(true);
    });

    it("matches by channel URL and keeps platforms apart", () => {
      const matcher = new service.BlockedChannelMatcher([
        block({ channelUrl: "https://www.youtube.com/@spam" }),
      ]);
      expect(matcher.matches({ platform: "youtube", channelUrl: "https://youtube.com/@spam/" })).toBe(true);
      expect(matcher.matches({ platform: "bilibili", name: "Spam Channel" })).toBe(false);
      expect(new service.BlockedChannelMatcher([]).isEmpty).toBe(true);
    });
  });

  describe("block list persistence", () => {
    it("blocks, lists per user, refreshes on re-block, and unblocks", () => {
      const first = service.blockChannel("u1", {
        platform: "youtube",
        name: " Spam ",
        channelUrl: `https://www.youtube.com/channel/${UC}`,
      });
      expect(first.channelKey).toBe(UC);
      expect(first.channelId).toBe(UC);
      expect(first.name).toBe("Spam");

      service.blockChannel("u1", { platform: "youtube", name: "Spam renamed", channelId: UC });
      service.blockChannel("u1", { platform: "bilibili", name: "Noise" });

      const list = service.listBlockedChannels("u1");
      expect(list.map((entry) => [entry.platform, entry.channelKey, entry.name])).toEqual([
        ["bilibili", "name:noise", "Noise"],
        ["youtube", UC, "Spam renamed"],
      ]);
      expect(service.listBlockedChannels("u2")).toEqual([]);

      expect(service.unblockChannel("u1", "youtube", UC)).toBe(true);
      expect(service.unblockChannel("u1", "youtube", UC)).toBe(false);
      expect(service.listBlockedChannels("u1")).toHaveLength(1);
    });

    it("refuses to block a channel the library holds videos from", () => {
      addVideo("v1", "Spam", "youtube", "https://www.youtube.com/@spam");
      addVideo("v2", "spam", "youtube");
      addVideo("v3", "Spam", "bilibili");

      expect(() =>
        service.blockChannel("u1", { platform: "youtube", name: "Spam", channelId: UC }),
      ).toThrow(service.ChannelHasLocalVideosError);
      try {
        service.blockChannel("u1", { platform: "youtube", name: "Spam" });
      } catch (error) {
        expect((error as InstanceType<typeof service.ChannelHasLocalVideosError>).videoCount).toBe(2);
      }
      expect(service.listBlockedChannels("u1")).toEqual([]);

      // A Bilibili channel of the same name is a different channel.
      expect(() => service.blockChannel("u1", { platform: "bilibili", name: "Other" })).not.toThrow();
    });

    it("only counts videos a visitor can see", () => {
      addVideo("v1", "Hidden", "youtube", null, 0);
      expect(() =>
        service.blockChannel("visitor", { platform: "youtube", name: "Hidden" }, "visitor"),
      ).not.toThrow();
      expect(() =>
        service.blockChannel("owner", { platform: "youtube", name: "Hidden" }),
      ).toThrow(service.ChannelHasLocalVideosError);
    });
  });

  describe("fetchFilteredPage", () => {
    // Upstream of 30 entries numbered 1..30; every entry divisible by 3 is
    // "blocked".
    const upstream = Array.from({ length: 30 }, (_, index) => index + 1);
    const makeFetch = () => {
      const calls: Array<[number, number]> = [];
      const fetch = async (offset: number, limit: number) => {
        calls.push([offset, limit]);
        return upstream.slice(offset - 1, offset - 1 + limit);
      };
      return { fetch, calls };
    };
    const isBlocked = (value: number) => value % 3 === 0;

    it("is a single pass-through call when nothing is blocked", async () => {
      const { fetch, calls } = makeFetch();
      const page = await service.fetchFilteredPage(fetch, () => false, 1, 8);
      expect(page).toEqual({ results: [1, 2, 3, 4, 5, 6, 7, 8], nextOffset: 9 });
      expect(calls).toEqual([[1, 8]]);
    });

    it("back-fills dropped entries so the page is full and pages chain without gaps or repeats", async () => {
      const { fetch } = makeFetch();
      const first = await service.fetchFilteredPage(fetch, isBlocked, 1, 8);
      expect(first.results).toEqual([1, 2, 4, 5, 7, 8, 10, 11]);
      expect(first.nextOffset).toBe(12);

      const second = await service.fetchFilteredPage(fetch, isBlocked, first.nextOffset, 8);
      expect(second.results).toEqual([13, 14, 16, 17, 19, 20, 22, 23]);
      expect(second.nextOffset).toBe(24);
    });

    it("stops at the end of the upstream results", async () => {
      const { fetch } = makeFetch();
      const page = await service.fetchFilteredPage(fetch, isBlocked, 25, 8);
      expect(page).toEqual({ results: [25, 26, 28, 29], nextOffset: 31 });
    });

    it("bounds the number of upstream fetches", async () => {
      const { fetch, calls } = makeFetch();
      const page = await service.fetchFilteredPage(fetch, () => true, 1, 2);
      expect(page.results).toEqual([]);
      expect(calls).toHaveLength(service.MAX_BACKFILL_ROUNDS);
      expect(page.nextOffset).toBe(1 + 2 * service.MAX_BACKFILL_ROUNDS);
    });
  });
});
