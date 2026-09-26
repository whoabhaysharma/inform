#!/usr/bin/env node
/**
 * Restore a Firestore backup produced by firestore-backup.mjs.
 *
 * SAFETY: dry-run by default. Nothing is written unless --apply is passed, and
 * even then this only ever creates or overwrites documents — it never deletes.
 *
 * Usage:
 *   node firestore-restore.mjs <backup.json>            # dry run, prints a plan
 *   node firestore-restore.mjs <backup.json> --apply    # actually write
 *
 * Document field values are replayed as the raw Firestore REST representation,
 * so timestamps, arrays, nested maps, integers and booleans come back exactly
 * as they were. Server-generated fields (createTime/updateTime) are not
 * restorable and are intentionally dropped.
 */

import fs from 'node:fs/promises';

let TOKEN = process.env.FIRESTORE_TOKEN;
if (!TOKEN && process.env.FIRESTORE_BASE) {
  // Emulator: the literal string "owner" is the Admin SDK bypass token.
  TOKEN = 'owner';
} else if (!TOKEN) {
  const store = JSON.parse(
    await fs.readFile(
      `${process.env.HOME}/.config/configstore/firebase-tools.json`,
      'utf8'
    )
  );
  TOKEN = store.tokens?.access_token;
}

if (!TOKEN) {
  console.error('No Firebase CLI access token. Run `firebase login` first.');
  process.exit(1);
}

const [file, ...flags] = process.argv.slice(2);
const apply = flags.includes('--apply');

if (!file) {
  console.error('Usage: node firestore-restore.mjs <backup.json> [--apply]');
  process.exit(1);
}

const backup = JSON.parse(await fs.readFile(file, 'utf8'));
if (backup._meta?.format !== 'firestore-rest-raw') {
  console.error(`Unexpected backup format: ${backup._meta?.format}`);
  process.exit(1);
}

const PROJECT = backup._meta.project;
const DATABASE = backup._meta.database || '(default)';
const BASE =
  process.env.FIRESTORE_BASE ||
  `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${DATABASE}/documents`;

console.log(`Backup:  ${file}`);
console.log(`Project: ${PROJECT}`);
console.log(`Taken:   ${backup._meta.takenAt}`);
console.log(`Mode:    ${apply ? 'APPLY (writes)' : 'DRY RUN (no writes)'}\n`);

async function writeDoc(docPath, fields) {
  const url = new URL(`${BASE}/${docPath}`);
  const mask = Object.keys(fields);
  if (mask.length === 0) return { skipped: true };
  for (const m of mask) url.searchParams.append('updateMask.fieldPaths', m);

  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });

  if (!res.ok) {
    return { error: `${res.status} ${await res.text()}` };
  }
  return { ok: true };
}

let written = 0;
let skipped = 0;
const failures = [];

for (const [collection, docs] of Object.entries(backup.collections)) {
  console.log(`${collection}: ${docs.length} document(s)`);

  for (const doc of docs) {
    if (!apply) {
      skipped += 1;
      continue;
    }
    const result = await writeDoc(doc.path, doc.fields);
    if (result.ok) written += 1;
    else if (result.skipped) skipped += 1;
    else {
      failures.push({ path: doc.path, error: result.error });
    }
  }

  if (apply && failures.length === 0) {
    console.log(`  ✓ restored ${docs.length}`);
  } else if (apply) {
    console.log(`  ✗ ${failures.length} failure(s) so far, stopping`);
    break;
  }
}

if (!apply) {
  console.log(`\nDry run complete. ${skipped} document(s) would be written.`);
  console.log('Re-run with --apply to perform the restore.');
} else {
  console.log(`\nRestored ${written} document(s), skipped ${skipped}.`);
  if (failures.length) {
    console.log(`\n${failures.length} failure(s):`);
    for (const f of failures.slice(0, 10)) {
      console.log(`  ${f.path}: ${f.error.slice(0, 200)}`);
    }
    process.exit(1);
  }
}
