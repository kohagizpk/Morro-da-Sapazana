CREATE TABLE `user_blocks` (
	`blocker_id` text NOT NULL,
	`blocked_id` text NOT NULL,
	FOREIGN KEY (`blocker_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`blocked_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "user_blocks_not_self" CHECK(blocker_id <> blocked_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_blocks_pair_unique` ON `user_blocks` (`blocker_id`,`blocked_id`);--> statement-breakpoint
CREATE INDEX `user_blocks_blocked_idx` ON `user_blocks` (`blocked_id`);
--> statement-breakpoint
CREATE TRIGGER `user_blocks_remove_friendship` AFTER INSERT ON `user_blocks`
BEGIN
  DELETE FROM friendships WHERE
    (requester_id = NEW.blocker_id AND addressee_id = NEW.blocked_id)
    OR (requester_id = NEW.blocked_id AND addressee_id = NEW.blocker_id);
END;
