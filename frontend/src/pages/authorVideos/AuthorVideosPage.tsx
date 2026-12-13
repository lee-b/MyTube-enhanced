import { useAuthorProfile } from '../../hooks/useAuthorProfile';
import AuthorAvatarEditor from '../../components/AuthorAvatarEditor';
import { useAuth } from '../../contexts/AuthContext';
import { Box, CircularProgress, Container, Typography } from '@mui/material';
import { useEffect, useMemo, useRef, useState } from 'react';
import ChannelBlockButton from '../../components/ChannelBlockButton';
import ChannelSubscribeButton from '../../components/ChannelSubscribeButton';
import { blockPlatformFromUrl } from '../../utils/blockedChannels';
import { channelUrlToChannelPath } from '../../utils/youtubeChannelPath';
import { type YouTubeChannelInfo } from '../../components/YouTubeChannelListing';
import { useNavigate, useParams } from 'react-router';

import ConfirmationModal from '../../components/ConfirmationModal';
import TagsModal from '../../components/TagsModal';
import { TagsSidebar } from '../../components/TagsSidebar';
import { useCollection } from '../../contexts/CollectionContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useSnackbar } from '../../contexts/SnackbarContext';
import { useVideo } from '../../contexts/VideoContext';
import { useCloudStorageUrl } from '../../hooks/useCloudStorageUrl';
import { useSettings } from '../../hooks/useSettings';
import { useVideoSort } from '../../hooks/useVideoSort';
import { useFavoriteAuthors } from '../../hooks/useFavoriteAuthors';
import { useSubscriptions } from '../../hooks/useSubscriptions';
import AuthorVideosContent from './AuthorVideosContent';
import AuthorChannelVideos from './AuthorChannelVideos';
import AuthorChannelProfile from './AuthorChannelProfile';
import AuthorVideosHeader from './AuthorVideosHeader';
import { useAuthorTagFilter } from './useAuthorTagFilter';
import { useAuthorVideoActions } from './useAuthorVideoActions';
import { getAuthorVideos, getVideoCountLabel } from './utils';
import { sortVideos } from '../../utils/videoSort';

// When the channel listing is shown, the local grid only surfaces the most
// recent downloads — the channel's full catalogue is listed right below, and
// every downloaded video appears there with its "in library" badge, so a
// complete local list would just duplicate it.
const LATEST_DOWNLOAD_LIMIT = 8;

interface SubscriptionRecord {
    id: string;
    author?: string;
    authorUrl?: string;
}
import { viewportHeight } from '../../utils/viewportUnits';
import { isRemoteVideo } from '../../utils/libraryItem';

const AUTHOR_SORT_STORAGE_SLOT = 'authorSortOption';

