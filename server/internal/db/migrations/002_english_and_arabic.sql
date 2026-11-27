-- The directory speaks English and Arabic. A user who was written to in French
-- is written to in English from now on.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_lang_check;
UPDATE users SET lang = 'en' WHERE lang NOT IN ('en', 'ar');
ALTER TABLE users ALTER COLUMN lang SET DEFAULT 'en';
ALTER TABLE users ADD CONSTRAINT users_lang_check CHECK (lang IN ('en', 'ar'));
