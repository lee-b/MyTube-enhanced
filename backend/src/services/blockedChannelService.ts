import { and, asc, eq, isNull, or } from "drizzle-orm";
import { db } from "../db";
import { blockedChannels, videos } from "../db/schema";
import { logger } from "../utils/logger";

/**
 * Per-user channel block list.
 *
 * A blocked channel is filtered out of the user's external search results
 * (with back-fill, so a page never comes up short because of the filter)
 * and its channel listing is withheld. Blocking is refused while the
 * library still holds videos from the channel, and blocking as the owner
 * also removes any subscription to it.
 *
 * Channel identity: platform channel ids (YouTube "UC...", Bilibili mid)
 * are authoritative when both sides know them; otherwise the comparison
 * falls back to the normalized display name. The stored `channelKey` is the
 * id when known, else "name:<normalized name>".
 */

export type BlockPlatform = "youtube" | "bilibili";

export const BLOCK_PLATFORMS: readonly BlockPlatform[] = ["youtube", "bilibili"];

export interface BlockedChannel {
  platform: BlockPlatform;
  channelKey: string;
  channelId?: string;
  channelUrl?: string;
  name: string;
  createdAt: number;
}

export interface BlockChannelInput {
  platform: BlockPlatform;
  name: string;
  channelId?: string;
  channelUrl?: string;
}

/** Something that can be matched against the block list: a search result,
 * a channel listing's identity, a subscription. */
export interface ChannelIdentity {
  platform: string | undefined;
  channelId?: string;
  channelUrl?: string;
  name?: string;
}

export class ChannelHasLocalVideosError extends Error {
  constructor(
    public readonly channelName: string,
    public readonly videoCount: number,
  ) {
    super(
      `"${channelName}" has ${videoCount} downloaded video${videoCount === 1 ? "" : "s"} in the library. ` +
        "Delete them before blocking the channel.",
    );
    this.name = "ChannelHasLocalVideosError";
  }
}

export const isBlockPlatform = (value: unknown): value is BlockPlatform =>
  typeof value === "string" &&
  (BLOCK_PLATFORMS as readonly string[]).includes(value);

