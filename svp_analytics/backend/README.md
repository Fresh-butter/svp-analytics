# SVP Analytics — Backend API

REST API for the **SVP Partner Engagement Dashboard** — tracks partners, investees, groups, appointments, and partner-scoped dashboards for SVP chapters.

- **Runtime:** Node.js 18+ / Express
- **Database:** PostgreSQL 12+ (Prisma ORM with `pg` adapter)
- **Docs:** Swagger UI at `/api/docs`
- **Auth:** JWT (Bearer token)

---

## Quick Start

```bash
npm install
npm run setup          # interactive wizard — creates .env, applies schema, seeds data
npm run dev            # start dev server with hot-reload
```

For manual setup, CI/CD pipelines, production deployment, and schema change workflows, see:

> 📖 **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** — the full deployment and operations guide.

---

## Quick Reference

| Command | When to use |
| :--- | :--- |
| `npm install` | After cloning, or after adding a new package |
| `npm run setup` | **First time only** — interactive wizard |
| `npm run dev` | Start local dev server with hot-reload |
| `npm start` | Start production server |
| `npm run apply-sql` | Apply pending versioned SQL files from `migrations/` |
| `npx prisma generate` | Regenerate Prisma Client from `prisma/schema.prisma` |
| `npm run swagger` | Regenerate Swagger spec after editing route annotations |
| `npm run seed-admins-chapters` | Seed initial admin accounts and chapter data |
| `npm run seed-dummy-data` | Seed fake/demo data for local development (**never in production**) |

---

## Project Structure

```
backend/
├── package.json                  Dependencies + npm scripts
├── swagger.js                    Swagger spec generator
├── swagger_output.json           Generated Swagger/OpenAPI output
├── .env.example                  Environment variable template
│
├── prisma/
│   └── schema.prisma             Prisma schema (mirrors SQL — type-safe query layer)
│
├── migrations/
│   ├── db-schema-v1.0.sql        Base schema
│   ├── db-schema-v1.1.sql        Recurring appointments
│   ├── db-schema-v1.2.sql        Attendance metadata
│   ├── db-schema-v1.3.sql        Partner login linkage
│   ├── db-schema-v1.4.sql        Appointment name columns
│   └── db-schema-v1.5.sql        User active/deactivation support
│
├── docs/
│   ├── DEPLOYMENT.md             Deployment & operations guide
│   └── SWAGGER_TESTING_GUIDE.md  API validation plan
│
├── scripts/
│   ├── setup.js                  Interactive setup wizard (local dev only)
│   ├── apply-sql.js              Idempotent versioned SQL runner
│   ├── seed-admin-chapters.js    Seeds chapters + admin users
│   └── seed-dummy-data.js        Seeds dummy data + partner login accounts
│
└── src/                          Application source
    ├── index.js                  Express app entry point
    ├── config/                   Environment config + DB connections
    ├── controllers/              Request → service → response
    ├── routes/                   Route definitions (with Swagger JSDoc)
    ├── repositories/             All DB queries via Prisma
    ├── services/                 Business logic
    ├── middleware/               Auth + error handling
    ├── jobs/                     Background cron jobs
    └── utils/                    Shared helpers
```

---

## Environment Variables

```bash
cp .env.example .env    # then edit .env
```

Or use the setup wizard (`npm run setup`) which generates `.env` interactively.

See [.env.example](.env.example) for all available variables. For production environment variables, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#4-production-environment-variables).

---

## API

All endpoints are prefixed with `/api`. Full interactive docs at `/api/docs` (Swagger UI).

| Resource | Base Path |
|:---|:---|
| Auth | `/api/auth` |
| Chapters | `/api/chapters` |
| Partners | `/api/partners` |
| Investees | `/api/investees` |
| Groups | `/api/groups` |
| Appointments | `/api/appointments` |
| Recurring Appointments | `/api/recurring-appointments` |
| Lookups | `/api/group-types`, `/api/appointment-types` |

---

## Seeded Test Accounts

After running `npm run setup` (or `npm run seed-admins-chapters`), admin accounts are created from `scripts/seed-admin-chapters.js`.

After `npm run seed-dummy-data`, all non-admin entities are populated with realistic dummy data, including partner login accounts (default password: `partner123`).

---

## Related Documentation

- **Deployment & Operations:** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- **API Testing Guide:** [docs/SWAGGER_TESTING_GUIDE.md](docs/SWAGGER_TESTING_GUIDE.md)
- **Root Overview:** [../../README.md](../../README.md)
- **Frontend:** [../frontend/README.md](../frontend/README.md)
