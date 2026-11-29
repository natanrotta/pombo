-- The open problems, so that each one is e-mailed once.
-- CreateTable
CREATE TABLE "alert" (
    "key" TEXT NOT NULL,
    "device_id" TEXT,
    "kind" TEXT NOT NULL,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notify_at" TIMESTAMP(3) NOT NULL,
    "told_kind" TEXT,
    "resolved_at" TIMESTAMP(3),
    "attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alert_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "alert_device_id_idx" ON "alert"("device_id");

-- AddForeignKey
ALTER TABLE "alert" ADD CONSTRAINT "alert_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;
