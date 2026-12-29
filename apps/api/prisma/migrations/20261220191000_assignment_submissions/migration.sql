CREATE TABLE "AssignmentSubmission" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "content" VARCHAR(10000) NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "grade" DECIMAL(5,2),
    "feedback" VARCHAR(5000),
    "gradedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AssignmentSubmission_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AssignmentSubmission_grade_range_check"
        CHECK ("grade" IS NULL OR ("grade" >= 0 AND "grade" <= 100))
);

CREATE UNIQUE INDEX "AssignmentSubmission_assignmentId_studentId_key"
ON "AssignmentSubmission"("assignmentId", "studentId");
CREATE INDEX "AssignmentSubmission_studentId_submittedAt_id_idx"
ON "AssignmentSubmission"("studentId", "submittedAt", "id");
CREATE INDEX "AssignmentSubmission_assignmentId_gradedAt_submittedAt_id_idx"
ON "AssignmentSubmission"("assignmentId", "gradedAt", "submittedAt", "id");

ALTER TABLE "AssignmentSubmission"
ADD CONSTRAINT "AssignmentSubmission_assignmentId_fkey"
FOREIGN KEY ("assignmentId") REFERENCES "Assignment"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AssignmentSubmission"
ADD CONSTRAINT "AssignmentSubmission_studentId_fkey"
FOREIGN KEY ("studentId") REFERENCES "User"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
