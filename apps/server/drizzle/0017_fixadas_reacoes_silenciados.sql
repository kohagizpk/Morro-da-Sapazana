CREATE TABLE `channel_reactions` (
	`message_id` text NOT NULL,
	`user_id` text NOT NULL,
	`emoji` text NOT NULL,
	PRIMARY KEY(`message_id`, `emoji`, `user_id`),
	FOREIGN KEY (`message_id`) REFERENCES `channel_messages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `channel_reactions_user_id_idx` ON `channel_reactions` (`user_id`);--> statement-breakpoint
CREATE TABLE `direct_reactions` (
	`message_id` text NOT NULL,
	`user_id` text NOT NULL,
	`emoji` text NOT NULL,
	PRIMARY KEY(`message_id`, `emoji`, `user_id`),
	FOREIGN KEY (`message_id`) REFERENCES `direct_messages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `direct_reactions_user_id_idx` ON `direct_reactions` (`user_id`);--> statement-breakpoint
CREATE TABLE `mutes` (
	`user_id` text NOT NULL,
	`target_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `target_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `channel_messages` ADD `reply_to` text;--> statement-breakpoint
ALTER TABLE `channel_messages` ADD `pinned_at` text;--> statement-breakpoint
ALTER TABLE `direct_messages` ADD `reply_to` text;--> statement-breakpoint
ALTER TABLE `direct_messages` ADD `pinned_at` text;