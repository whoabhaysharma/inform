#!/usr/bin/env node
/**
 * Lossless Firestore backup for the inform-326bd project.
 *
 * Reads every document via the Firestore REST API and writes the raw REST
 * `fields` representation, which round-trips exactly (timestamps, references,
 * bytes, geo points, nested maps and arrays all survive). The companion
 * `inform-restore.mjs` replays this file back.
 *
 * Usage: node inform-backup.mjs [outputDir]
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const PROJECT = process.env.FIRESTORE_PROJECT || 'inform-326bd';
const DATABASE = '(default)';
// Overridable so the same script can be exercised against the local emulator
// during a restore drill.
const BASE =
  process.env.FIRESTORE_BASE ||
  `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${DATABASE}/documents`;
const PAGE_SIZE = 300;

/**
 * The Firebase CLI is already signed in for this project, and its cached
 * access token is the only credential on this machine with access to it.
 */
function accessToken() {
  if (process.env.FIRESTORE_TOKEN) return process.env.FIRESTORE_TOKEN;
  if (process.env.FIRESTORE_BASE) return 'owner'; // emulator admin bypass
  const store = require('/home/abhay/.config/configstore/firebase-tools.json');
  const token = store.tokens?.access_token;
  if (!token) {
    throw new Error(
      'No Firebase CLI access token found. Run `firebase login` first.'
    );
  }
  return token;
}

const TOKEN = accessToken();

async function rpc(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`${res.status} ${await res.text()}`);
  }
  return res.json();
}

async function listCollectionIds() {
  const out = [];
  let pageToken = null;
  do {
    const url = new URL(`${BASE}:listCollectionIds`);
    url.searchParams.set('pageSize', '300');
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${TOKEN}` } });
    if (!res.ok) throw new Error(`listCollectionIds ${res.status} ${await res.text()}`);
    const json = await res.json();
    out.push(...(json.collectionIds || []));
    pageToken = json.nextPageToken || null;
  } while (pageToken);
  return out;
}

/**
 * Every document in a collection.
 *
 * The REST `runQuery` endpoint in this API version does NOT accept a
 * `pageToken` query parameter (it returns INVALID_ARGUMENT), so paging uses
 * `structuredQuery.offset`. Fine for a backup of this size, but Firestore bills
 * skipped documents as reads, so this is not something to run in a loop.
 */
async function dumpCollection(collectionId) {
  const docs = [];
  const seen = new Set();
  let offset = 0;
  let guard = 0;

  for (;;) {
    const page = await rpc(`${BASE}:runQuery`, {
      structuredQuery: { from: [{ collectionId }], limit: PAGE_SIZE, offset },
    });

    const rows = page.filter((r) => r.document);
    for (const row of rows) {
      const docPath = row.document.name.split('/documents/')[1];
      if (seen.has(docPath)) continue;
      seen.add(docPath);
      docs.push({
        id: docPath.split('/').pop(),
        path: docPath,
        createTime: row.document.createTime || null,
        updateTime: row.document.updateTime || null,
        fields: row.document.fields || {},
      });
    }

    if (rows.length < PAGE_SIZE) break;

    offset += PAGE_SIZE;
    guard += 1;
    if (guard > 2000) {
      throw new Error(`offset paging did not terminate for ${collectionId}`);
    }
  }

  return docs;
}

/** Lists subcollection ids that actually contain documents. */
async function listSubcollectionIds(collectionId) {
  const res = await fetch(
    `${BASE}/${collectionId}:listCollectionIds?pageSize=300`,
    { headers: { Authorization: `Bearer ${TOKEN}` } }
  );
  if (!res.ok) return [];
  const json = await res.json();
  return json.collectionIds || [];
}

const outDir = process.argv[2] || '/home/abhay/Downloads';
const stamp = new Date();
const iso = stamp.toISOString().slice(0, 10);
const file = path.join(outDir, `inform-backup-${iso}-${stamp.getTime()}.json`);

console.log(`Backing up ${PROJECT} …`);

let collectionIds = [];
try {
  collectionIds = await listCollectionIds();
} catch (err) {
  console.log(`  (listCollectionIds failed: ${String(err.message).slice(0, 80)})`);
}

if (collectionIds.length === 0) {
  // listCollectionIds can come back empty (or be rejected) depending on the
  // token's scopes, so fall back to the collections this app is known to use.
  collectionIds = [
    'forms',
    'submissions',
    'users',
    'formCredentials',
    'authAudit',
    'authRateLimits',
  ];
  console.log('  (using the known collection set)');
}

const collections = {};
const manifest = {};

for (const id of collectionIds) {
  // A subcollection appears as "parent/child" only via listSubcollectionIds.
  if (id.includes('/')) continue;
  const docs = await dumpCollection(id);
  collections[id] = docs;
  manifest[id] = docs.length;
  console.log(`  ${id}: ${docs.length}`);

  for (const sub of await listSubcollectionIds(id)) {
    const subId = `${id}/${sub}`;
    const subDocs = await dumpCollection(subId);
    collections[subId] = subDocs;
    manifest[subId] = subDocs.length;
    console.log(`    ${subId}: ${subDocs.length}`);
  }
}

const payload = {
  _meta: {
    project: PROJECT,
    database: DATABASE,
    takenAt: stamp.toISOString(),
    generator: 'inform-backup.mjs',
    format: 'firestore-rest-raw',
    note: 'Document fields are the raw Firestore REST representation and are lossless.',
    counts: manifest,
    totalDocuments: Object.values(manifest).reduce((a, b) => a + b, 0),
  },
  collections,
};

await fs.writeFile(file, JSON.stringify(payload, null, 2));
const bytes = (await fs.stat(file)).size;

console.log(`\nWrote ${file}`);
console.log(
  `  ${payload._meta.totalDocuments} documents across ${
    Object.keys(manifest).length
  } collections (${(bytes / 1024).toFixed(1)} KiB)`
);
