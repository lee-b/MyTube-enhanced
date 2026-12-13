import { Request, Response } from "express";
import { NotFoundError, ValidationError } from "../errors/DownloadErrors";
import * as blockedChannelService from "../services/blockedChannelService";
import { resolveFavoriteUserId } from "../services/favoriteService";
import { isLoginRequired } from "../services/passwordService";
import { subscriptionService } from "../services/subscriptionService";
import { logger } from "../utils/logger";
import { getStringParam } from "../utils/paramUtils";
import { getVisibilityScopedRole } from "./video/visibility";

const UNAUTHORIZED_MESSAGE =
  "Authentication required. Please log in to manage blocked channels.";

/** Block lists are keyed like favorites: the owner sentinel for admins and
 * login-disabled deployments, the durable users.id for visitor accounts. */
const getBlockListUserId = (req: Request, res: Response): string | null => {
  const userId = resolveFavoriteUserId(req);
  if (userId) return userId;
  res.status(401).json({ success: false, error: UNAUTHORIZED_MESSAGE });
  return null;
};

/** Subscriptions are instance-wide and owner-managed, so only the owner's
 * block also removes them; a visitor's block filters only their own view. */
const canManageSubscriptions = (req: Request): boolean =>
  !isLoginRequired() || req.user?.role === "admin";

const optionalString = (
  value: unknown,
  field: string,
  maxLength: number,
): string | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") {
    throw new ValidationError(`${field} must be a string`, field);
  }
  if (value.length > maxLength) {
    throw new ValidationError(`${field} must be at most ${maxLength} characters`, field);
  }
  return value;
};

const requirePlatform = (value: unknown): blockedChannelService.BlockPlatform => {
  if (!blockedChannelService.isBlockPlatform(value)) {
    throw new ValidationError(
      `platform must be one of: ${blockedChannelService.BLOCK_PLATFORMS.join(", ")}`,
      "platform",
    );
  }
  return value;
};

const validateChannelUrl = (value: string | undefined): string | undefined => {
  if (!value) return value;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("unsupported protocol");
    }
  } catch {
    throw new ValidationError("channelUrl must be a valid http(s) URL", "channelUrl");
  }
  return value;
};

export const getBlockedChannels = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const userId = getBlockListUserId(req, res);
  if (!userId) return;
  res.json(blockedChannelService.listBlockedChannels(userId));
};

export const blockChannel = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const userId = getBlockListUserId(req, res);
  if (!userId) return;

  const body = req.body ?? {};
  const platform = requirePlatform(body.platform);
  const name = optionalString(body.name, "name", 500)?.trim();
  if (!name) {
    throw new ValidationError("name is required", "name");
  }
  const channelId = optionalString(body.channelId, "channelId", 200);
  const channelUrl = validateChannelUrl(
    optionalString(body.channelUrl, "channelUrl", 2000),
  );

  let blocked: blockedChannelService.BlockedChannel;
  try {
    blocked = blockedChannelService.blockChannel(
      userId,
      { platform, name, channelId, channelUrl },
      getVisibilityScopedRole(req),
    );
  } catch (error) {
    if (error instanceof blockedChannelService.ChannelHasLocalVideosError) {
      res.status(409).json({
        success: false,
        error: error.message,
        code: "channel_has_local_videos",
        channelName: error.channelName,
        videoCount: error.videoCount,
      });
      return;
    }
    throw error;
  }

  // Remove any subscription to the channel, author and playlist alike.
  const unsubscribed: string[] = [];
  if (canManageSubscriptions(req)) {
    const matcher = new blockedChannelService.BlockedChannelMatcher([blocked]);
    const subscriptions = await subscriptionService.listSubscriptions();
    for (const subscription of subscriptions) {
      const matches =
        matcher.matches({
          platform: subscription.platform,
          channelUrl: subscription.authorUrl,
          name: subscription.author,
        }) ||
        (!!subscription.channelName &&
          matcher.matches({
            platform: subscription.platform,
            name: subscription.channelName,
          }));
      if (!matches) continue;
      try {
        await subscriptionService.unsubscribe(subscription.id);
        unsubscribed.push(subscription.playlistTitle || subscription.author);
      } catch (error) {
        logger.error(
          `Failed to remove subscription ${subscription.id} while blocking "${blocked.name}"`,
          error instanceof Error ? error : new Error(String(error)),
        );
      }
    }
  }

  res.status(201).json({ success: true, blocked, unsubscribed });
};

export const unblockChannel = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const userId = getBlockListUserId(req, res);
  if (!userId) return;

  const platform = requirePlatform(getStringParam(req.params.platform));
  const channelKey = optionalString(
    getStringParam(req.params.channelKey),
    "channelKey",
    600,
  );
  if (!channelKey) {
    throw new ValidationError("channelKey is required", "channelKey");
  }

  if (!blockedChannelService.unblockChannel(userId, platform, channelKey)) {
    throw new NotFoundError("Blocked channel", channelKey);
  }
  res.json({ success: true });
};
