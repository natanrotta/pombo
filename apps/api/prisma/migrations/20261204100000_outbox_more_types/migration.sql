-- E09: what the QR code sends besides text, files and reactions.
ALTER TYPE "outbox_message_type" ADD VALUE 'sticker';
ALTER TYPE "outbox_message_type" ADD VALUE 'gif';
ALTER TYPE "outbox_message_type" ADD VALUE 'location';
ALTER TYPE "outbox_message_type" ADD VALUE 'contacts';
ALTER TYPE "outbox_message_type" ADD VALUE 'revoke';
