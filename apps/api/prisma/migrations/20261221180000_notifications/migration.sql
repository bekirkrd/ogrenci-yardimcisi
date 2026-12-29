ALTER TABLE "NotificationPreference"
  ADD COLUMN "inAppReminders" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "reminderMinutes" INTEGER[] NOT NULL DEFAULT ARRAY[10080,4320,1440,60];

CREATE TYPE "NotificationDelivery" AS ENUM ('NONE','PENDING','SENDING','SENT','FAILED','CANCELLED');
CREATE TABLE "Notification" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "assignmentId" TEXT NOT NULL REFERENCES "Assignment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "minutes" INTEGER NOT NULL CHECK ("minutes" IN (10080,4320,1440,60)),
  "inApp" BOOLEAN NOT NULL,
  "readAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "delivery" "NotificationDelivery" NOT NULL,
  "claimedAt" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3)
);
CREATE UNIQUE INDEX "Notification_userId_assignmentId_dueAt_minutes_key" ON "Notification"("userId","assignmentId","dueAt","minutes");
CREATE INDEX "Notification_userId_inApp_createdAt_id_idx" ON "Notification"("userId","inApp","createdAt","id");
CREATE INDEX "Notification_delivery_createdAt_id_idx" ON "Notification"("delivery","createdAt","id");
CREATE INDEX "Notification_assignmentId_dueAt_idx" ON "Notification"("assignmentId","dueAt");
CREATE INDEX "Assignment_status_dueAt_idx" ON "Assignment"("status","dueAt");
