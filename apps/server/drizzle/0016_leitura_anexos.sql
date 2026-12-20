CREATE INDEX channel_attachment_idx ON channel_messages(json_extract(media, '$.id'), created_at);--> statement-breakpoint
CREATE INDEX direct_attachment_idx ON direct_messages(json_extract(media, '$.id'), created_at);
