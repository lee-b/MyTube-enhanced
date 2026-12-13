/* eslint-disable @typescript-eslint/no-explicit-any */
import { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isLoginRequired: vi.fn(() => true),
  resolveFavoriteUserId: vi.fn(() => "owner" as string | null),
  blockChannel: vi.fn(),
  unblockChannel: vi.fn(),
  listBlockedChannels: vi.fn(),
  listSubscriptions: vi.fn(),
  unsubscribe: vi.fn(),
}));

vi.mock("../../db", () => ({ db: {} }));
vi.mock("../../services/passwordService", () => ({
  isLoginRequired: mocks.isLoginRequired,
}));
vi.mock("../../services/favoriteService", () => ({
  resolveFavoriteUserId: mocks.resolveFavoriteUserId,
}));
vi.mock("../../services/subscriptionService", () => ({
  subscriptionService: {
    listSubscriptions: mocks.listSubscriptions,
    unsubscribe: mocks.unsubscribe,
  },
}));
vi.mock("../../services/blockedChannelService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../services/blockedChannelService")>();
  return {
    ...actual,
    blockChannel: mocks.blockChannel,
    unblockChannel: mocks.unblockChannel,
    listBlockedChannels: mocks.listBlockedChannels,
  };
});
vi.mock("../../utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import {
  blockChannel,
  getBlockedChannels,
  unblockChannel,
} from "../../controllers/blockedChannelController";
import { NotFoundError, ValidationError } from "../../errors/DownloadErrors";
import { ChannelHasLocalVideosError } from "../../services/blockedChannelService";

const UC = "UCabcdefghijklmnopqrstuv";

describe("blockedChannelController", () => {
  let req: any;
  let res: any;
  let json: any;
  let status: any;

  beforeEach(() => {
    vi.clearAllMocks();
    json = vi.fn();
    status = vi.fn(() => ({ json }));
    res = { status, json };
    req = { body: {}, params: {}, query: {}, user: { role: "admin" } };
    mocks.isLoginRequired.mockReturnValue(true);
    mocks.resolveFavoriteUserId.mockReturnValue("owner");
    mocks.blockChannel.mockImplementation((_userId: string, input: any) => ({
      platform: input.platform,
      channelKey: input.channelId ?? `name:${input.name.toLowerCase()}`,
      channelId: input.channelId,
      channelUrl: input.channelUrl,
      name: input.name,
      createdAt: 1,
    }));
    mocks.listSubscriptions.mockResolvedValue([
      { id: "s1", author: "Spam", authorUrl: `https://www.youtube.com/channel/${UC}`, platform: "YouTube" },
      { id: "s2", author: "Other", authorUrl: "https://www.youtube.com/@other", platform: "YouTube" },
      { id: "s3", author: "Spam", authorUrl: "https://www.youtube.com/playlist?list=PL1", platform: "YouTube", channelName: "Spam", playlistTitle: "Spam's list" },
      { id: "s4", author: "Spam", authorUrl: "https://space.bilibili.com/1", platform: "Bilibili" },
    ]);
  });

  it("requires a signed-in owner key", async () => {
    mocks.resolveFavoriteUserId.mockReturnValue(null);
    await getBlockedChannels(req as Request, res as Response);
    expect(status).toHaveBeenCalledWith(401);
  });

  it("lists the caller's blocked channels", async () => {
    mocks.listBlockedChannels.mockReturnValue([{ name: "Spam" }]);
    await getBlockedChannels(req as Request, res as Response);
    expect(mocks.listBlockedChannels).toHaveBeenCalledWith("owner");
    expect(json).toHaveBeenCalledWith([{ name: "Spam" }]);
  });

  it("validates the platform and name", async () => {
    req.body = { platform: "vimeo", name: "x" };
    await expect(blockChannel(req as Request, res as Response)).rejects.toThrow(ValidationError);
    req.body = { platform: "youtube", name: "  " };
    await expect(blockChannel(req as Request, res as Response)).rejects.toThrow(ValidationError);
    req.body = { platform: "youtube", name: "x", channelUrl: "javascript:alert(1)" };
    await expect(blockChannel(req as Request, res as Response)).rejects.toThrow(ValidationError);
  });

  it("blocks as the owner and removes the channel's subscriptions on that platform", async () => {
    req.body = { platform: "youtube", name: "Spam", channelId: UC };

    await blockChannel(req as Request, res as Response);

    expect(mocks.blockChannel).toHaveBeenCalledWith(
      "owner",
      { platform: "youtube", name: "Spam", channelId: UC, channelUrl: undefined },
      "admin",
    );
    expect(mocks.unsubscribe.mock.calls.map((call) => call[0])).toEqual(["s1", "s3"]);
    expect(status).toHaveBeenCalledWith(201);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, unsubscribed: ["Spam", "Spam's list"] }),
    );
  });

  it("does not touch the instance subscriptions for a visitor's block", async () => {
    req.user = { role: "visitor", userId: "visitor-1" };
    mocks.resolveFavoriteUserId.mockReturnValue("visitor-1");
    req.body = { platform: "youtube", name: "Spam", channelId: UC };

    await blockChannel(req as Request, res as Response);

    expect(mocks.blockChannel).toHaveBeenCalledWith("visitor-1", expect.anything(), "visitor");
    expect(mocks.listSubscriptions).not.toHaveBeenCalled();
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
  });

  it("refuses with 409 and the count while the library holds the channel's videos", async () => {
    mocks.blockChannel.mockImplementation(() => {
      throw new ChannelHasLocalVideosError("Spam", 3);
    });
    req.body = { platform: "youtube", name: "Spam" };

    await blockChannel(req as Request, res as Response);

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "channel_has_local_videos",
        channelName: "Spam",
        videoCount: 3,
      }),
    );
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
  });

  it("unblocks by platform and key, 404 when not blocked", async () => {
    req.params = { platform: "youtube", channelKey: "name:spam" };
    mocks.unblockChannel.mockReturnValue(true);
    await unblockChannel(req as Request, res as Response);
    expect(mocks.unblockChannel).toHaveBeenCalledWith("owner", "youtube", "name:spam");
    expect(json).toHaveBeenCalledWith({ success: true });

    mocks.unblockChannel.mockReturnValue(false);
    await expect(unblockChannel(req as Request, res as Response)).rejects.toThrow(NotFoundError);
  });
});
