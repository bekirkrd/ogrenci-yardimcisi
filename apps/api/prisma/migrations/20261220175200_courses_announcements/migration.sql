CREATE TYPE "CourseEnrollmentStatus" AS ENUM ('ACTIVE', 'DROPPED');
CREATE TYPE "AnnouncementAudience" AS ENUM ('ALL_STUDENTS', 'ENROLLED_STUDENTS', 'REPRESENTATIVES');
CREATE TYPE "AnnouncementStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

CREATE TABLE "Course" (
    "id" TEXT NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(1000),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Course_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CourseEnrollment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "status" "CourseEnrollmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "enrolledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "droppedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CourseEnrollment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Announcement" (
    "id" TEXT NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "content" VARCHAR(10000) NOT NULL,
    "audience" "AnnouncementAudience" NOT NULL,
    "courseId" TEXT,
    "status" "AnnouncementStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Announcement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AnnouncementRead" (
    "userId" TEXT NOT NULL,
    "announcementId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AnnouncementRead_pkey" PRIMARY KEY ("userId", "announcementId")
);

CREATE UNIQUE INDEX "Course_code_key" ON "Course"("code");
CREATE INDEX "Course_active_title_id_idx" ON "Course"("active", "title", "id");
CREATE INDEX "Course_active_createdAt_id_idx" ON "Course"("active", "createdAt", "id");
CREATE UNIQUE INDEX "CourseEnrollment_userId_courseId_key" ON "CourseEnrollment"("userId", "courseId");
CREATE INDEX "CourseEnrollment_userId_status_createdAt_courseId_idx" ON "CourseEnrollment"("userId", "status", "createdAt", "courseId");
CREATE INDEX "CourseEnrollment_courseId_status_userId_idx" ON "CourseEnrollment"("courseId", "status", "userId");
CREATE INDEX "Announcement_status_publishedAt_id_idx" ON "Announcement"("status", "publishedAt", "id");
CREATE INDEX "Announcement_courseId_status_publishedAt_id_idx" ON "Announcement"("courseId", "status", "publishedAt", "id");
CREATE INDEX "Announcement_audience_status_publishedAt_id_idx" ON "Announcement"("audience", "status", "publishedAt", "id");
CREATE INDEX "AnnouncementRead_userId_archivedAt_readAt_announcementId_idx" ON "AnnouncementRead"("userId", "archivedAt", "readAt", "announcementId");
CREATE INDEX "AnnouncementRead_announcementId_userId_idx" ON "AnnouncementRead"("announcementId", "userId");

ALTER TABLE "CourseEnrollment"
ADD CONSTRAINT "CourseEnrollment_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CourseEnrollment"
ADD CONSTRAINT "CourseEnrollment_courseId_fkey"
FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Announcement"
ADD CONSTRAINT "Announcement_courseId_fkey"
FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Announcement"
ADD CONSTRAINT "Announcement_authorId_fkey"
FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AnnouncementRead"
ADD CONSTRAINT "AnnouncementRead_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AnnouncementRead"
ADD CONSTRAINT "AnnouncementRead_announcementId_fkey"
FOREIGN KEY ("announcementId") REFERENCES "Announcement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
