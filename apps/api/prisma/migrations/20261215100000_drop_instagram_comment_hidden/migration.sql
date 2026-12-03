-- Pingo no longer hides Instagram comments.
ALTER TABLE "instagram_interaction" DROP COLUMN "is_hidden";
