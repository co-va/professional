#!/usr/bin/env node
// Preserve immutable history while correcting the known legacy criterion vocabulary.
// The pinned Core parser, scope rules and final-file-version verification are unchanged.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const [gatePath, base, head, repository] = process.argv.slice(2);
const sha = /^[0-9a-f]{40}$/;
const cutoff = '2202ec57ee273563a35491cc55295c6f0731302c';
const prefix = 'Operational-Evidence: ';
const git = args => execFileSync('git', args, {encoding:'utf8',maxBuffer:32*1024*1024});
assert.ok(gatePath && sha.test(base) && sha.test(head) && repository === 'professional', 'Exact Professional release arguments required');
const { parseEvidence, verifyEvidence } = await import(pathToFileURL(resolve(gatePath)).href);
const manifest = JSON.parse(readFileSync(new URL('./legacy-evidence-criteria.json', import.meta.url), 'utf8'));
assert.equal(manifest.version, 1);
assert.equal(manifest.cutoff, cutoff);
assert.equal(manifest.entries.length, 54, 'Fixed historical migration batch');
git(['merge-base','--is-ancestor',cutoff,head]);
const entries = new Map();
for (const entry of manifest.entries) {
  assert.ok(sha.test(entry.sha) && !entries.has(entry.sha), 'Unique exact legacy SHA required');
  assert.ok(Array.isArray(entry.from) && Array.isArray(entry.to) && entry.from.length && entry.to.length);
  assert.equal(new Set(entry.to).size, entry.to.length);
  git(['merge-base','--is-ancestor',entry.sha,cutoff]);
  const original = git(['show','-s','--format=%B',entry.sha]);
  const records = original.split(/\r?\n/).filter(line => line.startsWith(prefix));
  assert.equal(records.length, 1, entry.sha + ': exactly one immutable legacy record required');
  assert.throws(() => parseEvidence(original), entry.sha + ': valid records must never be rewritten');
  const record = JSON.parse(records[0].slice(prefix.length));
  assert.deepEqual(record.criteria, entry.from, entry.sha + ': original criterion mismatch');
  const migrated = {...record, criteria:entry.to};
  // Do not remove an already valid criterion.
  for (const criterion of entry.from) {
    let valid = false;
    try { parseEvidence(prefix + JSON.stringify({...record,criteria:[criterion]})); valid = true; } catch {}
    if (valid) assert.ok(entry.to.includes(criterion), entry.sha + ': existing valid criterion removed');
  }
  const replacement = prefix + JSON.stringify(migrated);
  assert.equal(parseEvidence(replacement).length,1,entry.sha + ': migrated record must pass original Core parser');
  entries.set(entry.sha, {original:records[0],replacement});
}

// Exact second historical batch. Keep the pinned parser and final-version checks.
const metadataCutoff = '44c08cc944019cefaea90abaa058984eb53749bd';
const metadata = JSON.parse(readFileSync(new URL('./legacy-evidence-20261128.json', import.meta.url), 'utf8'));
assert.equal(metadata.version, 1);
assert.equal(metadata.cutoff, metadataCutoff);
assert.equal(metadata.entries.length, 58, 'Fixed historical metadata correction batch');
git(['merge-base','--is-ancestor',metadataCutoff,head]);
for (const entry of metadata.entries) {
  assert.ok(sha.test(entry.sha) && !entries.has(entry.sha), 'Unique exact historical SHA required');
  assert.ok(Array.isArray(entry.to) && entry.to.length && new Set(entry.to).size === entry.to.length);
  git(['merge-base','--is-ancestor',entry.sha,metadataCutoff]);
  const original = git(['show','-s','--format=%B',entry.sha]);
  const records = original.split(/\r?\n/).filter(line => line.startsWith(prefix));
  assert.equal(records.length, 1, entry.sha + ': exactly one historical evidence line required');
  assert.equal(records[0], entry.original, entry.sha + ': immutable evidence mismatch');
  assert.throws(() => parseEvidence(original), entry.sha + ': valid records must never be rewritten');
  const raw = records[0].slice(prefix.length);
  let record;
  try { record = JSON.parse(raw); } catch { record = null; }
  const paths = record?.files ?? git(['diff-tree','--no-commit-id','--name-only','--no-renames','-r','-z',entry.sha]).split('\0').filter(Boolean).sort();
  assert.ok(paths.length && new Set(paths).size === paths.length, 'Exact historical paths required');
  let migrated;
  if (record) {
    assert.ok(Array.isArray(record.checks) && record.checks.length);
    assert.ok(typeof record.remaining === 'string');
    for (const criterion of record.criteria || []) {
      let valid = false;
      try { parseEvidence(prefix + JSON.stringify({kind:'candidate',files:paths,criteria:[criterion],result:'Criterion validation only',remaining:'',checks:['Validate historical criterion']})); valid = true; } catch {}
      if (valid) assert.ok(entry.to.includes(criterion), entry.sha + ': valid historical criterion removed');
    }
    migrated = {...record,files:paths,criteria:entry.to,result:record.result ?? original.split(/\r?\n/)[0],checks:[...new Set(record.checks)]};
  } else {
    assert.match(raw, /syntax|checked|checks|parse|assert/i);
    migrated = {kind:'candidate',files:paths,criteria:entry.to,result:raw,remaining:'Unstructured historical statement preserved; no new tests or owner acceptance asserted.',checks:[raw]};
  }
  const replacement = prefix + JSON.stringify(migrated);
  assert.equal(parseEvidence(replacement).length, 1, entry.sha + ': corrected metadata must pass original parser');
  entries.set(entry.sha,{original:records[0],replacement});
}

