ALTER TYPE "AuthTokenPurpose" ADD VALUE 'EMAIL_CHANGE';

ALTER TABLE "User"
ADD COLUMN "pendingEmail" TEXT,
ADD COLUMN "displayName" VARCHAR(80);

CREATE UNIQUE INDEX "User_pendingEmail_key" ON "User"("pendingEmail");

CREATE TABLE "NotificationPreference" (
    "userId" TEXT NOT NULL,
    "emailAnnouncements" BOOLEAN NOT NULL DEFAULT false,
    "emailAssignmentReminders" BOOLEAN NOT NULL DEFAULT false,
    "emailSupportUpdates" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE "StudentTodo" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "dueAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StudentTodo_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StudentTodo_userId_completedAt_dueAt_idx"
ON "StudentTodo"("userId", "completedAt", "dueAt");

CREATE INDEX "StudentTodo_userId_createdAt_id_idx"
ON "StudentTodo"("userId", "createdAt", "id");

ALTER TABLE "NotificationPreference"
ADD CONSTRAINT "NotificationPreference_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StudentTodo"
ADD CONSTRAINT "StudentTodo_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
