CREATE TABLE IF NOT EXISTS `blocked_channels` (
	`user_id` text NOT NULL,
	`platform` text NOT NULL,
	`channel_key` text NOT NULL,
	`channel_id` text,
	`channel_url` text,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `platform`, `channel_key`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_blocked_channels_user` ON `blocked_channels` (`user_id`);