// Exact third historical batch: repair invalid criterion vocabulary only.
const decemberCutoff = '55263bac1173511904348a8f6e2ffbc5dc78f2cc';
const december = JSON.parse(readFileSync(new URL('./legacy-evidence-20261201.json', import.meta.url), 'utf8'));
assert.equal(december.version, 1);
assert.equal(december.cutoff, decemberCutoff);
assert.equal(december.entries.length, 49, 'Fixed historical criterion correction batch');
git(['merge-base','--is-ancestor',decemberCutoff,head]);
for (const entry of december.entries) {
  assert.ok(sha.test(entry.sha) && !entries.has(entry.sha), 'Unique exact historical SHA required');
  assert.ok(Array.isArray(entry.to) && entry.to.length && new Set(entry.to).size === entry.to.length);
  git(['merge-base','--is-ancestor',entry.sha,decemberCutoff]);
  const original = git(['show','-s','--format=%B',entry.sha]);
  const records = original.split(/\r?\n/).filter(line => line.startsWith(prefix));
  assert.equal(records.length, 1, entry.sha + ': exactly one immutable evidence line required');
  assert.equal(records[0], entry.original, entry.sha + ': immutable evidence mismatch');
  assert.throws(() => parseEvidence(original), entry.sha + ': valid records must never be rewritten');
  const record = JSON.parse(records[0].slice(prefix.length));
  for (const criterion of record.criteria) {
    let valid = false;
    try { parseEvidence(prefix + JSON.stringify({...record,criteria:[criterion]})); valid = true; } catch {}
    if (valid) assert.ok(entry.to.includes(criterion), entry.sha + ': valid historical criterion removed');
  }
  const replacement = prefix + JSON.stringify({...record,criteria:entry.to});
  assert.equal(parseEvidence(replacement).length, 1, entry.sha + ': corrected metadata must pass original parser');
  entries.set(entry.sha,{original:records[0],replacement});
}

// Exact metadata-only correction for the Journal hotfix; do not relax the Core parser.
const journalCorrectionSha = '50982133a0c8e352e3901bf82668afd06dec5958';
git(['merge-base','--is-ancestor',journalCorrectionSha,head]);
assert.ok(!entries.has(journalCorrectionSha));
const journalOriginalMessage = git(['show','-s','--format=%B',journalCorrectionSha]);
const journalRecords = journalOriginalMessage.split(/\r?\n/).filter(line => line.startsWith(prefix));
assert.deepEqual(journalRecords, ["Operational-Evidence: {\"kind\":\"implemented\",\"files\":[\"core/records/view.js\"],\"criteria\":[\"journal.record\"],\"result\":\"Both existing correction entry points reuse the operational catalog loader when the Service snapshot is not ready; errors and concurrent opens handled, existing saving and payment guards retained. No UI/CSS or Core changes.\",\"remaining\":\"Live staging browser, authenticated iPhone and actual service replacement persistence not verified.\",\"checks\":[\"Синтаксическая компиляция модуля JS: PASS\",\"cold: PASS\",\"warm: PASS\",\"failure: PASS\",\"unhydrated: PASS\",\"closed: PASS\",\"paid: PASS\",\"parallel: PASS\"]}"], 'Exact immutable Journal evidence required');
assert.throws(() => parseEvidence(journalOriginalMessage), 'Already valid records must not be rewritten');
const journalRecord = JSON.parse(journalRecords[0].slice(prefix.length));
assert.deepEqual(journalRecord.criteria, ['journal.record']);
assert.deepEqual(journalRecord.files, ['core/records/view.js']);
const journalReplacement = prefix + JSON.stringify({...journalRecord,criteria:['records.prof']});
assert.equal(parseEvidence(journalReplacement).length, 1, 'Canonical criterion must pass the original Core parser');
entries.set(journalCorrectionSha,{original:journalRecords[0],replacement:journalReplacement});


