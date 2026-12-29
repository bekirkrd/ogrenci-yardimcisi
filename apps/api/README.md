# API

NestJS REST API with Prisma/PostgreSQL persistence and Redis-backed auth
rate limits.

## Run and validate

Run commands from the workspace root:

```powershell
pnpm --filter api start:dev
pnpm --filter api lint
pnpm --filter api typecheck
pnpm --filter api test
pnpm --filter api test:e2e
pnpm --filter api test:integration
pnpm --filter api build
```

The API listens on port `3001` by default. Liveness and readiness endpoints
are `/health/live` and `/health/ready`.

## Student profile and dashboard

All `/student/*` routes use the authenticated cookie session. Profile and
notification-preference routes operate only on the current session's user;
student dashboard and todo routes additionally require the `STUDENT` role.
Profile data is minimized to an optional display name and the account email.
Changing an email address only updates the account after a short-lived,
single-use confirmation token is verified. Requesting the change also requires
the current password; confirmation revokes active sessions and invalidates
outstanding password-reset tokens. Confirmation tokens are hashed in the
database and delivery is queued through the encrypted email outbox.

| Method  | Route                                   | Purpose                                                                                            |
| ------- | --------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `GET`   | `/student/profile`                      | Read the current user's profile.                                                                   |
| `PATCH` | `/student/profile`                      | Update the optional display name.                                                                  |
| `POST`  | `/student/profile/email-change`         | Request verification of a new email address.                                                       |
| `POST`  | `/student/profile/email-change/confirm` | Confirm a one-time email-change token.                                                             |
| `GET`   | `/student/dashboard`                    | Read the current student's dashboard summary, enrolled courses, and targeted recent announcements. |
| `GET`   | `/student/todos?cursor=&limit=`         | Read personal tasks; page size defaults to 20 and is capped at 100.                                |
| `POST`  | `/student/todos`                        | Create a personal task.                                                                            |
| `PATCH` | `/student/todos/:id`                    | Update or complete a task owned by the current student.                                            |
| `GET`   | `/student/notification-preferences`     | Read opt-in email preferences.                                                                     |
| `PATCH` | `/student/notification-preferences`     | Update one or more email preferences.                                                              |

The dashboard does not invent production records or counts. The calendar
summary uses the student's own upcoming tasks.

## Courses and announcements

