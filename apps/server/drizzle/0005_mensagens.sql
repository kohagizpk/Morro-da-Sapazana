CREATE TABLE `channel_messages` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id` text NOT NULL,
	`channel_id` text NOT NULL,
	`author_id` text NOT NULL,
	`client_message_id` text NOT NULL,
	`text` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`channel_id`) REFERENCES `server_channels`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `channel_messages_id_unique` ON `channel_messages` (`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `channel_messages_author_channel_client_unique` ON `channel_messages` (`author_id`,`channel_id`,`client_message_id`);--> statement-breakpoint
CREATE INDEX `channel_messages_channel_id_seq_idx` ON `channel_messages` (`channel_id`,`seq`);--> statement-breakpoint
CREATE INDEX `channel_messages_created_at_idx` ON `channel_messages` (`created_at`);