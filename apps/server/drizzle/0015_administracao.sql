ALTER TABLE `server_members` ADD `admin` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `server_members` ADD `muted` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `server_members` ADD `deafened` integer DEFAULT 0 NOT NULL;
