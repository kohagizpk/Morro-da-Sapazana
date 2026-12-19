CREATE TABLE `attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`type` text NOT NULL,
	`name` text NOT NULL,
	`size` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `attachments_owner_id_idx` ON `attachments` (`owner_id`);--> statement-breakpoint
CREATE TABLE `gif_favorites` (
	`user_id` text NOT NULL,
	`gif_id` text NOT NULL,
	`url` text NOT NULL,
	`preview` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `gif_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `channel_messages` ADD `media` text;--> statement-breakpoint
ALTER TABLE `direct_messages` ADD `media` text;