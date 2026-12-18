CREATE TABLE `user_images` (
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`data` blob NOT NULL,
	`version` text NOT NULL,
	PRIMARY KEY(`user_id`, `kind`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "user_images_kind" CHECK(kind IN ('avatar', 'banner'))
);
