import { Prisma } from '@prisma/client';

type Db = Pick<Prisma.TransactionClient, '$queryRaw'>;
type Row = {
  id: string;
  code: string;
  students: number;
  assignments: number;
  expected: number;
  submitted: number;
  late: number;
  overdue: number;
};
export function summarize({
  code,
  students,
  assignments,
  expected,
  submitted,
  late,
  overdue,
}: Row) {
  const hidden = students > 0 && students < 5;
  return {
    code,
    assignments,
    hidden,
    expected: hidden ? null : expected,
    submitted: hidden ? null : submitted,
    late: hidden ? null : late,
    overdue: hidden ? null : overdue,
    rate:
      !hidden && expected
        ? Math.round((1000 * submitted) / expected) / 10
        : null,
  };
}
// Aggregate enrollments and assignments independently. No student x assignment grid.
export async function courses(db: Db, limit: number, cursor?: string) {
  const rows = await db.$queryRaw<Row[]>`
 WITH page AS MATERIALIZED (
 SELECT id,code FROM "Course" WHERE active
 ${cursor ? Prisma.sql`AND id > ${cursor}` : Prisma.empty}
 ORDER BY id LIMIT ${limit + 1}
 ), learners AS MATERIALIZED (
 SELECT e."courseId",e."userId" FROM page p JOIN "CourseEnrollment" e ON e."courseId"=p.id
 JOIN "User" u ON u.id=e."userId"
 WHERE e.status='ACTIVE' AND u.role='STUDENT' AND u.status='ACTIVE'
 ), tasks AS MATERIALIZED (
 SELECT a.id,a."courseId",a."dueAt" FROM page p JOIN "Assignment" a ON a."courseId"=p.id
 WHERE a.status='PUBLISHED' AND a."publishedAt" <= (now() AT TIME ZONE 'UTC')
 ), first_ready AS (
 SELECT t."courseId",t."dueAt",s.id,min(v."submittedAt") AS submitted
 FROM tasks t JOIN "AssignmentSubmission" s ON s."assignmentId"=t.id
 JOIN learners l ON l."courseId"=t."courseId" AND l."userId"=s."studentId"
 JOIN "AssignmentSubmissionVersion" v ON v."submissionId"=s.id AND v.status='READY'
 GROUP BY t."courseId",t."dueAt",s.id
 ), totals AS (
 SELECT "courseId",count(*) AS done,count(*) FILTER(WHERE submitted>"dueAt") AS late,
 count(*) FILTER(WHERE "dueAt"<(now() AT TIME ZONE 'UTC')) AS expired_done FROM first_ready GROUP BY 1
 )
 SELECT p.id,p.code,coalesce(l.n,0)::int AS students,coalesce(t.n,0)::int AS assignments,
 coalesce(l.n*t.n,0)::float8 AS expected,coalesce(r.done,0)::float8 AS submitted,
 coalesce(r.late,0)::float8 AS late,(coalesce(t.expired*l.n,0)-coalesce(r.expired_done,0))::float8 AS overdue
 FROM page p LEFT JOIN (SELECT "courseId",count(*) n FROM learners GROUP BY 1) l ON l."courseId"=p.id
 LEFT JOIN (SELECT "courseId",count(*) n,count(*) FILTER(WHERE "dueAt"<(now() AT TIME ZONE 'UTC')) expired FROM tasks GROUP BY 1) t ON t."courseId"=p.id
 LEFT JOIN totals r ON r."courseId"=p.id ORDER BY p.id`;
  return {
    items: rows.slice(0, limit).map(summarize),
    nextCursor: rows.length > limit ? rows[limit - 1].id : null,
  };
}

export async function overview(db: Db) {
  const [data] = await db.$queryRaw<
    {
      students: number;
      courses: number;
      open: number;
      waiting: number;
      closed: number;
      satisfaction: number | null;
      firstReplyMinutes: number | null;
      pending: number;
      reviewing: number;
      resolved: number;
      rejected: number;
    }[]
  >`
 SELECT (SELECT count(*)::int FROM "User" WHERE role='STUDENT' AND status='ACTIVE') AS students,
 (SELECT count(*)::int FROM "Course" WHERE active) AS courses,t.*,f.*,
 (SELECT CASE WHEN count(*)>=5 THEN round(avg(minutes),1)::float8 END FROM (
 SELECT EXTRACT(EPOCH FROM (min(m."createdAt")-s."createdAt"))/60 AS minutes
 FROM "SupportTicket" s JOIN "Message" m ON m."ticketId"=s.id AND m."senderId"<>s."studentId"
 WHERE s."createdAt">=(now() AT TIME ZONE 'UTC')-interval '30 days'
 GROUP BY s.id) replies) AS "firstReplyMinutes"
 FROM (SELECT count(*) FILTER(WHERE status='OPEN')::int AS open,
 count(*) FILTER(WHERE status='OPEN' AND "agentId" IS NULL)::int AS waiting,
 count(*) FILTER(WHERE status='CLOSED')::int AS closed,
 CASE WHEN count(rating)>=5 THEN round(avg(rating),1)::float8 END AS satisfaction FROM "SupportTicket") t
 CROSS JOIN (SELECT count(*) FILTER(WHERE status='NEW')::int AS pending,
 count(*) FILTER(WHERE status='REVIEWING')::int AS reviewing,
 count(*) FILTER(WHERE status='RESOLVED')::int AS resolved,
 count(*) FILTER(WHERE status='REJECTED')::int AS rejected FROM "Feedback") f`;
  return data;
}

function csvCell(value: string | number | null) {
  const text = String(value ?? '').replace(/[\r\n\t]/gu, ' ');
  return (
    '"' +
    (/^[\s\u200B]*[=+@-]/u.test(text) ? "'" : '') +
    text.replaceAll('"', '""') +
    '"'
  );
}
export async function buildCsv(db: Db) {
  const lines = [
    'Ders;Ödev;Beklenen;Teslim;Geç teslim;Süresi geçmiş eksik;Oran (%);Gizli',
  ];
  let cursor: string | undefined;
  do {
    const result = await courses(db, 100, cursor);
    for (const item of result.items) {
      lines.push(
        [
          item.code,
          item.assignments,
          item.expected,
          item.submitted,
          item.late,
          item.overdue,
          item.rate,
          item.hidden ? 'Evet' : 'Hayır',
        ]
          .map(csvCell)
          .join(';'),
      );
    }
    cursor = result.nextCursor ?? undefined;
    if (cursor && lines.length > 10000) throw Error('REPORT_LIMIT');
  } while (cursor);
  return '\uFEFF' + lines.join('\r\n');
}
