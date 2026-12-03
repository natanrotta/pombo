-- CreateTable
CREATE TABLE "maintenance_task" (
    "name" TEXT NOT NULL,
    "ran_on" DATE,
    "claimed_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "deleted" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "maintenance_task_pkey" PRIMARY KEY ("name")
);