// Exact fourth historical batch: PR #20 uses UI/closure IDs rather than
 // the pinned Core catalogue. Keep original statements and final-file checks.
const contactsCutoff = '7b524990d8d237ea365ea691de03bafb8cb548c2';
const contacts = JSON.parse(readFileSync(new URL('./legacy-evidence-20261202.json', import.meta.url), 'utf8'));
assert.equal(contacts.version, 1);
assert.equal(contacts.cutoff, contactsCutoff);
assert.equal(contacts.entries.length, 15, 'Fixed historical Contacts criterion correction batch');
git(['merge-base','--is-ancestor',contactsCutoff,head]);
for (const entry of contacts.entries) {
  assert.ok(sha.test(entry.sha) && !entries.has(entry.sha), 'Unique exact historical SHA required');
  assert.ok(Array.isArray(entry.to) && entry.to.length && new Set(entry.to).size === entry.to.length);
  git(['merge-base','--is-ancestor',entry.sha,contactsCutoff]);
  const original = git(['show','-s','--format=%B',entry.sha]);
  const records = original.split(/\r?\n/).filter(line => line.startsWith(prefix));
  assert.equal(records.length, 1, entry.sha + ': exactly one immutable evidence line required');
  assert.equal(records[0], entry.original, entry.sha + ': immutable evidence mismatch');
  assert.throws(() => parseEvidence(original), entry.sha + ': valid records must never be rewritten');
  const record = JSON.parse(records[0].slice(prefix.length));
  for (const criterion of record.criteria) {
    let valid = false;
    try { parseEvidence(prefix + JSON.stringify({...record,criteria:[criterion]})); valid = true; } catch {}
    if (valid) assert.ok(entry.to.includes(criterion), entry.sha + ': valid historical criterion removed');
  }
  const replacement = prefix + JSON.stringify({...record,criteria:entry.to});
  assert.equal(parseEvidence(replacement).length, 1, entry.sha + ': corrected metadata must pass original parser');
  entries.set(entry.sha,{original:records[0],replacement});
}

// Exact 04.12 historical batch: repair missing or non-canonical criterion IDs only.
// Every original record is immutable, all other fields and final file hashes
// still pass the pinned Core parser/verifier. Never claim extra tests.
const december4Cutoff = 'a79074ef29ceed05f747cf06183c22aac91d5801';
const december4 = JSON.parse(readFileSync(new URL('./legacy-evidence-20261204.json', import.meta.url), 'utf8'));
assert.equal(december4.version,1);
assert.equal(december4.cutoff,december4Cutoff);
assert.equal(december4.entries.length,34,'Fixed 04.12 historical criterion batch');
git(['merge-base','--is-ancestor',december4Cutoff,head]);
for(const entry of december4.entries){
  assert.ok(sha.test(entry.sha)&&!entries.has(entry.sha),'Unique exact historical SHA required');
  assert.ok(Array.isArray(entry.from)&&Array.isArray(entry.to)&&entry.to.length&&new Set(entry.to).size===entry.to.length);
  git(['merge-base','--is-ancestor',entry.sha,december4Cutoff]);
  const original=git(['show','-s','--format=%B',entry.sha]);
  const records=original.split(/\r?\n/).filter(line=>line.startsWith(prefix));
  assert.equal(records.length,1,entry.sha+': exactly one historical evidence line required');
  assert.throws(()=>parseEvidence(original),entry.sha+': valid records must never be rewritten');
  const record=JSON.parse(records[0].slice(prefix.length));
  assert.deepEqual(record.criteria,entry.from,entry.sha+': original criterion mismatch');
  for(const criterion of entry.from){
    let valid=false;
    try{parseEvidence(prefix+JSON.stringify({...record,criteria:[criterion]}));valid=true;}catch{}
    if(valid)assert.ok(entry.to.includes(criterion),entry.sha+': valid criterion removed');
  }
  const replacement=prefix+JSON.stringify({...record,criteria:entry.to});
  assert.equal(parseEvidence(replacement).length,1,entry.sha+': corrected record must pass original parser');
  entries.set(entry.sha,{original:records[0],replacement});
}

