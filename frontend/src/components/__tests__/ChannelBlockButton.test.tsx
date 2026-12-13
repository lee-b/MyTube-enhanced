import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BlockedChannelsSection from '../BlockedChannelsSection';
import ChannelBlockButton from '../ChannelBlockButton';

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
    showSnackbar: vi.fn(),
}));

vi.mock('../../utils/apiClient', () => ({
    api: { get: mocks.get, post: mocks.post, delete: mocks.delete },
}));
vi.mock('../../contexts/LanguageContext', () => ({
    useLanguage: () => ({
        t: (key: string, replacements?: Record<string, string | number>) =>
            replacements ? `${key} ${JSON.stringify(replacements)}` : key,
    }),
}));
vi.mock('../../contexts/SnackbarContext', () => ({
    useSnackbar: () => ({ showSnackbar: mocks.showSnackbar }),
}));

const UC = 'UCabcdefghijklmnopqrstuv';
let blockList: unknown[] = [];

const renderWithClient = (ui: React.ReactElement) =>
    render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            {ui}
        </QueryClientProvider>
    );

describe('ChannelBlockButton', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        blockList = [];
        mocks.get.mockImplementation(async () => ({ data: blockList }));
    });

    it('blocks after confirmation and reports removed subscriptions', async () => {
        mocks.post.mockImplementation(async () => {
            blockList = [{ platform: 'youtube', channelKey: UC, channelId: UC, name: 'Spam', createdAt: 1 }];
            return { data: { blocked: blockList[0], unsubscribed: ['Spam'] } };
        });

        renderWithClient(<ChannelBlockButton platform="youtube" channelName="Spam" channelId={UC} />);

        fireEvent.click(await screen.findByRole('button', { name: 'blockChannel' }));
        const buttons = await screen.findAllByRole('button', { name: 'blockChannel' });
        fireEvent.click(buttons[buttons.length - 1]);

        await waitFor(() =>
            expect(mocks.post).toHaveBeenCalledWith('/blocked-channels', {
                platform: 'youtube',
                name: 'Spam',
                channelId: UC,
                channelUrl: undefined,
            })
        );
        await waitFor(() =>
            expect(mocks.showSnackbar).toHaveBeenCalledWith('channelBlockedAndUnsubscribed {"author":"Spam"}')
        );
        // The list refetches and the control turns into Unblock.
        expect(await screen.findByRole('button', { name: 'unblockChannel' })).toBeInTheDocument();
    });

    it('explains the refusal while the library holds the channel\'s videos', async () => {
        mocks.post.mockRejectedValue(
            new AxiosError('conflict', '409', undefined, undefined, {
                status: 409,
                statusText: 'Conflict',
                headers: {},
                config: { headers: new AxiosHeaders() },
                data: { code: 'channel_has_local_videos', channelName: 'Spam', videoCount: 2 },
            })
        );

        renderWithClient(<ChannelBlockButton platform="youtube" channelName="Spam" />);

        fireEvent.click(await screen.findByRole('button', { name: 'blockChannel' }));
        const buttons = await screen.findAllByRole('button', { name: 'blockChannel' });
        fireEvent.click(buttons[buttons.length - 1]);

        await waitFor(() =>
            expect(mocks.showSnackbar).toHaveBeenCalledWith(
                'blockChannelHasLocalVideos {"author":"Spam","count":2}',
                'error'
            )
        );
    });
});

describe('BlockedChannelsSection', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('lists blocked channels and unblocks by encoded key', async () => {
        blockList = [
            { platform: 'bilibili', channelKey: 'name:noise', name: 'Noise', createdAt: 1 },
            { platform: 'youtube', channelKey: UC, channelId: UC, name: 'Spam', createdAt: 1 },
        ];
        mocks.get.mockImplementation(async () => ({ data: blockList }));
        mocks.delete.mockResolvedValue({ data: { success: true } });

        renderWithClient(<BlockedChannelsSection />);

        expect(await screen.findByText('Noise')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Spam' })).toHaveAttribute(
            'href',
            `/from/youtube/channel/channel/${UC}`
        );

        fireEvent.click(screen.getAllByRole('button', { name: 'unblockChannel' })[0]);
        await waitFor(() =>
            expect(mocks.delete).toHaveBeenCalledWith('/blocked-channels/bilibili/name%3Anoise')
        );
    });

    it('shows the empty state', async () => {
        mocks.get.mockResolvedValue({ data: [] });
        renderWithClient(<BlockedChannelsSection />);
        expect(await screen.findByText('noBlockedChannels')).toBeInTheDocument();
    });
});
