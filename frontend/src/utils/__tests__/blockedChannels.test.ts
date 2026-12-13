import { describe, expect, it } from 'vitest';
import {
    blockPlatformFromUrl,
    channelIdFromUrl,
    findBlockedChannel,
    type BlockedChannel,
} from '../blockedChannels';

const UC = 'UCabcdefghijklmnopqrstuv';
const block = (overrides: Partial<BlockedChannel>): BlockedChannel => ({
    platform: 'youtube',
    channelKey: 'k',
    name: 'Spam Channel',
    createdAt: 0,
    ...overrides,
});

describe('blockedChannels', () => {
    it('reads channel ids and platforms from channel URLs', () => {
        expect(channelIdFromUrl('youtube', `https://www.youtube.com/channel/${UC}`)).toBe(UC);
        expect(channelIdFromUrl('bilibili', 'https://space.bilibili.com/42/video')).toBe('42');
        expect(channelIdFromUrl('youtube', 'https://www.youtube.com/@handle')).toBeUndefined();
        expect(blockPlatformFromUrl('https://m.youtube.com/@x')).toBe('youtube');
        expect(blockPlatformFromUrl('https://space.bilibili.com/42')).toBe('bilibili');
        expect(blockPlatformFromUrl('https://www.twitch.tv/x')).toBeUndefined();
        expect(blockPlatformFromUrl('not a url')).toBeUndefined();
    });

    it('lets ids decide when both sides carry one', () => {
        const blocks = [block({ channelId: UC })];
        expect(findBlockedChannel(blocks, { platform: 'youtube', channelId: UC, name: 'Renamed' })).toBe(blocks[0]);
        expect(
            findBlockedChannel(blocks, { platform: 'youtube', channelId: 'UCzzzzzzzzzzzzzzzzzzzzzz', name: 'Spam Channel' })
        ).toBeUndefined();
    });

    it('falls back to names and URLs, per platform', () => {
        const blocks = [block({ channelId: UC, channelUrl: 'https://www.youtube.com/@spam' })];
        expect(findBlockedChannel(blocks, { platform: 'youtube', name: ' spam   CHANNEL' })).toBe(blocks[0]);
        expect(findBlockedChannel(blocks, { platform: 'youtube', channelUrl: 'https://youtube.com/@spam/videos' })).toBe(blocks[0]);
        expect(findBlockedChannel(blocks, { platform: 'bilibili', name: 'Spam Channel' })).toBeUndefined();
        expect(findBlockedChannel([block({})], { platform: 'youtube', channelId: UC, name: 'spam channel' })).toBeDefined();
    });
});