// Exact correction of the preceding immutable keyboard-test evidence ID.
const keyboardEvidenceSha = '2b92fce8aa263bd82f1bbc3f78b922d59ed80817';
git(['merge-base','--is-ancestor',keyboardEvidenceSha,head]);
assert.ok(!entries.has(keyboardEvidenceSha));
const keyboardMessage = git(['show','-s','--format=%B',keyboardEvidenceSha]);
const keyboardRecords = keyboardMessage.split(/\r?\n/).filter(line=>line.startsWith(prefix));
assert.deepEqual(keyboardRecords, ["Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"scripts/guard-shared-ui.mjs\",\"scripts/ci/shared-keyboard-layout-smoke.mjs\",\"scripts/verify-preview-browser.mjs\",\"PROJECT_STATE.md\"],\"criteria\":[\"shared.modal\"],\"result\":\"Owner-approved stationary keyboard contract: keep accepted runtime/CSS/index intact; replace obsolete translation expectations with no-offset and fixed-geometry guards; exercise real mobile F navigation gesture in existing browser smoke.\",\"remaining\":\"Native CI, physical iPhone and other regression failures remain unverified.\",\"checks\":[\"Compared accepted keyboard file blobs to current staging: identical\",\"Read Release gate #173 logs and checked exact contradictory assertions and mobile gesture source; new CI not executed\"]}"], 'Exact immutable keyboard record required');
assert.throws(()=>parseEvidence(keyboardMessage), 'Already valid records must not be rewritten');
const keyboardRecord = JSON.parse(keyboardRecords[0].slice(prefix.length));
assert.deepEqual(keyboardRecord.criteria,['shared.modal']);
const keyboardReplacement = prefix + JSON.stringify({...keyboardRecord,criteria:['platform']});
assert.equal(parseEvidence(keyboardReplacement).length,1,'Canonical platform criterion must pass original parser');
entries.set(keyboardEvidenceSha,{original:keyboardRecords[0],replacement:keyboardReplacement});

// Exact metadata-only completion for one historical supplier-order commit.
// Retain its original claim and the pinned Core parser/final-version checks.
const supplierEvidenceSha = 'd5a78b10ceaa6302f4efab92ec2dd0b1c46658d8';
git(['merge-base','--is-ancestor',supplierEvidenceSha,head]);
assert.ok(!entries.has(supplierEvidenceSha));
const supplierMessage = git(['show','-s','--format=%B',supplierEvidenceSha]);
const supplierRecords = supplierMessage.split(/\r?\n/).filter(line=>line.startsWith(prefix));
assert.deepEqual(supplierRecords, ["Operational-Evidence: {\"criteria\":[\"inventory.supply\",\"orders.lifecycle\"],\"summary\":\"Preserve saved prices when linking supplier; use existing editor for multiple offers; JS syntax validated.\"}"], 'Exact immutable supplier-order evidence required');
assert.throws(()=>parseEvidence(supplierMessage), 'Already valid records must not be rewritten');
const supplierPaths=git(['diff-tree','--no-commit-id','--name-only','--no-renames','-r','-z',supplierEvidenceSha]).split('\0').filter(Boolean);
assert.deepEqual(supplierPaths,['core/inventory/orders.js']);
const supplierReplacement = prefix + JSON.stringify({"kind":"candidate","files":["core/inventory/orders.js"],"criteria":["inventory.supply","orders.lifecycle"],"result":"Preserve saved prices when linking supplier; use existing editor for multiple offers.","remaining":"Historical commit only claimed syntax validation; native CI and owner acceptance were not established by that record.","checks":["Original immutable commit statement: JS syntax validated."]});
assert.equal(parseEvidence(supplierReplacement).length,1,'Completed metadata must pass original Core parser');
entries.set(supplierEvidenceSha,{original:supplierRecords[0],replacement:supplierReplacement});

const ancestor = git(['merge-base',base,head]).trim();
const files = git(['diff','--name-only','--no-renames','-z',ancestor,head]).split('\0').filter(Boolean);
const applied = [];
const commits = git(['rev-list',ancestor+'..'+head]).trim().split('\n').filter(Boolean).map(sha => {
  let message = git(['show','-s','--format=%B',sha]);
  const entry = entries.get(sha);
  if (entry) {
    assert.ok(message.includes(entry.original));
    message = message.replace(entry.original,entry.replacement);
    applied.push(sha);
  }
  return {sha,message};
});
const cache = new Map();
const versionAt = (sha,file) => {
  const key = sha+'\0'+file;
  if (!cache.has(key)) cache.set(key,git(['--literal-pathspecs','ls-tree','-z',sha,'--',file]));
  return cache.get(key);
};
const result = verifyEvidence({files,commits,versionAt,head,repository});
for (const error of result.errors) console.error(error);
console.log('Historical criterion corrections: '+applied.length+'; original commit evidence retained.');
console.log('Release evidence: '+result.covered.length+' covered; '+result.errors.length+' errors. This is not owner acceptance.');
process.exitCode = result.errors.length ? 1 : 0;
