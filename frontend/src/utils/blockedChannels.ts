/**
 * Channel block list identity rules, mirroring the backend's
 * BlockedChannelMatcher (backend/src/services/blockedChannelService.ts):
 * platform channel ids decide when both sides carry one; otherwise the
 * normalized display name (or channel URL) does.
 */

export type BlockPlatform = 'youtube' | 'bilibili';

export interface BlockedChannel {
    platform: BlockPlatform;
    channelKey: string;
    channelId?: string;
    channelUrl?: string;
    name: string;
    createdAt: number;
}

export interface ChannelIdentity {
    platform: string | undefined;
    channelId?: string;
    channelUrl?: string;
    name?: string;
}

export const normalizeChannelName = (name: string | undefined | null): string =>
    (name ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

const YOUTUBE_CHANNEL_ID_RE = /\/channel\/(UC[\w-]{22})(?:[/?#]|$)/;
const BILIBILI_SPACE_RE = /space\.bilibili\.com\/(\d+)(?:[/?#]|$)/;

export const channelIdFromUrl = (
    platform: string | undefined,
    url: string | undefined | null
): string | undefined => {
    if (!url) return undefined;
    const lowered = platform?.toLowerCase();
    if (lowered === 'youtube') return YOUTUBE_CHANNEL_ID_RE.exec(url)?.[1];
    if (lowered === 'bilibili') return BILIBILI_SPACE_RE.exec(url)?.[1];
    return undefined;
};

export const normalizeChannelUrl = (url: string | undefined | null): string | undefined => {
    if (!url) return undefined;
    try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase().replace(/^(www\.|m\.)/, '');
        const path = parsed.pathname
            .replace(/\/+$/, '')
            .replace(/\/(videos|shorts|streams|featured|playlists|live|about)$/i, '');
        return `${host}${decodeURIComponent(path).toLowerCase()}`;
    } catch {
        return undefined;
    }
};

/** The block platform a channel URL belongs to, when it is one we block. */
export const blockPlatformFromUrl = (url: string | undefined | null): BlockPlatform | undefined => {
    if (!url) return undefined;
    try {
        const host = new URL(url).hostname.toLowerCase();
        if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') return 'youtube';
        if (host === 'bilibili.com' || host.endsWith('.bilibili.com')) return 'bilibili';
    } catch {
        return undefined;
    }
    return undefined;
};

/** The block-list entry this channel matches, if any. */
export const findBlockedChannel = (
    blocks: readonly BlockedChannel[],
    identity: ChannelIdentity
): BlockedChannel | undefined => {
    const platform = identity.platform?.toLowerCase();
    if (!platform) return undefined;
    const channelId = identity.channelId || channelIdFromUrl(platform, identity.channelUrl);
    const url = normalizeChannelUrl(identity.channelUrl);
    const name = normalizeChannelName(identity.name);

    return blocks.find((block) => {
        if (block.platform !== platform) return false;
        if (channelId && block.channelId === channelId) return true;
        if (url && normalizeChannelUrl(block.channelUrl) === url) return true;
        if (!name || normalizeChannelName(block.name) !== name) return false;
        // Both sides carry ids and they differ: two channels sharing a name.
        return !(channelId && block.channelId);
    });
};
