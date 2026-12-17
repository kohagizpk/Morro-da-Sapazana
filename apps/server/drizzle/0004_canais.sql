CREATE TABLE `server_channels` (
	`id` text PRIMARY KEY NOT NULL,
	`server_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`server_id`) REFERENCES `servers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `server_channels_server_id_name_unique` ON `server_channels` (`server_id`,`name`);--> statement-breakpoint
CREATE INDEX `server_channels_server_id_created_at_id_idx` ON `server_channels` (`server_id`,`created_at`,`id`);