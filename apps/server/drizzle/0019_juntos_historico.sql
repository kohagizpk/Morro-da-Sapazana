CREATE TABLE `juntos_history` (
	`server_id` text NOT NULL,
	`video_id` text NOT NULL,
	`title` text NOT NULL,
	`duration` integer NOT NULL,
	`position` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`server_id`, `video_id`),
	FOREIGN KEY (`server_id`) REFERENCES `servers`(`id`) ON UPDATE no action ON DELETE cascade
);
