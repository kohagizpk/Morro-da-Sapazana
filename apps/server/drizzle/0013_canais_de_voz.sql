DROP INDEX `server_channels_server_id_name_unique`;--> statement-breakpoint
ALTER TABLE `server_channels` ADD `kind` text DEFAULT 'text' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `server_channels_server_id_kind_name_unique` ON `server_channels` (`server_id`,`kind`,`name`);--> statement-breakpoint
-- Até aqui todo canal servia para texto e voz: cada um ganha um canal de voz com o mesmo nome.
INSERT INTO `server_channels` (`id`, `server_id`, `name`, `kind`, `created_at`)
SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' ||
  substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
  `server_id`, `name`, 'voice', `created_at`
FROM `server_channels` WHERE `kind` = 'text';