# SVP Analytics Backend — Deployment & Operations Guide

---

## Quick Reference

| Command | When to use |
| :--- | :--- |
| `npm install` | After cloning, or after adding a new package |
| `npm ci` | CI/CD deploys — installs exact versions from `package-lock.json`; fails if lock file is out of sync |
| `npm run setup` | **First time only** — interactive wizard that creates `.env`, applies schema, generates Prisma Client, and seeds |
| `npm run dev` | Start local dev server with hot-reload |
| `npm start` | Start production server (used by CI/CD) |
| `npm run apply-sql` | Apply any pending versioned SQL files from `migrations/` to the database (idempotent) |
| `npx prisma generate` | Regenerate Prisma Client from `prisma/schema.prisma` |
| `npx prisma studio` | Open browser-based DB inspector at `localhost:5555` |
| `npm run swagger` | Regenerate `swagger_output.json` after editing route annotations |
| `npm run seed-admins-chapters` | Seed initial admin accounts and chapter data (run once after first deploy) |
| `npm run seed-dummy-data` | Seed fake/demo data for local development and testing (**local only** — never run in production) |

---

## 1. Schema Architecture: SQL-Authoritative

The database schema is defined entirely in **hand-written SQL files**. Prisma is used only as a **type-safe query client** — it does not manage migrations or schema changes.

### Why?

The schema uses PostgreSQL features that Prisma cannot generate:

| Feature | Example | Prisma support |
| :--- | :--- | :--- |
| Extensions | `CREATE EXTENSION pgcrypto` | ❌ |
| Trigger functions | `update_modified_column()` | ❌ |
| `BEFORE UPDATE` triggers | Auto-update `modified_at` on every table | ❌ |
| `CHECK` constraints | `chk_partner_dates`, `chk_appointment_times`, etc. | ❌ |
| `GENERATED ALWAYS AS (STORED)` | `appointments.duration_minutes` | ❌ |

### The Two Layers

| Layer | File(s) | Role |
| :--- | :--- | :--- |
| **SQL files** (source of truth) | `migrations/db-schema-v1.0.sql`, `migrations/db-schema-v1.1.sql`, … | Define everything — tables, triggers, constraints, extensions, indexes |
| **Prisma schema** (query layer) | `prisma/schema.prisma` | Mirrors the SQL structure so the app gets type-safe ORM queries |

### How Versioning Works

`npm run apply-sql` reads all `migrations/db-schema-vX.Y.sql` files, sorts by version, and applies any that haven't been run yet. It tracks applied versions in a lightweight `_schema_versions` table:

```sql
_schema_versions
├── version    VARCHAR(50) PK   -- e.g. 'v1.0', 'v1.1'
├── filename   VARCHAR(200)     -- the SQL file that was applied
└── applied_at TIMESTAMPTZ      -- when it was applied
```

This is idempotent — if nothing is new, the script exits immediately with no changes.

### Keeping Prisma in Sync

`prisma/schema.prisma` is a **hand-maintained mirror** of the SQL schema. Prisma does not read the SQL files — it reads `schema.prisma`, and from that generates the Prisma Client your app code uses. If `schema.prisma` falls out of step with the database, the generated client will be wrong.

#### What drift looks like

Say you add a `phone_number` column in a `migrations/` SQL file and apply it. The column exists in the database, but you forget to add it to `schema.prisma` and regenerate. Result:

- The Prisma Client has no knowledge of `phone_number`
- App code that reads or writes it will either error at runtime or silently return `undefined`
- TypeScript won't catch it — the generated types don't include the field

#### The rule

Whenever you change a file in `migrations/`, **also update `prisma/schema.prisma`** to match, then regenerate the client:

```bash
npx prisma generate    # re-reads prisma/schema.prisma and regenerates the client
```

Always commit the SQL migration file and `prisma/schema.prisma` **together in the same commit** so the repo stays consistent for everyone.

#### Tools to catch drift

```bash
npx prisma validate
```
Checks that `schema.prisma` is syntactically valid and internally consistent. Run this after editing it to catch typos.

```bash
npx prisma db pull --print
```
Introspects the live database and prints what `schema.prisma` would look like if generated from the DB — without modifying any files. Compare the output against your actual `schema.prisma`: any column or table that appears in the output but not in your file means you have drift. Update `schema.prisma` and run `npx prisma generate` to fix it.

---

## 2. Local Development Setup

> **Audience:** Developers cloning the repo for the first time.

The interactive setup wizard handles everything:

```bash
npm install
npm run setup
```

`setup` walks you through:
1. Creates your `.env` file (backs up any existing one)
2. Collects database credentials and builds `DATABASE_URL`
3. Prints the SQL commands to create your local PostgreSQL database and user
4. Applies all versioned SQL files (`npm run apply-sql`)
5. Generates the Prisma Client (`npx prisma generate`)
6. Optionally seeds admin accounts and chapters
7. Optionally seeds dummy/demo data for local development (`npm run seed-dummy-data`)

