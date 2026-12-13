import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findBlockedChannel, type BlockedChannel } from '../../utils/blockedChannels';
import SearchPage from '../SearchPage';

const mocks = vi.hoisted(() => ({
    blocks: [] as BlockedChannel[],
    block: vi.fn(async () => true),
}));

vi.mock('../../contexts/LanguageContext', () => ({
    useLanguage: () => ({ t: (key: string) => key }),
}));
vi.mock('../../contexts/AuthContext', () => ({
    useAuth: () => ({ userRole: 'admin', isAuthenticated: true }),
}));
vi.mock('../../hooks/useSettings', () => ({
    useSettings: () => ({ data: undefined }),
}));
vi.mock('../../contexts/CollectionContext', () => ({
    useCollection: () => ({ collections: [] }),
}));
vi.mock('../../contexts/DownloadContext', () => ({
    useDownload: () => ({ handleVideoSubmit: vi.fn() }),
}));
vi.mock('../../hooks/useBlockedChannels', () => ({
    useBlockedChannels: () => ({
        findBlocked: (identity: Parameters<typeof findBlockedChannel>[1]) =>
            findBlockedChannel(mocks.blocks, identity),
        block: mocks.block,
    }),
}));
// The card internals (thumbnails, hover preview, prefetch) are not under
// test; keep them inert.
vi.mock('../../hooks/useVideoCardMetadata', () => ({
    useVideoCardMetadata: () => ({ thumbnailSrc: '', thumbnailCandidates: [], isNew: false }),
}));
vi.mock('../../hooks/useVideoHoverPreview', () => ({
    useVideoHoverPreview: () => ({
        isHovered: false,
        isVideoPlaying: false,
        setIsVideoPlaying: vi.fn(),
        videoRef: { current: null },
        handleMouseEnter: vi.fn(),
        handleMouseLeave: vi.fn(),
    }),
}));
vi.mock('../../hooks/useVideoPrefetch', () => ({
    useVideoPrefetch: () => ({ prefetchVideo: vi.fn() }),
}));

const result = (id: string, author: string, channelId: string) => ({
    id,
    title: `Title ${id}`,
    author,
    channelId,
    sourceUrl: `https://www.youtube.com/watch?v=${id}`,
    source: 'youtube' as const,
});

vi.mock('../../contexts/VideoContext', () => ({
    useVideo: () => ({
        videos: [],
        deleteVideo: vi.fn(),
        localSearchResults: [],
        searchResults: [
            result('a', 'Good Channel', 'UCgoodgoodgoodgoodgoodgo'),
            result('b', 'Spam Channel', 'UCspamspamspamspamspamsp'),
        ],
        youtubeLoading: false,
        handleSearch: vi.fn(),
        searchTerm: 'query',
        lastSearchEventId: null,
        showYoutubeSearch: true,
        loadMoreSearchResults: vi.fn(),
        loadingMore: false,
        bilibiliSearchResults: [],
        bilibiliLoading: false,
        showBilibiliSearch: false,
        loadMoreBilibiliSearchResults: vi.fn(),
        loadingMoreBilibili: false,
    }),
}));

const renderPage = () =>
    render(
        <MemoryRouter initialEntries={['/search?q=query']}>
            <SearchPage />
        </MemoryRouter>
    );

describe('SearchPage channel blocking', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.blocks = [];
    });

    it('hides results from channels on the block list', () => {
        mocks.blocks = [
            { platform: 'youtube', channelKey: 'x', channelId: 'UCspamspamspamspamspamsp', name: 'Spam Channel', createdAt: 0 },
        ];
        renderPage();
        expect(screen.getByText('Title a')).toBeInTheDocument();
        expect(screen.queryByText('Title b')).not.toBeInTheDocument();
    });

    it('blocks a result\'s channel after confirmation', async () => {
        renderPage();

        fireEvent.click(screen.getAllByRole('button', { name: 'blockChannel' })[1]);
        const dialog = await screen.findByRole('dialog');
        fireEvent.click(within(dialog).getByRole('button', { name: 'blockChannel' }));

        await waitFor(() =>
            expect(mocks.block).toHaveBeenCalledWith({
                platform: 'youtube',
                name: 'Spam Channel',
                channelId: 'UCspamspamspamspamspamsp',
                channelUrl: 'https://www.youtube.com/channel/UCspamspamspamspamspamsp',
            })
        );
    });
});
