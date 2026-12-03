-- AlterTable
ALTER TABLE "device" ADD COLUMN     "avatar_key" TEXT,
ADD COLUMN     "profile_about" TEXT,
ADD COLUMN     "profile_checked_at" TIMESTAMP(3),
ADD COLUMN     "profile_claimed_at" TIMESTAMP(3),
ADD COLUMN     "profile_name" TEXT,
ADD COLUMN     "profile_requested_at" TIMESTAMP(3);

-- The device's own photo goes like the photo of a contact: a replaced or
-- deleted one is recorded for deletion (`stored_file_forget`).
CREATE TRIGGER device_avatar_forget
  AFTER DELETE ON device
  FOR EACH ROW WHEN (OLD.avatar_key IS NOT NULL)
  EXECUTE FUNCTION stored_file_forget('avatar_key');

CREATE TRIGGER device_avatar_forget_replaced
  AFTER UPDATE OF avatar_key ON device
  FOR EACH ROW WHEN (
    OLD.avatar_key IS NOT NULL
    AND OLD.avatar_key IS DISTINCT FROM NEW.avatar_key)
  EXECUTE FUNCTION stored_file_forget('avatar_key');

-- The dashboard also shows the profile of a device, and whether a refresh of
-- it is running (`profile_requested_at`): both change the device live.
DROP TRIGGER device_live ON device;

CREATE TRIGGER device_live AFTER INSERT OR DELETE ON device
  FOR EACH ROW EXECUTE FUNCTION device_live();

CREATE TRIGGER device_live_updated
  AFTER UPDATE OF name, identifier, avatar_key, profile_name, profile_about,
    profile_requested_at ON device
  FOR EACH ROW WHEN (
    OLD.name IS DISTINCT FROM NEW.name
    OR OLD.identifier IS DISTINCT FROM NEW.identifier
    OR OLD.avatar_key IS DISTINCT FROM NEW.avatar_key
    OR OLD.profile_name IS DISTINCT FROM NEW.profile_name
    OR OLD.profile_about IS DISTINCT FROM NEW.profile_about
    OR (OLD.profile_requested_at IS NULL) <> (NEW.profile_requested_at IS NULL))
  EXECUTE FUNCTION device_live();

-- The photo of a person is on its contact (`chat_link_contact`), not on the
-- chat: a new one tells each chat of the contact, as `chat_live` does for the
-- photo of a group.
CREATE FUNCTION contact_avatar_live() RETURNS trigger LANGUAGE plpgsql
SET search_path FROM CURRENT AS $$
BEGIN
  PERFORM live_event(c.account_id, 'chat.updated', c.device_id, c.id, NULL)
  FROM chat c WHERE c.contact_id = NEW.id;
  RETURN NULL;
END $$;

CREATE TRIGGER contact_avatar_live
  AFTER UPDATE OF avatar_key ON contact
  FOR EACH ROW WHEN (OLD.avatar_key IS DISTINCT FROM NEW.avatar_key)
  EXECUTE FUNCTION contact_avatar_live();

-- A new message also says which way it went (`r`: `in` or `out`), so the
-- dashboard can sound for the ones that came in without reading them. As in
-- 20261211100000_history_sync, plus the direction.
CREATE OR REPLACE FUNCTION message_live() RETURNS trigger LANGUAGE plpgsql
SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW.content_type = 'reaction' THEN
    RETURN NULL;
  END IF;
  IF current_setting('pingo.history_import', true) = 'on' THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_notify('live_events', json_strip_nulls(json_build_object(
      'a', NEW.account_id, 't', 'message.created', 'd', NEW.device_id,
      'c', NEW.chat_id, 'm', NEW.id,
      'r', CASE NEW.type WHEN 'INBOUND' THEN 'in' ELSE 'out' END
    ))::text);
  ELSE
    PERFORM live_event(
      NEW.account_id, 'message.updated', NEW.device_id, NEW.chat_id, NEW.id);
  END IF;
  RETURN NULL;
END $$;
