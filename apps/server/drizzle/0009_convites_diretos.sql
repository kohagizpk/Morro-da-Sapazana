ALTER TABLE `server_invites` ADD COLUMN `recipient_id` text REFERENCES `users`(`id`) ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE `server_invites` ADD COLUMN `friendship_id` text REFERENCES `friendships`(`id`) ON DELETE cascade
  CONSTRAINT "server_invites_direct_pair" CHECK((recipient_id IS NULL) = (friendship_id IS NULL));
--> statement-breakpoint
CREATE INDEX `server_invites_friendship_idx` ON `server_invites` (`friendship_id`);
--> statement-breakpoint
CREATE INDEX `server_invites_recipient_idx` ON `server_invites` (`server_id`, `recipient_id`);
