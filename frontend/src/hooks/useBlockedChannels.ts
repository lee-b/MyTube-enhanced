import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { useCallback, useMemo } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { useSnackbar } from '../contexts/SnackbarContext';
import { api } from '../utils/apiClient';
import {
    type BlockPlatform,
    type BlockedChannel,
    type ChannelIdentity,
    findBlockedChannel,
} from '../utils/blockedChannels';
import { SUBSCRIPTIONS_QUERY_KEY } from './useSubscriptions';

export const BLOCKED_CHANNELS_QUERY_KEY = ['blockedChannels'] as const;

export interface BlockChannelRequest {
    platform: BlockPlatform;
    name: string;
    channelId?: string;
    channelUrl?: string;
}

interface BlockResponse {
    blocked: BlockedChannel;
    unsubscribed: string[];
}

interface LocalVideosConflict {
    code: 'channel_has_local_videos';
    channelName: string;
    videoCount: number;
}

const isLocalVideosConflict = (data: unknown): data is LocalVideosConflict =>
    typeof data === 'object' && data !== null &&
    (data as { code?: unknown }).code === 'channel_has_local_videos';

/**
 * The caller's channel block list plus block/unblock actions. Blocking
 * reports its outcome through the snackbar: success (with any subscriptions
 * it removed), or the refusal while the library still holds the channel's
 * videos.
 */
export function useBlockedChannels() {
    const { t } = useLanguage();
    const { showSnackbar } = useSnackbar();
    const queryClient = useQueryClient();

    const query = useQuery<BlockedChannel[]>({
        queryKey: BLOCKED_CHANNELS_QUERY_KEY,
        queryFn: async () => {
            const { data } = await api.get('/blocked-channels');
            // Anything but a list (an older backend's fallback page, say)
            // means nothing is blocked, rather than breaking every search.
            return Array.isArray(data) ? (data as BlockedChannel[]) : [];
        },
        staleTime: 30_000,
    });
    const blockedChannels = useMemo(() => query.data ?? [], [query.data]);

    const blockMutation = useMutation({
        mutationFn: async (request: BlockChannelRequest) =>
            (await api.post('/blocked-channels', request)).data as BlockResponse,
        onSuccess: (data) => {
            showSnackbar(
                data.unsubscribed.length > 0
                    ? t('channelBlockedAndUnsubscribed', { author: data.blocked.name })
                    : t('channelBlocked', { author: data.blocked.name })
            );
            void queryClient.invalidateQueries({ queryKey: BLOCKED_CHANNELS_QUERY_KEY });
            if (data.unsubscribed.length > 0) {
                void queryClient.invalidateQueries({ queryKey: SUBSCRIPTIONS_QUERY_KEY });
            }
        },
        onError: (error: unknown) => {
            if (isAxiosError(error) && error.response?.status === 409 && isLocalVideosConflict(error.response.data)) {
                const { channelName, videoCount } = error.response.data;
                showSnackbar(
                    t('blockChannelHasLocalVideos', { author: channelName, count: videoCount }),
                    'error'
                );
                return;
            }
            console.error('Error blocking channel:', error);
            showSnackbar(t('error'), 'error');
        },
    });

    const unblockMutation = useMutation({
        mutationFn: async (channel: BlockedChannel) => {
            await api.delete(
                `/blocked-channels/${channel.platform}/${encodeURIComponent(channel.channelKey)}`
            );
            return channel;
        },
        onSuccess: (channel) => {
            showSnackbar(t('channelUnblocked', { author: channel.name }));
            void queryClient.invalidateQueries({ queryKey: BLOCKED_CHANNELS_QUERY_KEY });
        },
        onError: (error: unknown) => {
            console.error('Error unblocking channel:', error);
            showSnackbar(t('error'), 'error');
            void queryClient.invalidateQueries({ queryKey: BLOCKED_CHANNELS_QUERY_KEY });
        },
    });

    const findBlocked = useCallback(
        (identity: ChannelIdentity) => findBlockedChannel(blockedChannels, identity),
        [blockedChannels]
    );

    return {
        blockedChannels,
        isLoading: query.isLoading,
        findBlocked,
        /** Resolves true when the channel was blocked. */
        block: async (request: BlockChannelRequest): Promise<boolean> => {
            try {
                await blockMutation.mutateAsync(request);
                return true;
            } catch {
                return false;
            }
        },
        unblock: async (channel: BlockedChannel): Promise<boolean> => {
            try {
                await unblockMutation.mutateAsync(channel);
                return true;
            } catch {
                return false;
            }
        },
        isMutating: blockMutation.isPending || unblockMutation.isPending,
    };
}
