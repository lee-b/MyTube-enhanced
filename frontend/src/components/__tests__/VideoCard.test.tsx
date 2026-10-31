import { createTheme, ThemeProvider } from '@mui/material/styles';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Video } from '../../types';
import VideoCard from '../VideoCard';

// Mock contexts and hooks
const mockNavigate = vi.fn();

vi.mock('react-router', () => ({
    useNavigate: () => mockNavigate,
}));

vi.mock('../../contexts/LanguageContext', () => ({
    useLanguage: () => ({
        t: (key: string) => key,
    }),
}));

const mockAddToCollection = vi.fn();
const mockCreateCollection = vi.fn();
const mockRemoveFromCollection = vi.fn();

vi.mock('../../contexts/CollectionContext', () => ({
    useCollection: () => ({
        collections: [],
        addToCollection: mockAddToCollection,
        createCollection: mockCreateCollection,
        removeFromCollection: mockRemoveFromCollection,
    }),
}));

const mockHandleShare = vi.fn();
vi.mock('../../hooks/useShareVideo', () => ({
    useShareVideo: () => ({
        handleShare: mockHandleShare,
    }),
}));

const mockShowSnackbar = vi.fn();
vi.mock('../../contexts/SnackbarContext', () => ({
    useSnackbar: () => ({
        showSnackbar: mockShowSnackbar,
    }),
}));

const mockUpdateVideo = vi.fn();
vi.mock('../../contexts/VideoContext', () => ({
    useVideoActions: () => ({
        updateVideo: mockUpdateVideo,
        incrementView: vi.fn(),
    }),
    useVideoTags: () => ({
        availableTags: ['tag1', 'tag2', 'tag3'],
        selectedTags: [],
        handleTagToggle: vi.fn(),
    }),
}));

const mockPrefetchVideo = vi.fn();
vi.mock('../../hooks/useSettings', () => ({
    useSettings: () => ({ data: undefined }),
}));

vi.mock('../../hooks/useVideoPrefetch', () => ({
    useVideoPrefetch: () => ({
        prefetchVideo: mockPrefetchVideo,
        cardRef: { current: null },
    }),
}));

const mockHoverMouseEnter = vi.fn();
const mockHoverMouseLeave = vi.fn();
vi.mock('../../hooks/useVideoHoverPreview', () => ({
    useVideoHoverPreview: () => ({
        isHovered: false,
        isVideoPlaying: false,
        setIsVideoPlaying: vi.fn(),
        videoRef: { current: null },
        handleMouseEnter: mockHoverMouseEnter,
        handleMouseLeave: mockHoverMouseLeave,
    }),
}));

// Mock TagsModal to avoid complex context dependencies
vi.mock('../TagsModal', () => ({
    default: ({ open }: { open: boolean }) => open ? <div data-testid="tags-modal">Tags Modal</div> : null
}));

// Mock the child component to avoid sizing/visibility issues in JSDOM
// and to easily verify props passed to it
vi.mock('../VideoPlayer/VideoInfo/VideoKebabMenuButtons', () => ({
    default: ({ onDelete }: { onDelete?: () => void }) => (
        <div data-testid="kebab-menu">
            {onDelete && <button onClick={onDelete}>Delete Mock</button>}
        </div>
    )
}));