| Method           | Route                                                                               | Purpose                                                                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`            | `/courses?search=&sort=&direction=&cursor=&limit=`                                  | List only the current student's active course registrations.                                                                             |
| `GET`            | `/courses/catalog?...`                                                              | Search and page through active courses not yet registered by the student.                                                                |
| `GET`            | `/courses/:id`                                                                      | Read course details only when the student has an active registration.                                                                    |
| `GET`            | `/courses/:id/assignments?search=&sort=&direction=&cursor=&limit=`                  | List published assignments for an actively registered student; results are cursor-paginated and drafts/scheduled assignments are hidden. |
| `POST`           | `/courses/:id/enrollment`                                                           | Register the current student in an active course.                                                                                        |
| `DELETE`         | `/courses/:id/enrollment`                                                           | Mark the current registration dropped; the row is retained.                                                                              |
| `GET`            | `/announcements?search=&courseId=&includeArchived=&sort=&direction=&cursor=&limit=` | List published announcements visible to the current student or representative.                                                           |
| `GET`            | `/announcements/:id`                                                                | Read a published announcement after audience authorization.                                                                              |
| `POST`           | `/announcements/:id/read`                                                           | Record the current user's read state.                                                                                                    |
| `POST`           | `/announcements/:id/archive`                                                        | Archive a visible announcement for the current user.                                                                                     |
| `POST`           | `/announcements/:id/unarchive`                                                      | Restore a visible announcement from the current user's archive.                                                                          |
| `GET/POST/PATCH` | `/admin/courses` and `/admin/courses/:id`                                           | MFA-protected administrator course management; courses are deactivated, not deleted.                                                     |
| `GET/POST/PATCH` | `/admin/announcements` and `/admin/announcements/:id`                               | MFA-protected administrator announcement management.                                                                                     |

Course and announcement lists use allowlisted sort fields and cursor pagination
(default 20, maximum 100). A course-targeted announcement is visible only to
students with an active registration in that course; global student notices
and representative notices have separate audiences. Read/archive state is
per user. Admin changes are recorded in the audit log without storing message
content there. Announcement content is plain text and the web client renders
it as text, never as executable HTML.

Assignments are course-linked and use cursor pagination. Administrators can
create, publish, edit, archive, and grade assignments. Students can submit
text and private files before the deadline; every update creates a retained
version and receipt. No placeholder assignments are created.

## Assignment file delivery (FAZ 08)

The browser uploads directly to a private S3-compatible bucket using a
five-minute presigned POST; file bytes never pass through the API. The API
checks the declared name, extension, MIME type and size before signing, then
checks stored metadata and streams each object to ClamAV. A version and all its
files remain unavailable for download until every file passes both signature
validation and malware scanning. Download links are attachment-only, expire
after 60 seconds, and are issued only after checking the student's ownership
or the administrator's role. Rejected objects are retained in quarantine and
are never served.

The allowlist is PDF, PNG, JPEG and plain text. Defaults are 20 MiB per file
and five files per version; `ASSIGNMENT_MAX_FILE_SIZE_BYTES` and
`ASSIGNMENT_MAX_FILES` can lower these values. The API hard-caps them at the
same defaults. Existing text submissions are backfilled as version one by
the additive FAZ 08 migration.

Configure these values through the runtime secret manager or protected local
environment profile; `.env.example` contains placeholders only:

| Variable                                   | Purpose                                                                          |
| ------------------------------------------ | -------------------------------------------------------------------------------- |
| `S3_ENDPOINT`                              | Optional S3-compatible HTTPS endpoint; HTTP is accepted only outside production. |
| `S3_REGION`                                | S3 signing region; defaults to `us-east-1`.                                      |
| `S3_BUCKET`                                | Private bucket used for assignment files.                                        |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Restricted storage credentials; never use public-read or account-wide keys.      |
| `S3_FORCE_PATH_STYLE`                      | Set to `true` for compatible local S3 services such as MinIO.                    |
| `CLAMAV_HOST`, `CLAMAV_PORT`               | Private network address of the ClamAV daemon; port defaults to `3310`.           |
| `ASSIGNMENT_MAX_FILE_SIZE_BYTES`           | Per-file limit, at most `20971520`.                                              |
| `ASSIGNMENT_MAX_FILES`                     | Per-version count, at most `5`.                                                  |

Provision the bucket as private, enable default server-side encryption, deny
public ACLs/policies, and configure bucket CORS for the exact web origin with
`POST` and the required form headers. Keep the S3 and ClamAV endpoints on a
private network; do not expose the ClamAV TCP port publicly. Production startup
fails closed when storage or scanner configuration is missing.

| Method | Route                                                                                    | Purpose                                                               |
| ------ | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `POST` | `/student/assignments/:id/submissions/files`                                             | Create a version and receive short-lived direct-upload forms.         |
| `POST` | `/student/assignments/:id/submissions/versions/:version/complete`                        | Verify stored objects and scan them before marking the receipt ready. |
| `GET`  | `/student/assignments/:id/submission-versions?cursor=&limit=`                            | Read the current student's paginated version history.                 |
| `GET`  | `/student/assignments/:id/submissions/versions/:version/files/:fileId/download`          | Get a short-lived URL for an available file owned by the student.     |
| `GET`  | `/admin/assignments/:id/submissions/:studentId/versions?cursor=&limit=`                  | Read a student's paginated version history as an administrator.       |
| `GET`  | `/admin/assignments/:id/submissions/:studentId/versions/:version/files/:fileId/download` | Get a short-lived URL for an available file as an administrator.      |

## Runtime configuration

Provide settings through the deployment platform's environment/secret
injection. Never put real values in source control, command-line arguments, or
logs.

| Variable                     | Purpose                                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`               | PostgreSQL connection used by Prisma.                                                                                                                  |
| `REDIS_URL`                  | Redis connection for shared auth rate limits; required in production.                                                                                  |
| `APP_WEB_ORIGINS`            | Comma-separated exact browser origins allowed by credentialed CORS and CSRF checks.                                                                    |
| `APP_WEB_ORIGIN`             | Web origin used when generating verification and password-reset links.                                                                                 |
| `AUTH_ENCRYPTION_KEY`        | 32-byte AES key encoded as 64 hexadecimal characters, used for MFA and encrypted mail outbox data. Keep stable; plan re-encryption before rotating it. |
| `SMTP_HOST`                  | SMTP server used by the outbox worker.                                                                                                                 |
| `SMTP_PORT`                  | SMTP port; defaults to `587`.                                                                                                                          |
| `SMTP_SECURE`                | Set to `true` when SMTP uses implicit TLS.                                                                                                             |
| `SMTP_FROM`                  | Sender address for auth messages.                                                                                                                      |
| `SMTP_USER`, `SMTP_PASSWORD` | Optional SMTP authentication credentials.                                                                                                              |
| `PORT`                       | API listening port; defaults to `3001`.                                                                                                                |

