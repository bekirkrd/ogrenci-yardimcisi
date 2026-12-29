export type Course = {
  id: string;
  code: string;
  title: string;
  description: string | null;
  active: boolean;
  createdAt: string;
};

export type CoursePage = {
  items: Course[];
  nextCursor: string | null;
};

export type CourseAssignment = {
  id: string;
  title: string;
  description: string | null;
  status: AssignmentStatus;
  publishedAt: string | null;
  dueAt: string | null;
  createdAt: string;
  course: Pick<Course, 'id' | 'code' | 'title'>;
  studentStatus: StudentAssignmentStatus;
  submission: AssignmentSubmissionSummary | null;
};

export type CourseAssignmentPage = {
  items: CourseAssignment[];
  nextCursor: string | null;
};

export type AssignmentStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export type StudentAssignmentStatus =
  'UPCOMING' | 'SUBMITTED' | 'OVERDUE' | 'GRADED';

export type AssignmentSubmissionSummary = {
  id: string;
  submittedAt: string;
  grade: number | null;
  feedback: string | null;
  gradedAt: string | null;
  version?: number;
  content?: string;
  versions?: AssignmentSubmissionVersion[];
};

export type SubmissionVersionStatus =
  'UPLOADING' | 'SCANNING' | 'READY' | 'REJECTED';

export type SubmissionFileStatus = 'PENDING_UPLOAD' | 'AVAILABLE' | 'REJECTED';

export type AssignmentSubmissionFile = {
  id: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  status: SubmissionFileStatus;
};

export type AssignmentSubmissionVersion = {
  id: string;
  version: number;
  description: string | null;
  status: SubmissionVersionStatus;
  submittedAt: string;
  files: AssignmentSubmissionFile[];
};

export type SubmissionVersionPage = {
  items: AssignmentSubmissionVersion[];
  nextCursor: string | null;
};

export type SubmissionFileUploadPolicy = {
  maxFileSizeBytes: number;
  maxFiles: number;
  allowedTypes: Array<{ extension: string; contentType: string }>;
};

export type PresignedSubmissionUpload = {
  url: string;
  fields: Record<string, string>;
  expiresAt: string;
};

export type SubmissionUploadIntent = {
  receiptId: string;
  version: number;
  submittedAt: string;
  status: SubmissionVersionStatus;
  files: Array<
    Pick<
      AssignmentSubmissionFile,
      'id' | 'originalName' | 'contentType' | 'sizeBytes'
    > & { upload: PresignedSubmissionUpload }
  >;
};

export type SubmissionReceipt = {
  receiptId: string;
  version: number;
  submittedAt: string;
  status: 'READY';
};

export type Assignment = {
  id: string;
  title: string;
  description: string | null;
  status: AssignmentStatus;
  publishedAt: string | null;
  dueAt: string | null;
  createdAt: string;
  updatedAt?: string;
  course: Pick<Course, 'id' | 'code' | 'title'>;
};

export type StudentAssignment = Assignment & {
  studentStatus: StudentAssignmentStatus;
  submission: AssignmentSubmissionSummary | null;
  fileUploadPolicy?: SubmissionFileUploadPolicy;
};

export type AssignmentPage = {
  items: Assignment[];
  nextCursor: string | null;
};

export type StudentAssignmentPage = {
  items: StudentAssignment[];
  nextCursor: string | null;
};

export type AdminAssignmentSubmission = {
  id: string;
  assignmentId: string;
  studentId: string;
  content: string;
  submittedAt: string;
  version: number;
  grade: number | null;
  feedback: string | null;
  gradedAt: string | null;
  student: { id: string; displayName: string | null; email: string };
  versions: AssignmentSubmissionVersion[];
};

export type AssignmentSubmissionPage = {
  items: AdminAssignmentSubmission[];
  nextCursor: string | null;
};

export type AnnouncementAudience =
  'ALL_STUDENTS' | 'ENROLLED_STUDENTS' | 'REPRESENTATIVES';

export type AnnouncementStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export type Announcement = {
  id: string;
  title: string;
  content: string;
  audience: AnnouncementAudience;
  status: AnnouncementStatus;
  publishedAt: string | null;
  createdAt: string;
  course: Pick<Course, 'id' | 'code' | 'title'> | null;
  readAt?: string | null;
  archivedAt?: string | null;
  author?: { id: string; displayName: string | null; email: string } | null;
};

export type AnnouncementPage = {
  items: Announcement[];
  nextCursor: string | null;
};

export function formatAcademicDate(value: string | null): string {
  if (!value) {
    return 'Yayın zamanı belirtilmedi';
  }

  return new Intl.DateTimeFormat('tr-TR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}
