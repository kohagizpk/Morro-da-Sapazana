CREATE TABLE `direct_messages` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id` text NOT NULL,
	`channel_id` text NOT NULL,
	`author_id` text NOT NULL,
	`client_message_id` text NOT NULL,
	`text` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`channel_id`) REFERENCES `friendships`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `direct_messages_id_unique` ON `direct_messages` (`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `direct_messages_author_channel_client_unique` ON `direct_messages` (`author_id`,`channel_id`,`client_message_id`);--> statement-breakpoint
CREATE INDEX `direct_messages_channel_id_seq_idx` ON `direct_messages` (`channel_id`,`seq`);--> statement-breakpoint
CREATE INDEX `direct_messages_created_at_idx` ON `direct_messages` (`created_at`);