-- The dashboard's live stream (`PgLiveEventsListener`, module events). Every
-- writer of these tables (the API, its workers and the connector) tells it
-- here, so none has to remember. Postgres delivers a notice when its
-- transaction commits, and the identical ones of a transaction only once.
-- Ids only: whoever listens reads the rest, scoped by its account.
--
-- The writers of "message" already notify (`device_events`) in the same
-- transactions, so these notices add no commit that waits on the notify lock.
-- Nothing inserts messages in bulk (no history sync, D5); a bulk writer would
-- need a statement-level trigger, as the removal of reactions has. The
-- listener never holds a transaction: a stuck one would fill the queue
-- (`pg_notification_queue_usage()`).

CREATE FUNCTION live_event(
  p_account text, p_type text, p_device text, p_chat text, p_message text
) RETURNS void LANGUAGE sql
SET search_path FROM CURRENT AS $$
  SELECT pg_notify('live_events', json_strip_nulls(json_build_object(
    'a', p_account, 't', p_type, 'd', p_device, 'c', p_chat, 'm', p_message
  ))::text)
$$;

-- A message came, or what the dashboard shows of it changed. Not `read_at`
-- (the chat tells that once) nor `raw` (the nightly cleanup).
CREATE FUNCTION message_live() RETURNS trigger LANGUAGE plpgsql
SET search_path FROM CURRENT AS $$
BEGIN
  PERFORM live_event(
    NEW.account_id,
    CASE TG_OP WHEN 'INSERT' THEN 'message.created' ELSE 'message.updated' END,
    NEW.device_id, NEW.chat_id, NEW.id);
  RETURN NULL;
END $$;

CREATE TRIGGER message_live_created AFTER INSERT ON message
  FOR EACH ROW EXECUTE FUNCTION message_live();

CREATE TRIGGER message_live_updated
  AFTER UPDATE OF status, content, content_type, edited_at, deleted_at ON message
  FOR EACH ROW WHEN (
    OLD.status IS DISTINCT FROM NEW.status
    OR OLD.content IS DISTINCT FROM NEW.content
    OR OLD.content_type IS DISTINCT FROM NEW.content_type
    OR OLD.edited_at IS DISTINCT FROM NEW.edited_at
    OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at)
  EXECUTE FUNCTION message_live();

-- A reaction points at the message by the provider's id.
CREATE FUNCTION message_reaction_live() RETURNS trigger LANGUAGE plpgsql
SET search_path FROM CURRENT AS $$
BEGIN
  PERFORM live_event(
    NEW.account_id, 'message.reaction', NEW.device_id, NEW.chat_id,
    (SELECT m.id FROM message m
     WHERE m.chat_id = NEW.chat_id AND m.wa_message_id = NEW.target_wa_message_id));
  RETURN NULL;
END $$;

CREATE TRIGGER message_reaction_live_created AFTER INSERT ON message_reaction
  FOR EACH ROW EXECUTE FUNCTION message_reaction_live();

CREATE TRIGGER message_reaction_live_updated
  AFTER UPDATE OF emoji ON message_reaction
  FOR EACH ROW WHEN (OLD.emoji IS DISTINCT FROM NEW.emoji)
  EXECUTE FUNCTION message_reaction_live();

-- A removal tells once per chat, not once per row: deleting a device takes
-- every reaction it has with it.
CREATE FUNCTION message_reaction_gone_live() RETURNS trigger LANGUAGE plpgsql
SET search_path FROM CURRENT AS $$
BEGIN
  PERFORM live_event(g.account_id, 'message.reaction', g.device_id, g.chat_id, NULL)
  FROM (SELECT DISTINCT account_id, device_id, chat_id FROM gone) g;
  RETURN NULL;
END $$;

CREATE TRIGGER message_reaction_gone_live AFTER DELETE ON message_reaction
  REFERENCING OLD TABLE AS gone
  FOR EACH STATEMENT EXECUTE FUNCTION message_reaction_gone_live();

CREATE FUNCTION message_media_live() RETURNS trigger LANGUAGE plpgsql
SET search_path FROM CURRENT AS $$
BEGIN
  PERFORM live_event(
    NEW.account_id, 'media.updated', NEW.device_id,
    (SELECT m.chat_id FROM message m WHERE m.id = NEW.message_id),
    NEW.message_id);
  RETURN NULL;
END $$;

CREATE TRIGGER message_media_live AFTER UPDATE OF status ON message_media
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION message_media_live();

-- Not the count going up: the new message already told that.
CREATE FUNCTION chat_live() RETURNS trigger LANGUAGE plpgsql
SET search_path FROM CURRENT AS $$
BEGIN
  PERFORM live_event(NEW.account_id, 'chat.updated', NEW.device_id, NEW.id, NULL);
  RETURN NULL;
END $$;

CREATE TRIGGER chat_live
  AFTER UPDATE OF unread_count, name, username, avatar_key ON chat
  FOR EACH ROW WHEN (
    NEW.unread_count < OLD.unread_count
    OR OLD.name IS DISTINCT FROM NEW.name
    OR OLD.username IS DISTINCT FROM NEW.username
    OR OLD.avatar_key IS DISTINCT FROM NEW.avatar_key)
  EXECUTE FUNCTION chat_live();

CREATE FUNCTION device_live() RETURNS trigger LANGUAGE plpgsql
SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM live_event(OLD.account_id, 'device.updated', OLD.id, NULL, NULL);
  ELSE
    PERFORM live_event(NEW.account_id, 'device.updated', NEW.id, NULL, NULL);
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER device_live AFTER INSERT OR DELETE OR UPDATE OF name ON device
  FOR EACH ROW EXECUTE FUNCTION device_live();

-- The status lives in the table of each type.
CREATE FUNCTION device_status_live() RETURNS trigger LANGUAGE plpgsql
SET search_path FROM CURRENT AS $$
BEGIN
  PERFORM live_event(d.account_id, 'device.updated', d.id, NULL, NULL)
  FROM device d WHERE d.id = NEW.device_id;
  RETURN NULL;
END $$;

CREATE TRIGGER device_whatsapp_live AFTER UPDATE OF status ON device_whatsapp
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION device_status_live();

CREATE TRIGGER device_whatsapp_official_live
  AFTER UPDATE OF status ON device_whatsapp_official
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION device_status_live();

CREATE TRIGGER device_instagram_live AFTER UPDATE OF status ON device_instagram
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION device_status_live();
