#!/usr/bin/env node
// scripts/apply-sql.js — Versioned SQL schema runner
// Run with:  npm run apply-sql
// ─────────────────────────────────────────────────────────────────────────────
//
// Reads all  migrations/db-schema-*.sql  files, sorts them by version (vX.Y),
// and applies any that haven't been applied yet.  Tracks state in a
// lightweight  _schema_versions  table.
//
// Idempotent — safe to run on every deploy.  If nothing is new it exits
// immediately with no changes.
//
// Usage:
//   npm run apply-sql              (uses DATABASE_URL from .env / environment)
//   DATABASE_URL="..." npm run apply-sql
//
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const fs   = require('fs');
const path = require('path');
const pg   = require('pg');

// ── Paths ────────────────────────────────────────────────────────────────────

const ROOT       = path.resolve(__dirname, '..');
const SCHEMA_DIR = path.join(ROOT, 'migrations');

// ── Helpers ──────────────────────────────────────────────────────────────────

function dim(msg)    { return `\x1b[2m${msg}\x1b[0m`; }
function bold(msg)   { return `\x1b[1m${msg}\x1b[0m`; }
function green(msg)  { return `\x1b[32m${msg}\x1b[0m`; }
function yellow(msg) { return `\x1b[33m${msg}\x1b[0m`; }
function red(msg)    { return `\x1b[31m${msg}\x1b[0m`; }

function print(msg = '') { process.stdout.write(msg + '\n'); }

/**
 * Extracts the version string from a filename like "db-schema-v1.0.sql"
 * Returns null if the filename doesn't match the expected pattern.
 */
function extractVersion(filename) {
  const match = filename.match(/^db-schema-v(\d+\.\d+).*\.sql$/);
  return match ? match[1] : null;
}

/**
 * Compares two version strings like "1.0" and "1.1".
 * Returns negative if a < b, positive if a > b, 0 if equal.
 */
function compareVersions(a, b) {
  const [aMajor, aMinor] = a.split('.').map(Number);
  const [bMajor, bMinor] = b.split('.').map(Number);
  if (aMajor !== bMajor) return aMajor - bMajor;
  return aMinor - bMinor;
}

/**
 * Discovers all versioned SQL files in the schema/ directory.
 * Returns them sorted by version, earliest first.
 */