const AuthorVideosPage: React.FC = () => {
    const { t } = useLanguage();
    const { loginRequired, userRole } = useAuth();
    const [editingAvatar, setEditingAvatar] = useState(false);
    const { authorName } = useParams<{ authorName: string }>();
    const { videos, loading, deleteVideo, availableTags: globalAvailableTags, updateVideo } = useVideo();
    const { collections, createCollection, addToCollection } = useCollection();
    const { showSnackbar } = useSnackbar();
    const navigate = useNavigate();
    const { data: settings, isLoading: settingsLoading } = useSettings();
    const {
        isFavorite: isFavoriteAuthor,
        toggle: toggleFavoriteAuthor,
        refreshMetadata: refreshFavoriteAuthorMetadata,
        isToggling: isFavoriteToggling,
    } = useFavoriteAuthors();

    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    // Channel identity reported by the channel listing; drives the profile
    // details rendered above the local videos.
    const [channelInfo, setChannelInfo] = useState<YouTubeChannelInfo | undefined>();
    const { data: subscriptions = [] } = useSubscriptions<SubscriptionRecord[]>();
    // The channel listing is offered whenever the author's channel URL can be
    // resolved: prefer the URL recorded on the local videos, but keep the
    // listing (and its subscribe controls) available for subscribed authors
    // even after every one of their local videos has been deleted. Navigating
    // to a channel directly (/channel/youtube/:path) never needs local videos
    // at all.
    const channelUrl = useMemo(() => {
        const fromVideos = videos
            .filter((video) => video.author === authorName)
            .find((video) => video.channelUrl)?.channelUrl;
        if (fromVideos) return fromVideos;
        const matchedSubscription = subscriptions.find(
            (subscription) =>
                typeof subscription.authorUrl === 'string' &&
                subscription.authorUrl.length > 0 &&
                typeof authorName === 'string' &&
                subscription.author?.toLowerCase() === authorName.toLowerCase()
        );
        return matchedSubscription?.authorUrl ?? null;
    }, [videos, subscriptions, authorName]);
    const blockPlatform = blockPlatformFromUrl(channelUrl);

    // The local channel page (what the redirector shows for a channel with no
    // downloads). Remembered once resolved, because deleting the author's last
    // local video also removes the only record of the channel URL: the page
    // then switches there instead of stranding the user on a bare title with
    // no listing, Subscribe or Block.
    const channelPath = channelUrlToChannelPath(channelUrl);
    const lastChannelPage = useRef<string | null>(null);
    useEffect(() => {
        if (channelPath) {
            lastChannelPage.current = `/channel/youtube/${encodeURIComponent(channelPath)}`;
        }
    }, [channelPath]);
    const authorVideos = useMemo(
        () => getAuthorVideos(videos, authorName, channelUrl),
        [videos, authorName, channelUrl]
    );
    const nativeAuthorVideos = useMemo(
        () => authorVideos.filter((video) => !isRemoteVideo(video)),
        [authorVideos]
    );
    const authorDisplayName = authorVideos[0]?.author || authorName || '';
    const showTagsOnThumbnail = settings?.showTagsOnThumbnail ?? true;

    const {
        availableTags,
        selectedTags,
        commonTags,
        videosFilteredByTags,
        handleTagToggle
    } = useAuthorTagFilter(authorVideos);

    const {
        sortedVideos,
        sortOption,
        sortAnchorEl,
        handleSortClick,
        handleSortClose
    } = useVideoSort({
        videos: videosFilteredByTags,
        defaultSort: settings?.defaultSort,
        storageKey: AUTHOR_SORT_STORAGE_SLOT
    });

    const videoAvatarPath = useMemo(
        () => authorVideos.find((video) => video.authorAvatarPath)?.authorAvatarPath ?? null,
        [authorVideos]
    );
    const authorProfile = useAuthorProfile(authorDisplayName, !videoAvatarPath && !loading);
    const authorAvatarPath = videoAvatarPath ?? (authorProfile.canManage ? authorProfile.data?.effectiveAvatarPath : null);
    const avatarUrl = useCloudStorageUrl(authorAvatarPath, 'thumbnail') ?? null;
    const favoriteAuthorDraft = useMemo(() => ({
        author: authorDisplayName,
        displayName: authorDisplayName,
        avatarPath: authorVideos.find((video) => video.authorAvatarPath)?.authorAvatarPath,
        channelUrl: authorVideos.find((video) => video.channelUrl)?.channelUrl,
    }), [authorDisplayName, authorVideos]);
    const refreshedFavoriteAuthor = useRef<string | null>(null);

    useEffect(() => {
        if (
            authorVideos.length > 0 &&
            isFavoriteAuthor(authorDisplayName) &&
            refreshedFavoriteAuthor.current !== authorDisplayName
        ) {
            refreshedFavoriteAuthor.current = authorDisplayName;
            refreshFavoriteAuthorMetadata(favoriteAuthorDraft);
        }
    }, [authorDisplayName, authorVideos.length, favoriteAuthorDraft, isFavoriteAuthor, refreshFavoriteAuthorMetadata]);

    const actions = useAuthorVideoActions({
        authorDisplayName,
        // Delete, tag and collection actions act on this instance's videos.
        authorVideos: nativeAuthorVideos,
        commonTags,
        collections,
        deleteVideo,
        updateVideo,
        createCollection,
        addToCollection,
        showSnackbar,
        t,
        // After deleting the whole author, land on its channel page when the
        // channel is known, like losing the last video any other way.
        navigateHome: () => navigate(lastChannelPage.current ?? '/', { replace: !!lastChannelPage.current })
    });

    const videoCountLabel = useMemo(
        () => getVideoCountLabel(authorVideos.length, sortedVideos.length, selectedTags.length, t('videos')),
        [authorVideos.length, selectedTags.length, sortedVideos.length, t]
    );

    // With the channel listing available, the local grid shows only the latest
    // downloads (always newest-first, regardless of the header's sort menu);
    // without one, the local grid stays the complete library for the author.
    const latestDownloadedVideos = useMemo(() => {
        if (!channelUrl) {
            return sortedVideos;
        }
        return sortVideos(videosFilteredByTags, 'dateDesc').slice(0, LATEST_DOWNLOAD_LIMIT);
    }, [channelUrl, sortedVideos, videosFilteredByTags]);

    useEffect(() => {
        if (!loading && authorVideos.length === 0 && !channelUrl && lastChannelPage.current) {
            navigate(lastChannelPage.current, { replace: true });
        }
    }, [loading, authorVideos.length, channelUrl, navigate]);

    // Wait for settings so the saved default sort applies on first paint.
    if (loading || settingsLoading) {
        return (
            <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: viewportHeight(50) }}>
                <CircularProgress />
            </Box>
        );
    }

    return (
        <Container maxWidth="xl" sx={{ py: 4 }}>
            <Box sx={{ display: 'flex', alignItems: 'stretch' }}>
                <TagsSidebar
                    isSidebarOpen={isSidebarOpen}
                    availableTags={availableTags}
                    selectedTags={selectedTags}
                    onTagToggle={handleTagToggle}
                />

                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <AuthorVideosHeader
                        onEditAvatar={!loginRequired || userRole === 'admin' ? () => setEditingAvatar(true) : undefined}
                        editAvatarLabel={t(avatarUrl ? 'authorAvatarChange' : 'authorAvatarSet')}
                        authorDisplayName={authorDisplayName}
                        unknownAuthorLabel={t('unknownAuthor')}
                        avatarUrl={avatarUrl}
                        videoCountLabel={videoCountLabel}
                        hasVideos={authorVideos.length > 0}
                        // Tag, collection and delete act on this instance's videos only.
                        canManageVideos={nativeAuthorVideos.length > 0}
                        isBusy={actions.isCreatingCollection || actions.isDeleting}
                        addTagsLabel={t('addTags')}
                        createCollectionTooltip={t('createCollectionFromAuthorTooltip')}
                        deleteAuthorLabel={t('deleteAuthor')}
                        sortOption={sortOption}
                        sortAnchorEl={sortAnchorEl}
                        onSortClick={handleSortClick}
                        onSortClose={handleSortClose}
                        onToggleSidebar={() => {
                            setIsSidebarOpen((prev) => !prev);
                        }}
                        onOpenTagsModal={actions.openTagsModal}
                        onOpenCreateCollectionModal={actions.openCreateCollectionModal}
                        onOpenDeleteModal={actions.openDeleteModal}
                        isFavorite={isFavoriteAuthor(authorDisplayName)}
                        onToggleFavorite={() => toggleFavoriteAuthor(favoriteAuthorDraft)}
                        favoriteLabel={t('favoriteAuthor')}
                        unfavoriteLabel={t('unfavorite')}
                        favoriteDisabled={isFavoriteToggling}
                        subscribeButton={channelUrl ? (
                            <>
                                <ChannelSubscribeButton
                                    channelUrl={channelUrl}
                                    channelName={authorDisplayName}
                                    trustedName={channelInfo?.name}
                                />
                                {blockPlatform && (
                                    // Refused by the backend (with an
                                    // explanatory error) while the library
                                    // holds this author's videos.
                                    <ChannelBlockButton
                                        platform={blockPlatform}
                                        channelName={channelInfo?.name || authorDisplayName}
                                        channelId={channelInfo?.id}
                                        channelUrl={channelUrl}
                                    />
                                )}
                            </>
                        ) : undefined}
                    />

                    {channelUrl && channelInfo && (
                        <AuthorChannelProfile channelInfo={channelInfo} fallbackName={authorDisplayName} />
                    )}

                    {channelUrl && (
                        <Typography variant="h5" component="h2" fontWeight="bold" sx={{ mb: 2 }}>
                            {t('latestDownloadedVideos')}
                        </Typography>
                    )}

                    <AuthorVideosContent
                        authorVideosLength={authorVideos.length}
                        sortedVideos={latestDownloadedVideos}
                        noVideosMessage={t('noVideosForAuthor')}
                        noFilteredVideosMessage={t('noVideosFoundMatching')}
                        showTagsOnThumbnail={showTagsOnThumbnail}
                        onDeleteVideo={deleteVideo}
                    />

                    <AuthorChannelVideos
                        channelUrl={channelUrl}
                        hideChannelHeader
                        onChannelInfo={setChannelInfo}
                    />
                </Box>
            </Box>

            {editingAvatar && <AuthorAvatarEditor key={authorDisplayName} author={authorDisplayName} onClose={() => setEditingAvatar(false)} />}

            <ConfirmationModal
                isOpen={actions.isDeleteModalOpen}
                onClose={actions.closeDeleteModal}
                onConfirm={actions.handleDeleteAuthor}
                title={t('deleteAuthor')}
                message={t('deleteAuthorConfirmation', { author: authorDisplayName || '' })}
                confirmText={actions.isDeleting ? t('deleting') : t('delete')}
                cancelText={t('cancel')}
                isDanger={true}
            />

            <ConfirmationModal
                isOpen={actions.isCreateCollectionModalOpen}
                onClose={actions.closeCreateCollectionModal}
                onConfirm={actions.handleCreateCollectionFromAuthor}
                title={actions.createCollectionModalTitle}
                message={actions.createCollectionMessage}
                confirmText={actions.isCreatingCollection ? t('creatingCollection') : t('create')}
                cancelText={t('cancel')}
                isDanger={false}
            />

            <TagsModal
                open={actions.isTagsModalOpen}
                onClose={actions.closeTagsModal}
                identityKey={`author:${authorName ?? authorDisplayName}`}
                videoTags={commonTags}
                availableTags={globalAvailableTags}
                onSave={actions.handleSaveAuthorTags}
            />
        </Container>
    );
};

export default AuthorVideosPage;
