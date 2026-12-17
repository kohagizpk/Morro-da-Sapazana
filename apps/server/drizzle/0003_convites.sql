CREATE TABLE `server_invites` (
	`id` text PRIMARY KEY NOT NULL,
	`server_id` text NOT NULL,
	`code_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`revoked_at` text,
	FOREIGN KEY (`server_id`) REFERENCES `servers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `server_invites_code_hash_unique` ON `server_invites` (`code_hash`);--> statement-breakpoint
CREATE INDEX `server_invites_server_id_created_at_idx` ON `server_invites` (`server_id`,`created_at`);