Then start developing:
```bash
npm run dev
```

### Manual Setup (if you prefer)

> **Note:** The target database must already exist and be **empty (no tables)**. If tables already exist, `apply-sql` will fail because the SQL files use `CREATE TABLE` (not `CREATE TABLE IF NOT EXISTS`). Use a freshly created database or drop and recreate your existing one first.

```bash
npm install
cp .env.example .env                # edit with your local DB credentials
npm run apply-sql                   # apply all migrations/ SQL files
npx prisma generate                 # generate Prisma Client from prisma/schema.prisma
npm run seed-admins-chapters        # seed initial admin accounts and chapters (optional)
npm run seed-dummy-data             # seed fake data for local testing (optional)
npm run dev
```

---

## 3. Local Development Workflows

### Day-to-Day Development (No Schema Changes)

Just run `npm run dev`. Nothing else needed.

### Experimenting with Schema Locally

For quick experiments, run raw SQL directly in psql or pgAdmin — your local DB reflects changes immediately. No special tooling needed.

When you're ready to finalize a change, write it as a versioned SQL file (see Section 6 below).

### Resetting Your Local Database

```bash
# In psql or pgAdmin:
DROP DATABASE svp_analytics;
CREATE DATABASE svp_analytics OWNER svp_user;

# Then re-apply everything:
npm run apply-sql
npx prisma generate
npm run seed-admins-chapters
```

---

## 4. Production Environment Variables

Set these in your hosting provider dashboard (Render, Railway, AWS, etc.) — **not** in a `.env` file:

```env
NODE_ENV=production
PORT=4001

# Append ?sslmode=require for cloud DBs (Neon, Supabase, AWS RDS)
DATABASE_URL="postgresql://<USER>:<PASSWORD>@<HOST>:<PORT>/<DB_NAME>?sslmode=require"

JWT_SECRET="your-long-secure-random-jwt-secret-key"
JWT_EXPIRES_IN="7d"

CORS_ORIGIN="https://your-frontend-domain.com"

# SMTP (optional — only needed for password-reset emails)
SMTP_HOST="smtp.mailtrap.io"
SMTP_PORT=587
SMTP_USER="your-smtp-user"
SMTP_PASS="your-smtp-password"
SMTP_FROM="SVP Analytics <noreply@svp-analytics.org>"
```

---

## 5. CI/CD Pipeline

Every push to the production branch triggers this sequence automatically:

```bash
npm ci                     # install exact locked dependencies
npm run apply-sql          # apply any pending SQL schema files (idempotent)
npx prisma generate        # regenerate Prisma Client
npm start                  # start the server
```

This is idempotent — if there are no new SQL files, `apply-sql` exits cleanly in seconds and causes no disruption.

> **Note:** `setup.js` is never used in production. It is a local-only interactive wizard.

---

## 6. Production Workflows

These are the scenarios a production-managing developer encounters.

---

### A. First Production Deploy (Empty Database)

**1. Provision the database** on your cloud provider (Neon, Supabase, AWS RDS, etc.).

**2. Set environment variables** in your hosting dashboard (see Section 4).

**3. Ensure SQL files are committed.** At minimum, `migrations/db-schema-v1.0.sql` and `migrations/db-schema-v1.1.sql` must be in the repo before the first push.

**4. Push to production branch.** CI/CD runs:
```bash
npm ci
npm run apply-sql          # creates _schema_versions table, applies v1.0 then v1.1
npx prisma generate
npm start
```

**5. Seed production data** (once, via your platform's shell console or SSH):
```bash
npm run seed-admins-chapters
```

---

### B. Deploying a Schema Change

When you need to add a column, table, constraint, or any structural DB change:

```bash
# 1. Create a new versioned SQL file
#    Use the next version number
touch migrations/db-schema-v1.2.sql

# 2. Write your SQL (additive — ALTER TABLE, CREATE TABLE, etc.)
#    Wrap in BEGIN/COMMIT as the existing files do

# 3. Update prisma/schema.prisma to match the new structure

# 4. Test locally
npm run apply-sql          # applies only v1.2 (v1.0 and v1.1 are already recorded)
npx prisma generate        # regenerates the client with new types

# 5. Commit and push
git add migrations/ prisma/schema.prisma
git commit -m "feat(db): v1.2 — add partner phone column"
git push
```

CI/CD runs `npm run apply-sql`, which detects the new v1.2 file and applies only that SQL to production. All previously applied versions are skipped.

---

### C. Deploying a Code-Only Change

If nothing in the schema changed — just commit and push normally:

```bash
git add .
git commit -m "feat: your change"
git push
```

`apply-sql` will find no new SQL files and exit cleanly. No manual steps needed.

---

### D. Regenerating Swagger Docs

Run locally whenever you add or modify route annotations:

```bash
npm run swagger
# Output: swagger_output.json — commit this file

git add swagger_output.json
git commit -m "docs: regenerate swagger spec"
git push
```

The live Swagger UI is available at `/api/docs` once the server is running.