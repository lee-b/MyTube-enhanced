import { Block } from '@mui/icons-material';
import {
    Box,
    Button,
    Link,
    Paper,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    Typography
} from '@mui/material';
import React from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { useBlockedChannels } from '../hooks/useBlockedChannels';
import type { BlockedChannel } from '../utils/blockedChannels';
import { formatDisplayDateTimeMinutes } from '../utils/formatUtils';

const PLATFORM_LABELS: Record<BlockedChannel['platform'], string> = {
    youtube: 'YouTube',
    bilibili: 'Bilibili',
};

/** Where a blocked channel's name links: the local channel page for YouTube
 * channels with a known id (which also offers Unblock), else the channel's
 * own page when its URL is known. */
const channelHref = (channel: BlockedChannel): string | undefined => {
    if (channel.platform === 'youtube' && channel.channelId) {
        return `/from/youtube/channel/channel/${channel.channelId}`;
    }
    return channel.channelUrl;
};

/**
 * The caller's channel block list with an Unblock action per channel, shown
 * on the Subscriptions page. Blocking happens from channel/author pages and
 * search result cards.
 */
const BlockedChannelsSection: React.FC = () => {
    const { t } = useLanguage();
    const { blockedChannels, isLoading, unblock, isMutating } = useBlockedChannels();

    return (
        <Box sx={{ mt: 4 }}>
            <Typography variant="h5" component="h2" fontWeight="bold" sx={{ mb: 1 }}>
                {t('blockedChannels')}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                {t('blockedChannelsDescription')}
            </Typography>
            <TableContainer component={Paper}>
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            <TableCell>{t('author')}</TableCell>
                            <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>{t('platform')}</TableCell>
                            <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>{t('blockedOn')}</TableCell>
                            <TableCell align="right">{t('actions')}</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {!isLoading && blockedChannels.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={4} align="center">
                                    <Typography color="text.secondary">{t('noBlockedChannels')}</Typography>
                                </TableCell>
                            </TableRow>
                        ) : (
                            blockedChannels.map((channel) => {
                                const href = channelHref(channel);
                                return (
                                    <TableRow key={`${channel.platform}:${channel.channelKey}`}>
                                        <TableCell>
                                            {href ? (
                                                <Link
                                                    href={href}
                                                    underline="hover"
                                                    {...(href.startsWith('http')
                                                        ? { target: '_blank', rel: 'noopener noreferrer' }
                                                        : {})}
                                                >
                                                    {channel.name}
                                                </Link>
                                            ) : (
                                                channel.name
                                            )}
                                        </TableCell>
                                        <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>
                                            {PLATFORM_LABELS[channel.platform] ?? channel.platform}
                                        </TableCell>
                                        <TableCell sx={{ display: { xs: 'none', md: 'table-cell' }, whiteSpace: 'nowrap' }}>
                                            {formatDisplayDateTimeMinutes(channel.createdAt)}
                                        </TableCell>
                                        <TableCell align="right">
                                            <Button
                                                size="small"
                                                variant="outlined"
                                                startIcon={<Block />}
                                                disabled={isMutating}
                                                onClick={() => void unblock(channel)}
                                            >
                                                {t('unblockChannel')}
                                            </Button>
                                        </TableCell>
                                    </TableRow>
                                );
                            })
                        )}
                    </TableBody>
                </Table>
            </TableContainer>
        </Box>
    );
};

export default BlockedChannelsSection;
