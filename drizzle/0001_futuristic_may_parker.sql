-- Full-text search over messages. Kept outside the Drizzle schema because it is an FTS5 virtual table.
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
  message_id UNINDEXED,
  mailbox_id UNINDEXED,
  subject,
  sender,
  recipients,
  body,
  tokenize = 'unicode61 remove_diacritics 2'
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS messages_raw_uniq ON messages (mailbox_id, raw_blob_key) WHERE raw_blob_key IS NOT NULL;
