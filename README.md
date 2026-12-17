# Ram Tuition Centre

Web application for the tuition centre's academic activities, student progress, schedules, attendance, assignments, staff administration and fee collection. It implements SRS v1.1.

Everything lives in [`frontend/`](frontend/). It contains the React app (Vite) and the API (Express), which Vercel runs as one serverless function at `/api/*`.

## Run locally

```bash
cd frontend
npm install
npm run seed:demo   # optional: 8 weeks of demo data (password Demo@1234)
npm run dev         # http://localhost:5173 serves the app and the API
```

Without `DATABASE_URL`, local development uses an embedded PostgreSQL (PGlite) stored in `frontend/.data/`. Delete that folder to start fresh.

Demo accounts: `director@demo.rtc`, `priya@demo.rtc` (teacher), `aditi@demo.rtc` (student).

On a fresh database with no demo data, a director account is created automatically. Its temporary password is printed in the server log, unless `DIRECTOR_PASSWORD` is set. See [`frontend/.env.example`](frontend/.env.example).

```bash
npm test            # business rules + all 9 SRS acceptance scenarios + security checks
```

## Deploy (Vercel)

1. Project root directory: `frontend`.
2. Set `DATABASE_URL` to a PostgreSQL database (Neon, Supabase, Vercel Postgres…). **The API refuses to run in production without it**, so data is never written to an ephemeral disk.
3. Optional: set `DIRECTOR_EMAIL` and `DIRECTOR_PASSWORD` for the first director account. Otherwise read the temporary password from the function log.
4. Tables are created automatically in their own `rtc` schema on first request.

Lost director access: `DATABASE_URL=... node scripts/create-director.js you@example.com`.

## Security

- Passwords are hashed with scrypt and per-user salts. Temporary passwords are shown once, and users must change them at first sign-in.
- Sessions are stored server-side in an `HttpOnly`, `Secure`, `SameSite=Strict` cookie. Only a hash of the token is stored. Every state-changing request needs a per-session CSRF token and a same-origin `Origin`.
- Sign-in is rate-limited: 5 failures per account or 30 per IP in 15 minutes. Error messages don't reveal whether an account exists.
- Every request is authorized on the server:
  - Staff are limited to their active class-board-subject mappings.
  - Students can only reach their own records, because identity comes from the session and never from a URL or ID.
- Deactivating an account revokes its sessions immediately.
- Uploads must be on an allow-list (PDF, DOCX, PNG, JPEG, WebP) and match their magic bytes. Files are limited to 3 MB, checked for access on every download, and served as attachments in a sandbox.
- Database constraints enforce integrity, for example unique attendance per student per session and unique fee records per student per month.
- An audit trail records every change.
- Strict CSP, HSTS, `nosniff` and frame-deny headers are set.

## Decisions taken where the SRS asked for confirmation

These are easy to change. Each one is isolated in [`api/_lib/logic.js`](frontend/api/_lib/logic.js) or the matching route.

| Topic | Implemented as |
|---|---|
| Daily attendance | Present if present in any session that day; Absent only if all sessions that day are absent; otherwise Pending |
| Attendance lock | The assigned teacher can mark and correct today's attendance only (Asia/Kolkata date). Past dates are read-only for everyone |
| Grades | Suggested from marks (A+ ≥ 90, A ≥ 75, B ≥ 60, C ≥ 50, D below); the teacher can override |
| Red flag | Latest graded test per subject is strictly below 50% |
| Improvement | This month's total obtained ÷ total maximum compared with the previous scored month |
| Assignments | 4 per class-subject per month are expected and shown as progress (not a hard limit) |
| Discontinuation | Effective date = first day off the rosters. Later months are set to ₹0 (records kept). The director may enter an adjusted amount for the current month. Excess receipts show as credit |
| Advance | Recorded separately and never counted as monthly collection |
| Notices | The director can post to anyone. Staff can post to staff or to their own classes. Students see notices for everyone, all students, or their own class |
| Staff pay | Effective-dated pay and working-day history. Payments are recorded per month. No automatic deductions |
| Staff access | Based on current mappings only |
| Password reset | Director-issued temporary password (no email service required) |