function discoverSqlFiles() {
  if (!fs.existsSync(SCHEMA_DIR)) {
    print(red(`  ✖ Migrations directory not found: ${SCHEMA_DIR}`));
    process.exit(1);
  }

  const entries = fs.readdirSync(SCHEMA_DIR)
    .filter((f) => f.endsWith('.sql'))
    .map((filename) => {
      const version = extractVersion(filename);
      return version ? { filename, version, path: path.join(SCHEMA_DIR, filename) } : null;
    })
    .filter(Boolean);

  entries.sort((a, b) => compareVersions(a.version, b.version));
  return entries;
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  // ── 1.  Resolve DATABASE_URL ───────────────────────────────────────────────

  // Load .env if present (won't overwrite existing env vars)
  try { require('dotenv').config({ path: path.join(ROOT, '.env') }); } catch { /* dotenv optional */ }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    print(red('  ✖ DATABASE_URL is not set.'));
    print(dim('  Set it in your .env file or pass it as an environment variable.'));
    process.exit(1);
  }

  // Parse user/db name for human-readable error messages
  let dbUser = '', dbName = '';
  try { const u = new URL(databaseUrl); dbUser = u.username; dbName = u.pathname.slice(1); } catch { /* ignore */ }

  // ── 2.  Discover SQL files ─────────────────────────────────────────────────

  const sqlFiles = discoverSqlFiles();

  if (sqlFiles.length === 0) {
    print(yellow('  ⚠  No versioned SQL files found in migrations/.'));
    print(dim('  Expected files like: db-schema-v1.0.sql, db-schema-v1.1.sql'));
    process.exit(0);
  }

  // ── 3.  Connect to database ────────────────────────────────────────────────

  const client = new pg.Client({ connectionString: databaseUrl });

  try {
    await client.connect();
  } catch (err) {
    print(red('  ✖ Failed to connect to database.'));
    print('');
    if (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND') {
      print('  PostgreSQL is not reachable. Is it running? Check DB_HOST / DB_PORT in .env');
    } else if (err.code === '3D000') {
      print(`  Database "${dbName}" does not exist.`);
      print(dim(`  Run:  CREATE DATABASE ${dbName};`));
    } else if (err.code === '28P01') {
      print(`  Wrong password for user "${dbUser}". Check DB_PASSWORD in .env`);
    } else if (err.code === '28000') {
      print(`  User "${dbUser}" does not exist.`);
      print(dim(`  Run:  CREATE USER ${dbUser} WITH PASSWORD '...';`));
    } else if (err.code === '42501') {
      print(`  User "${dbUser}" lacks privileges on "${dbName}".`);
      print(dim(`  Run:  GRANT ALL PRIVILEGES ON DATABASE ${dbName} TO ${dbUser};`));
    } else {
      print(dim(`  ${err.message}`));
    }
    process.exit(1);
  }

  // ── 4.  Pre-flight: detect foreign database ───────────────────────────────

  const { rows: svCheck } = await client.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_schema_versions'`
  );
  if (svCheck.length === 0) {
    // No tracking table — check if the DB already has unrelated tables
    const { rows: foreignTables } = await client.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' LIMIT 10`
    );
    if (foreignTables.length > 0) {
      print(red('  ✖ This database already has tables but is not managed by this tool.'));
      print('  Existing tables found:');
      foreignTables.forEach((r) => print(yellow(`    · ${r.table_name}`)));
      print('');
      print(dim('  Point DATABASE_URL at an empty database or one previously set up with this tool.'));
      await client.end();
      process.exit(1);
    }
  }

  // ── 5.  Ensure _schema_versions table exists ─────────────────────────────

  await client.query(`
    CREATE TABLE IF NOT EXISTS _schema_versions (
      version     VARCHAR(50) PRIMARY KEY,
      filename    VARCHAR(200) NOT NULL,
      applied_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL
    );
  `);

  // ── 6.  Determine which versions have already been applied ─────────────────

  const { rows: appliedRows } = await client.query(
    'SELECT version FROM _schema_versions ORDER BY version'
  );
  const appliedSet = new Set(appliedRows.map((r) => r.version));

  const pending = sqlFiles.filter((f) => !appliedSet.has(f.version));

  if (pending.length === 0) {
    print(green('  ✔ Database schema is up to date — nothing to apply.'));
    await client.end();
    return;
  }

  print();
  print(bold('  Applying SQL schema files'));
  print(dim(`  ${pending.length} pending, ${appliedSet.size} already applied`));
  print();

  // ── 7.  Apply each pending file in its own transaction ─────────────────────

  for (const file of pending) {
    const sql = fs.readFileSync(file.path, 'utf8');

    print(`  → v${file.version}  ${dim(file.filename)}`);

    try {
      // Each SQL file already wraps itself in BEGIN/COMMIT.
      // We strip those and manage the transaction ourselves so we can
      // record the version inside the same transaction.
      const stripped = sql
        .replace(/^\s*BEGIN\s*;\s*/i, '')
        .replace(/\s*COMMIT\s*;\s*$/i, '');

      await client.query('BEGIN');
      await client.query(stripped);
      await client.query(
        'INSERT INTO _schema_versions (version, filename) VALUES ($1, $2)',
        [file.version, file.filename]
      );
      await client.query('COMMIT');

      print(green(`    ✔ Applied`));
    } catch (err) {
      await client.query('ROLLBACK');
      print(red(`    ✖ Failed — rolled back`));
      if (err.code?.startsWith('42')) {
        print(red(`      SQL error in ${file.filename} — this is a schema file problem, not a connection issue.`));
      }
      print(red(`      ${err.message}`));
      await client.end();
      process.exit(1);
    }
  }

  await client.end();

  print();
  print(green(`  ✔ All ${pending.length} version(s) applied successfully.`));
  print();
}

main().catch((err) => {
  process.stderr.write(`\n  apply-sql failed: ${err.message}\n`);
  process.exit(1);
});
