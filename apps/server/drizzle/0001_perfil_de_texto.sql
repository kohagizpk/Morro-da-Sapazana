-- Gerada pelo drizzle-kit e ajustada à mão (1.1d.1): o SQLite só aceita uma
-- coluna NOT NULL nova com um valor padrão. As contas antigas recebem o
-- username como nome de exibição; o cadastro sempre informa o valor.
ALTER TABLE `users` ADD `display_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `bio` text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE `users` SET `display_name` = `username`;
