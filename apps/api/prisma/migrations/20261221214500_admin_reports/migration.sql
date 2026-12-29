BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE "AuthSession" ADD COLUMN "adminVerifiedAt" TIMESTAMP(3);
CREATE INDEX "SupportTicket_waiting_idx" ON "SupportTicket" ("createdAt", id) WHERE status = 'OPEN' AND "agentId" IS NULL;
COMMIT;