describe('VideoCard', () => {
    const mockVideo: Video = {
        id: '123',
        title: 'Test Video',
        author: 'Test Author',
        videoPath: '/videos/test.mp4',
        thumbnailPath: '/thumbnails/test.jpg',
        thumbnailUrl: 'http://example.com/thumb.jpg',
        date: '20230101',
        duration: '10:00',
        viewCount: 100,
        width: 1920,
        height: 1080,
        ext: 'mp4',
        format_id: '137',
        format_note: '1080p',
        filesize: 1000,
        fps: 30,
        url: 'http://example.com/video.mp4',
        source: 'youtube',
        sourceUrl: 'http://example.com/video',
        addedAt: '2023-01-01'
    };

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders video with title and author', () => {
        const theme = createTheme();
        render(
            <ThemeProvider theme={theme}>
                <VideoCard video={mockVideo} />
            </ThemeProvider>
        );

        expect(screen.getByText('Test Video')).toBeInTheDocument();
        expect(screen.getByText('Test Author')).toBeInTheDocument();
        expect(screen.getByText('2023-01-01')).toBeInTheDocument();
    });

    it('passes delete handler to menu when showDeleteButton is true', () => {
        const onDelete = vi.fn();
        const theme = createTheme();
        render(
            <ThemeProvider theme={theme}>
                <VideoCard video={mockVideo} showDeleteButton={true} onDeleteVideo={onDelete} />
            </ThemeProvider>
        );

        // Check if our mock Kebab Menu rendered and received the delete prop
        const mockDeleteBtn = screen.getByText('Delete Mock');
        expect(mockDeleteBtn).toBeInTheDocument();

        // Click it to trigger the callback passed to KebabMenu -> which triggers setShowDeleteModal(true)
        fireEvent.click(mockDeleteBtn);

        // Expect confirmation modal to appear
        expect(screen.getByText('deleteVideo')).toBeInTheDocument();
    });

    it('navigates to video player on click', () => {
        const theme = createTheme();
        render(
            <ThemeProvider theme={theme}>
                <VideoCard video={mockVideo} />
            </ThemeProvider>
        );

        fireEvent.click(screen.getByText('Test Video'));
        expect(mockNavigate).toHaveBeenCalledWith('/video/123');
    });

    it('renders the whole card as a real anchor to the video page', () => {
        const theme = createTheme();
        render(
            <ThemeProvider theme={theme}>
                <VideoCard video={mockVideo} />
            </ThemeProvider>
        );

        // The activation area is an anchor, so the browser's native link
        // context menu (right-click / middle-click "open in new tab") works
        // anywhere on the card.
        const activation = screen.getByRole('link', { name: /Test Video thumbnail/ }).closest('a');
        expect(activation).not.toBeNull();
        expect(activation).toHaveAttribute('href', '/video/123');
    });

    it('anchors collection-first cards to their collection page', () => {
        const theme = createTheme();
        render(
            <ThemeProvider theme={theme}>
                <VideoCard video={mockVideo} collections={[{ id: 'col-1', name: 'Col', videos: ['123'] } as any]} />
            </ThemeProvider>
        );

        const activation = screen.getByRole('link', { name: /Test Video thumbnail/ }).closest('a');
        expect(activation).toHaveAttribute('href', '/collection/col-1');
    });

    it('renders the same View/Delete action row as the external result cards', () => {
        const theme = createTheme();
        render(
            <ThemeProvider theme={theme}>
                <VideoCard
                    video={mockVideo}
                    showDeleteButton={true}
                    onDeleteVideo={vi.fn(async () => ({ success: true }))}
                />
            </ThemeProvider>
        );

        // The unified actions row: View routes to the player, Delete offers
        // removal — the same row the search/channel result cards render.
        const view = screen.getByRole('link', { name: 'view' });
        expect(view).toHaveAttribute('href', '/video/123');
        // Exact name: the mocked kebab menu also renders a "Delete Mock" button.
        expect(screen.getByRole('button', { name: 'delete' })).toBeInTheDocument();
    });

    it('opens the delete confirmation from the action row', async () => {
        const theme = createTheme();
        render(
            <ThemeProvider theme={theme}>
                <VideoCard
                    video={mockVideo}
                    showDeleteButton={true}
                    onDeleteVideo={vi.fn(async () => ({ success: true }))}
                />
            </ThemeProvider>
        );

        fireEvent.click(screen.getByRole('button', { name: 'delete' }));
        // The same confirmation modal the kebab menu opens.
        expect(await screen.findByText(/confirmDelete/)).toBeInTheDocument();
    });

    it('navigates to author page on author click', () => {
        const theme = createTheme();
        render(
            <ThemeProvider theme={theme}>
                <VideoCard video={mockVideo} />
            </ThemeProvider>
        );

        fireEvent.click(screen.getByText('Test Author'));
        expect(mockNavigate).toHaveBeenCalledWith('/author/Test%20Author');
    });

    it('renders tags on thumbnail when showTagsOnThumbnail is true', () => {
        const videoWithTags = { ...mockVideo, tags: ['tag1', 'tag2'] };
        const theme = createTheme();
        render(
            <ThemeProvider theme={theme}>
                <VideoCard video={videoWithTags} showTagsOnThumbnail={true} />
            </ThemeProvider>
        );

        expect(screen.getByText('tag1')).toBeInTheDocument();
        expect(screen.getByText('tag2')).toBeInTheDocument();
    });

    it('does not render tags on thumbnail when showTagsOnThumbnail is false', () => {
        const videoWithTags = { ...mockVideo, tags: ['tag1', 'tag2'] };
        const theme = createTheme();
        render(
            <ThemeProvider theme={theme}>
                <VideoCard video={videoWithTags} showTagsOnThumbnail={false} />
            </ThemeProvider>
        );

        expect(screen.queryByText('tag1')).not.toBeInTheDocument();
        expect(screen.queryByText('tag2')).not.toBeInTheDocument();
    });

    it('triggers hover preview and prefetch on mouse enter', () => {
        const theme = createTheme();
        render(
            <ThemeProvider theme={theme}>
                <VideoCard video={mockVideo} />
            </ThemeProvider>
        );

        const card = screen.getByText('Test Video').closest('.MuiCard-root') as HTMLElement;
        fireEvent.mouseEnter(card);

        expect(mockHoverMouseEnter).toHaveBeenCalled();
        expect(mockPrefetchVideo).toHaveBeenCalled();
    });

    it('toggles selection exactly once without navigating or opening video actions', () => {
        const toggle = vi.fn();
        render(<ThemeProvider theme={createTheme()}>
            <VideoCard video={mockVideo} selectionMode onSelectionToggle={toggle} />
        </ThemeProvider>);
        fireEvent.click(screen.getByRole('checkbox', { name: 'bulkSelectVideo' }));
        expect(toggle).toHaveBeenCalledExactlyOnceWith('123');
        fireEvent.click(screen.getByText('Test Video'));
        expect(toggle).toHaveBeenCalledTimes(2);
        fireEvent.click(screen.getByText('Test Author'));
        expect(toggle).toHaveBeenCalledTimes(3);
        expect(mockNavigate).not.toHaveBeenCalled();
        expect(screen.queryByText('Delete Mock')).not.toBeInTheDocument();
        const card = screen.getByText('Test Video').closest('.MuiCard-root') as HTMLElement;
        fireEvent.mouseEnter(card);
        expect(mockPrefetchVideo).not.toHaveBeenCalled();
        expect(mockHoverMouseEnter).not.toHaveBeenCalled();
        expect(screen.getByRole('checkbox').closest('button')).toBeNull();
    });

    it('updates memoized selection state and disables toggling while pending', () => {
        const toggle = vi.fn();
        const theme = createTheme();
        const { rerender } = render(<ThemeProvider theme={theme}>
            <VideoCard video={mockVideo} selectionMode selected={false} onSelectionToggle={toggle} />
        </ThemeProvider>);
        expect(screen.getByRole('checkbox')).not.toBeChecked();
        rerender(<ThemeProvider theme={theme}>
            <VideoCard video={mockVideo} selectionMode selected selectionDisabled onSelectionToggle={toggle} />
        </ThemeProvider>);
        expect(screen.getByRole('checkbox')).toBeChecked();
        expect(screen.getByRole('checkbox')).toBeDisabled();
        fireEvent.click(screen.getByText('Test Video'));
        expect(toggle).not.toHaveBeenCalled();
    });

    it('supports keyboard selection through the checkbox', async () => {
        const user = userEvent.setup();
        const toggle = vi.fn();
        render(<ThemeProvider theme={createTheme()}>
            <VideoCard video={mockVideo} selectionMode onSelectionToggle={toggle} />
        </ThemeProvider>);
        await user.tab();
        expect(screen.getByRole('checkbox')).toHaveFocus();
        await user.keyboard('[Space]');
        expect(toggle).toHaveBeenCalledExactlyOnceWith('123');
        expect(mockNavigate).not.toHaveBeenCalled();
    });
});
