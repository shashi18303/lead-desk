-- Add the new content column to notes.
ALTER TABLE notes ADD COLUMN content TEXT;

-- Copy existing note text into the new column.
UPDATE notes
SET content = body
WHERE content IS NULL;