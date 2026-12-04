-- Meta's webhooks (WhatsApp Cloud API and Instagram) are applied in the request
-- itself: there is no saved body, no queue and no sweep any more.
DROP TABLE "whatsapp_official_webhook_event";
DROP TABLE "instagram_webhook_event";
DROP TYPE "official_webhook_event_status";

-- What only existed for them: the dead letters of their queues, and the day
-- their nightly purges last ran.
DELETE FROM "queue_dead_letter"
WHERE "queue" IN ('official-webhook-process', 'instagram-webhook-process');
DELETE FROM "maintenance_task"
WHERE "name" IN ('officialWebhooks', 'instagramWebhooks');