/** Lowercased, NFKC-folded, whitespace-collapsed display name. */
export const normalizeChannelName = (name: string | undefined | null): string =>
  (name ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

const YOUTUBE_CHANNEL_ID_RE = /\/channel\/(UC[\w-]{22})(?:[/?#]|$)/;
const BILIBILI_SPACE_RE = /space\.bilibili\.com\/(\d+)(?:[/?#]|$)/;

/** The platform channel id a channel URL carries, when it carries one
 * (YouTube /channel/UC... URLs and Bilibili space URLs; @handles do not). */
export const channelIdFromUrl = (
  platform: string | undefined,
  url: string | undefined | null,
): string | undefined => {
  if (!url) return undefined;
  const lowered = platform?.toLowerCase();
  if (lowered === "youtube") return YOUTUBE_CHANNEL_ID_RE.exec(url)?.[1];
  if (lowered === "bilibili") return BILIBILI_SPACE_RE.exec(url)?.[1];
  return undefined;
};

/** Channel URL without query/fragment, trailing slashes, listing tabs, and
 * with a canonical host, so equivalent URLs compare equal. */
export const normalizeChannelUrl = (
  url: string | undefined | null,
): string | undefined => {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^(www\.|m\.)/, "");
    const path = parsed.pathname
      .replace(/\/+$/, "")
      .replace(/\/(videos|shorts|streams|featured|playlists|live|about)$/i, "");
    return `${host}${decodeURIComponent(path).toLowerCase()}`;
  } catch {
    return undefined;
  }
};

const resolveChannelId = (identity: ChannelIdentity): string | undefined =>
  identity.channelId || channelIdFromUrl(identity.platform, identity.channelUrl);

export const channelKeyFor = (
  channelId: string | undefined,
  name: string,
): string => (channelId ? channelId : `name:${normalizeChannelName(name)}`);

const toBlockedChannel = (
  row: typeof blockedChannels.$inferSelect,
): BlockedChannel => ({
  platform: row.platform as BlockPlatform,
  channelKey: row.channelKey,
  channelId: row.channelId ?? undefined,
  channelUrl: row.channelUrl ?? undefined,
  name: row.name,
  createdAt: row.createdAt,
});

export const listBlockedChannels = (userId: string): BlockedChannel[] =>
  db
    .select()
    .from(blockedChannels)
    .where(eq(blockedChannels.userId, userId))
    .orderBy(asc(blockedChannels.name))
    .all()
    .map(toBlockedChannel);

/**
 * Answers "is this channel blocked?" for one user's list. Built once per
 * request so filtering a page of results is a set lookup per entry.
 */
export class BlockedChannelMatcher {
  private readonly ids = new Map<string, Set<string>>();
  /** Names of every block, consulted when the candidate has no id. */
  private readonly allNames = new Map<string, Set<string>>();
  /** Names of blocks recorded without an id, consulted always. */
  private readonly idlessNames = new Map<string, Set<string>>();
  private readonly urls = new Map<string, Set<string>>();

  constructor(blocks: readonly BlockedChannel[]) {
    const add = (map: Map<string, Set<string>>, platform: string, value?: string) => {
      if (!value) return;
      let set = map.get(platform);
      if (!set) {
        set = new Set();
        map.set(platform, set);
      }
      set.add(value);
    };
    for (const block of blocks) {
      const name = normalizeChannelName(block.name);
      add(this.allNames, block.platform, name);
      add(this.urls, block.platform, normalizeChannelUrl(block.channelUrl));
      if (block.channelId) {
        add(this.ids, block.platform, block.channelId);
      } else {
        add(this.idlessNames, block.platform, name);
      }
    }
  }

  get isEmpty(): boolean {
    return this.allNames.size === 0;
  }

  matches(identity: ChannelIdentity): boolean {
    const platform = identity.platform?.toLowerCase();
    if (!platform || !this.allNames.has(platform)) return false;

    const channelId = resolveChannelId(identity);
    if (channelId && this.ids.get(platform)?.has(channelId)) return true;

    const url = normalizeChannelUrl(identity.channelUrl);
    if (url && this.urls.get(platform)?.has(url)) return true;

    const name = normalizeChannelName(identity.name);
    if (!name) return false;
    // A block without an id can only be matched by name. A candidate
    // without an id can only be matched by name too. When both sides carry
    // ids, the ids alone decide, so two channels sharing a display name are
    // not conflated.
    if (this.idlessNames.get(platform)?.has(name)) return true;
    return !channelId && !!this.allNames.get(platform)?.has(name);
  }
}

export const getBlockedChannelMatcher = (
  userId: string | null | undefined,
): BlockedChannelMatcher =>
  new BlockedChannelMatcher(userId ? listBlockedChannels(userId) : []);

/**
 * Library videos that belong to the channel, by the same identity rules the
 * matcher applies. Visitors only count videos visible to them.
 */
export const countLocalVideosForChannel = (
  identity: ChannelIdentity,
  role?: "admin" | "visitor",
): number => {
  const platform = identity.platform?.toLowerCase();
  if (!platform) return 0;
  const conditions = [eq(videos.source, platform)];
  if (role === "visitor") {
    conditions.push(or(eq(videos.visibility, 1), isNull(videos.visibility))!);
  }
  const rows = db
    .select({ author: videos.author, channelUrl: videos.channelUrl })
    .from(videos)
    .where(and(...conditions))
    .all();

  const matcher = new BlockedChannelMatcher([
    {
      platform: platform as BlockPlatform,
      channelKey: "",
      channelId: resolveChannelId(identity),
      channelUrl: identity.channelUrl,
      name: identity.name ?? "",
      createdAt: 0,
    },
  ]);
  return rows.filter((row) =>
    matcher.matches({
      platform,
      channelUrl: row.channelUrl ?? undefined,
      name: row.author ?? undefined,
    }),
  ).length;
};

/**
 * Add a channel to the user's block list. Refused with
 * ChannelHasLocalVideosError while the library holds videos from it.
 * Blocking an already-blocked channel refreshes its stored details.
 */
export const blockChannel = (
  userId: string,
  input: BlockChannelInput,
  role?: "admin" | "visitor",
): BlockedChannel => {
  const name = input.name.trim();
  const channelId = resolveChannelId(input);
  const identity: ChannelIdentity = { ...input, name, channelId };

  const localCount = countLocalVideosForChannel(identity, role);
  if (localCount > 0) {
    throw new ChannelHasLocalVideosError(name, localCount);
  }

  const row = {
    userId,
    platform: input.platform,
    channelKey: channelKeyFor(channelId, name),
    channelId: channelId ?? null,
    channelUrl: input.channelUrl ?? null,
    name,
    createdAt: Date.now(),
  };
  db.insert(blockedChannels)
    .values(row)
    .onConflictDoUpdate({
      target: [
        blockedChannels.userId,
        blockedChannels.platform,
        blockedChannels.channelKey,
      ],
      set: { channelUrl: row.channelUrl, name: row.name },
    })
    .run();

  logger.info(`Blocked ${input.platform} channel "${name}" (${row.channelKey})`);
  return toBlockedChannel(row);
};

/** Remove a channel from the user's block list. Returns whether it was there. */
export const unblockChannel = (
  userId: string,
  platform: BlockPlatform,
  channelKey: string,
): boolean => {
  const result = db
    .delete(blockedChannels)
    .where(
      and(
        eq(blockedChannels.userId, userId),
        eq(blockedChannels.platform, platform),
        eq(blockedChannels.channelKey, channelKey),
      ),
    )
    .run();
  return result.changes > 0;
};

export interface BackfilledPage<T> {
  results: T[];
  /** 1-based upstream offset of the first entry not yet consumed: the
   * offset to request the following page with. */
  nextOffset: number;
}

/** Upper bound on extra upstream fetches per page, so a list that blocks
 * most of a query's results cannot turn one request into unbounded work. */
export const MAX_BACKFILL_ROUNDS = 5;

/**
 * Fetch one page of `limit` results starting at upstream position `offset`
 * (1-based), dropping blocked entries and fetching further upstream entries
 * to fill the gaps. Returns the filled page and the upstream offset the
 * next page starts at, which differs from `offset + results.length` once
 * anything has been dropped.
 *
 * With nothing blocked this is exactly one upstream call with the caller's
 * own offset and limit.
 */
export const fetchFilteredPage = async <T>(
  fetchUpstream: (offset: number, limit: number) => Promise<T[]>,
  isBlocked: (entry: T) => boolean,
  offset: number,
  limit: number,
): Promise<BackfilledPage<T>> => {
  const results: T[] = [];
  let position = offset;

  for (let round = 0; round < MAX_BACKFILL_ROUNDS; round += 1) {
    const wanted = limit - results.length;
    const entries = await fetchUpstream(position, wanted);
    for (const entry of entries) {
      position += 1;
      if (!isBlocked(entry)) {
        results.push(entry);
        if (results.length >= limit) {
          return { results, nextOffset: position };
        }
      }
    }
    // A short upstream page means the upstream results are exhausted.
    if (entries.length < wanted) break;
  }

  return { results, nextOffset: position };
};
