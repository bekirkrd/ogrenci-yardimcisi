BEGIN;
-- CreateEnum
CREATE TYPE "FeedbackKind" AS ENUM ('COMPLAINT', 'WISH', 'SUGGESTION');

-- CreateEnum
CREATE TYPE "FeedbackCategory" AS ENUM ('EDUCATION', 'PLATFORM', 'SUPPORT', 'OTHER');

-- CreateEnum
CREATE TYPE "FeedbackStatus" AS ENUM ('NEW', 'REVIEWING', 'RESOLVED', 'REJECTED');

-- CreateTable
CREATE TABLE "Feedback" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "publicName" VARCHAR(80),
    "kind" "FeedbackKind" NOT NULL,
    "category" "FeedbackCategory" NOT NULL,
    "status" "FeedbackStatus" NOT NULL DEFAULT 'NEW',
    "text" VARCHAR(3000) NOT NULL,
    "rating" INTEGER,
    "ratingComment" VARCHAR(500),
    "ratedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedbackNote" (
    "id" TEXT NOT NULL,
    "feedbackId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "text" VARCHAR(1500) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeedbackNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Feedback_ownerId_createdAt_id_idx" ON "Feedback"("ownerId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Feedback_status_createdAt_id_idx" ON "Feedback"("status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Feedback_createdAt_id_idx" ON "Feedback"("createdAt", "id");

-- CreateIndex
CREATE INDEX "FeedbackNote_feedbackId_createdAt_id_idx" ON "FeedbackNote"("feedbackId", "createdAt", "id");

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedbackNote" ADD CONSTRAINT "FeedbackNote_feedbackId_fkey" FOREIGN KEY ("feedbackId") REFERENCES "Feedback"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedbackNote" ADD CONSTRAINT "FeedbackNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "Feedback" ADD CONSTRAINT "feedback_rating" CHECK (("rating" IS NULL AND "ratingComment" IS NULL AND "ratedAt" IS NULL) OR ("rating" IS NOT NULL AND "rating" BETWEEN 1 AND 5 AND "ratedAt" IS NOT NULL AND "status" = 'RESOLVED'));
COMMIT;
