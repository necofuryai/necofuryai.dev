CREATE TABLE reactions (
  bit_id TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  emoji TEXT NOT NULL CHECK (emoji IN (
    'thumbs_up', 'thumbs_down', 'heart', 'tada', 'eyes', 'bulb', 'rocket'
  )),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (bit_id, visitor_id, emoji)
) STRICT, WITHOUT ROWID;

CREATE INDEX reactions_by_bit_emoji ON reactions (bit_id, emoji);
