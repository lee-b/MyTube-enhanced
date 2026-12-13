import { Block } from '@mui/icons-material';
import { Button } from '@mui/material';
import React, { useState } from 'react';
import ConfirmationModal from './ConfirmationModal';
import { useLanguage } from '../contexts/LanguageContext';
import { useBlockedChannels } from '../hooks/useBlockedChannels';
import type { BlockPlatform } from '../utils/blockedChannels';

interface ChannelBlockButtonProps {
    platform: BlockPlatform;
    /** Display name; stored with the block and used for name matching. */
    channelName: string;
    channelId?: string;
    channelUrl?: string;
}

/**
 * Block/Unblock control for a channel, shown beside Subscribe on channel
 * and author pages. Blocking asks for confirmation (it also removes any
 * subscription to the channel); the backend refuses while the library holds
 * the channel's videos, which the hook reports as an error snackbar.
 */
const ChannelBlockButton: React.FC<ChannelBlockButtonProps> = ({
    platform,
    channelName,
    channelId,
    channelUrl,
}) => {
    const { t } = useLanguage();
    const { findBlocked, block, unblock, isMutating } = useBlockedChannels();
    const [confirmOpen, setConfirmOpen] = useState(false);

    const blocked = findBlocked({ platform, channelId, channelUrl, name: channelName });

    if (blocked) {
        return (
            <Button
                variant="outlined"
                size="small"
                startIcon={<Block />}
                disabled={isMutating}
                onClick={() => void unblock(blocked)}
            >
                {t('unblockChannel')}
            </Button>
        );
    }

    return (
        <>
            <Button
                variant="outlined"
                color="error"
                size="small"
                startIcon={<Block />}
                disabled={isMutating}
                onClick={() => setConfirmOpen(true)}
            >
                {t('blockChannel')}
            </Button>
            <ConfirmationModal
                isOpen={confirmOpen}
                onClose={() => setConfirmOpen(false)}
                onConfirm={async () => {
                    await block({ platform, name: channelName, channelId, channelUrl });
                }}
                title={t('blockChannel')}
                message={t('confirmBlockChannel', { author: channelName })}
                confirmText={t('blockChannel')}
                cancelText={t('cancel')}
                isDanger
            />
        </>
    );
};

export default ChannelBlockButton;
