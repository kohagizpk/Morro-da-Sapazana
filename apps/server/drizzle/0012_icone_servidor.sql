CREATE TABLE `server_images` (
	`server_id` text PRIMARY KEY NOT NULL,
	`data` blob NOT NULL,
	`version` text NOT NULL,
	FOREIGN KEY (`server_id`) REFERENCES `servers`(`id`) ON UPDATE no action ON DELETE cascade
);