Production startup requires the web origins, Redis, encryption key, and SMTP
host/sender configuration. The web application also needs
`NEXT_PUBLIC_API_URL`, configured to the HTTPS API URL in production.
The API uses a bounded in-memory rate-limit fallback only outside production;
production requests fail closed if Redis cannot enforce a limit.

## Privileged account provisioning

Public registration always assigns the `STUDENT` role. Create a first
administrator or a representative with the one-time operator command below;
it reads `AUTH_PROVISION_EMAIL`, `AUTH_PROVISION_PASSWORD`, and
`AUTH_PROVISION_ROLE` from the process environment, never from command-line
arguments. Supply these values using an approved secret manager or equivalent
ephemeral environment injection:

```powershell
pnpm --filter api auth:provision-user
```

The password must be 12–128 characters. The first administrator can be
created only when no administrator exists; a representative can be created
only after an administrator exists. `AUTH_PROVISION_ROLE` accepts only
`ADMIN` or `REPRESENTATIVE`. Provisioned accounts are marked verified and
active, but staff access is restricted to MFA enrollment until MFA is enabled.
The command does not print the email or password.

## Database migrations

Migrations are additive and must be reviewed and backed up before deployment.
Apply them only as an explicit deployment operation after confirming the
target database:

```powershell
pnpm --filter api exec prisma migrate deploy
```

This command is not part of development startup or the test suite.
The FAZ 05 migration adds profile fields, opt-in notification preferences,
personal tasks, and the email-change token purpose. The FAZ 06 migrations add
courses, retained student enrollment state, announcements, per-user
read/archive state, and the minimal course-linked assignment model. These
migrations are additive and do not delete, truncate, or rewrite existing rows.
The FAZ 08 migration adds submission version/file metadata and backfills
existing text submissions without deleting their original content.

## Real-service integration checks

For local development, Compose provides Mailpit on loopback-only ports:
`127.0.0.1:1025` for SMTP and `127.0.0.1:8025` for its web UI. Mailpit does not
deliver mail externally and needs no SMTP credentials. Start only that service
with `docker compose up -d mailpit`.

Run `test:integration` after configuring PostgreSQL, Redis, and SMTP settings
through process environment, a secret manager, or a protected local env profile.
For this Windows workspace, the profile is outside the repository at
`%LOCALAPPDATA%\ogrenci-yardimcisi\dev\api.env`; set `DOTENV_CONFIG_PATH` to
that file. Values are not printed. Set `RUN_SERVICE_INTEGRATION_TESTS=1` in the
process environment to opt in. The test checks the applied auth migration and
tables with read-only PostgreSQL queries, uses a unique Redis counter that
expires after 60 seconds, and verifies SMTP connectivity without sending a
message. It checks applied authentication, student, academic, and assignment
migrations and tables. It does not delete database rows or Redis keys.

```powershell
$env:DOTENV_CONFIG_PATH = Join-Path $env:LOCALAPPDATA 'ogrenci-yardimcisi\dev\api.env'
$env:RUN_SERVICE_INTEGRATION_TESTS = '1'
pnpm --filter api test:integration
Remove-Item Env:RUN_SERVICE_INTEGRATION_TESTS
Remove-Item Env:DOTENV_CONFIG_PATH
```
