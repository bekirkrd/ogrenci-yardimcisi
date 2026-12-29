CREATE TYPE "SubmissionVersionStatus" AS ENUM (
    'UPLOADING',
    'SCANNING',
    'READY',
    'REJECTED'
);

CREATE TYPE "SubmissionFileStatus" AS ENUM (
    'PENDING_UPLOAD',
    'AVAILABLE',
    'REJECTED'
);

ALTER TABLE "AssignmentSubmission"
ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE "AssignmentSubmissionVersion" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "description" VARCHAR(10000),
    "status" "SubmissionVersionStatus" NOT NULL DEFAULT 'UPLOADING',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AssignmentSubmissionVersion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AssignmentSubmissionVersion_version_check" CHECK ("version" > 0)
);

INSERT INTO "AssignmentSubmissionVersion"
    ("id", "submissionId", "version", "description", "status", "submittedAt", "createdAt")
SELECT
    gen_random_uuid()::text,
    "id",
    1,
    NULLIF("content", ''),
    'READY',
    "submittedAt",
    "submittedAt"
FROM "AssignmentSubmission";

CREATE TABLE "AssignmentSubmissionFile" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "originalName" VARCHAR(180) NOT NULL,
    "contentType" VARCHAR(100) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "status" "SubmissionFileStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
    "sha256" VARCHAR(64),
    "scannedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AssignmentSubmissionFile_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AssignmentSubmissionFile_sizeBytes_check" CHECK ("sizeBytes" > 0)
);

CREATE UNIQUE INDEX "AssignmentSubmissionVersion_submissionId_version_key"
ON "AssignmentSubmissionVersion"("submissionId", "version");
CREATE INDEX "AssignmentSubmissionVersion_submissionId_submittedAt_version_idx"
ON "AssignmentSubmissionVersion"("submissionId", "submittedAt", "version");
CREATE UNIQUE INDEX "AssignmentSubmissionFile_storageKey_key"
ON "AssignmentSubmissionFile"("storageKey");
CREATE INDEX "AssignmentSubmissionFile_versionId_status_idx"
ON "AssignmentSubmissionFile"("versionId", "status");

ALTER TABLE "AssignmentSubmissionVersion"
ADD CONSTRAINT "AssignmentSubmissionVersion_submissionId_fkey"
FOREIGN KEY ("submissionId") REFERENCES "AssignmentSubmission"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AssignmentSubmissionFile"
ADD CONSTRAINT "AssignmentSubmissionFile_versionId_fkey"
FOREIGN KEY ("versionId") REFERENCES "AssignmentSubmissionVersion"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
