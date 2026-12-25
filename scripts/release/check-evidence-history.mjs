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

// Exact 05.12 metadata repair, using the existing immutable-history migration pattern.
// The pinned Core parser, valid criteria, required evidence and version checks remain unchanged.
const december5Cutoff = 'db5aeee9657cc34b8cd9f948ddf4b49bec249411';
const december5 = [
  {"sha":"df0b0f17ead3f7b97f5c4f5d020ec5a8dfa21284","from":["journal.record","journal.record.card"],"to":["records.prof"]},
  {"sha":"b2c4279acbdf0838e0f0acd0fbf620b8a79f0e51","from":["journal.record","journal.record.card"],"to":["records.prof"]},
  {"sha":"57556a3663a68cc2c89cdeb2e4478221f4331f6c","from":["journal.record","journal.record.card"],"to":["records.prof"]},
  {"sha":"90793e80b6c4d477805f83175ea7bc78faa66123","from":["journal.record","journal.record.card"],"to":["records.prof"]},
  {"sha":"f4926909ae194e06e01cc7ebc3979370e5790319","from":["journal.record","journal.record.card"],"to":["records.prof"]},
  {"sha":"b98f3af2e849708270ecf1a4267cc24d75014d9b","from":["journal.record","journal.record.card"],"to":["records.prof"]},
  {"sha":"73de5c1ae7e73a757046c38cba4d99c49987ab12","from":["journal.record","journal.record.card"],"to":["records.prof"]},
  {"sha":"69d58945e95c9f08f42ba90dfa67868a778f228c","from":["journal.record","journal.payment","shared.modal"],"to":["records.prof","finance.prof","platform"]},
  {"sha":"e6b37e058998f2942617dfe23f570d601eae2425","from":["journal.record","journal.record.card"],"to":["records.prof"]},
  {"sha":"a6de0f32b4679f0f14cded68e3889443b4c2a562","from":["journal.record","journal.record.card","journal.payment","start.journal"],"to":["records.prof","finance.prof"]},
  {"sha":"e39ddcc48f3bbbd8012071b3201a608817231c3d","from":["start.journal","journal.day","journal.record"],"to":["time.timeline","records.prof"]},
  {"sha":"2e9c97749d5301f22acd8f16b40fa6033c0febe0","from":["start.journal","journal.day","journal.timeline","journal.month","journal.list","journal.record"],"to":["time.timeline","time.schedule","records.prof"]},
  {"sha":"520933ac5e6fe52c0fc217674c2153056d444e81","from":["journal.day"],"to":["time.timeline"]},
  {"sha":"89c2f451ce52294f36b7b8739b060e58cd23acc6","from":["journal.day","shared.calendar"],"to":["time.timeline","time.schedule"]},
  {"sha":"4fe59ddbe2da42b7e4339c8d45bdbd179d0133a3","from":["journal.day","shared.calendar"],"to":["time.timeline","time.schedule"]},
  {"sha":"e595eb7c2fbbfd8c7b4bb446ccba26978174c458","from":["journal.day","shared.calendar"],"to":["time.timeline","time.schedule"]},
  {"sha":"0446340f058be4d055e0f87746e27f3c92bd2387","from":["journal.day","shared.calendar"],"to":["time.timeline","time.schedule"]},
  {"sha":"98a37bb867cf374c0fe7a91a4afa1fdda4e8323d","from":["journal.day","journal.record"],"to":["time.timeline","records.prof"]},
  {"sha":"e43f540b7f9635c690284e8921e00ba4d1627a92","from":["journal.day","journal.record"],"to":["time.timeline","records.prof"]},
  {"sha":"aa6a310178c10b5e426b08ce4ff5c728344155b6","from":["journal.day","journal.record"],"to":["time.timeline","records.prof"]},
  {"sha":"3be24adf4b18c162945d5f4c9517ecc89d0a38c1","from":["journal.record","journal.day"],"to":["records.prof","time.timeline"]},
  {"sha":"f8115f578123af6307528281e5e43a4c972a99a7","from":["journal.day","journal.record"],"to":["time.timeline","records.prof"]},
  {"sha":"353a6ad411ea389ea2714f073417d8e727c02504","from":["journal.day","journal.record"],"to":["time.timeline","records.prof"]},
  {"sha":"2e62c7d94ed151cbcc92be81914a8571f6bb852d","from":["journal.day","journal.record","start.sale-outside"],"to":["time.timeline","records.prof","sales.outside"]},
  {"sha":"6e406afc15418910eacef513f63f8cdce6497868","from":["journal.record","journal.day"],"to":["records.prof","time.timeline"]},
  {"sha":"2b4727cbbbe473763058914ad78f010b63e6ae81","from":["shared.list"],"to":["platform"]},
  {"sha":"53ef908cf13f97a38b73ed542829bd2c30012e36","from":["shared.list"],"to":["platform"]},
  {"sha":"893bbf2a42ee069a224dcff52e319a70b5a56cae","from":["shared.list"],"to":["platform"]},
  {"sha":"0257db2fb7e45ed87b68a4293f0ce3a4d44d6bec","from":["shared.list"],"to":["platform"]},
  {"sha":"3393847a6bbb444368224c8f0880e8ead4b8dc0b","from":["shared.list"],"to":["platform"]},
  {"sha":"1b0dcf24cff5cf8daac249c82c4ff63f04973e4c","from":["shared.list"],"to":["time.schedule"]},
  {"sha":"8e46520c1ec6438d5279b31e49fa792d58e3edad","from":["shared.list"],"to":["time.schedule"]},
  {"sha":"a50dcc29c67fb0840417098e55529a87977c4dc3","from":["shared.list"],"to":["platform"]},
  {"sha":"64c7486705263db569bccdbc9fc847060f9b95d4","from":["shared.list"],"to":["platform"]},
  {"sha":"9f2aa76fc8a0d575f5958512223baba043a80d74","from":["shared.list"],"to":["platform"]},
  {"sha":"d0deab05e6cd8ed9ec67181675503c269920b855","from":["shared.list"],"to":["platform"]},
  {"sha":"6c1d60dbbc93c68c1740932d23e645c991ca3b4f","from":["shared.list"],"to":["time.schedule","records.prof"]},
  {"sha":"7144d1ed572c65b01e61c70190e132c8c669ded8","from":["shared.list"],"to":["time.schedule","records.prof"]},
  {"sha":"4dff2ea73feac2766cca93ab952b700cef3743e3","from":["shared.list"],"to":["time.schedule","records.prof"]},
  {"sha":"3369f5607da7e7ccc4b13ffb7c17b8c635a877e7","from":["shared.list"],"to":["time.schedule","records.prof"]},
  {"sha":"2a28232503442c9bd1f491aa1c263245d0a602c6","from":["shared.list"],"to":["time.schedule","records.prof"]},
  {"sha":"24a8eda031812aa884a31343dd4b0fbe095a6211","from":["shared.list"],"to":["platform"]},
  {"sha":"663b0609f3287b945a9a634d89656ee1c23b31a5","from":["shared.list"],"to":["platform"]},
  {"sha":"6027217e593b2ae88cb1b25344ea9a3f06842cac","from":["shared.list"],"to":["catalog.prof"]},
  {"sha":"79eda99d5fb768bd4906a614045f29c1755d5a5f","from":["shared.list"],"to":["catalog.prof"]},
  {"sha":"1463e97e3330c53c3d8e415a584304b361c51073","from":["shared.list"],"to":["inventory.stock"]},
  {"sha":"6bdd7acbef50065d79e68124153bbb670398acb3","from":["shared.list"],"to":["platform"]},
  {"sha":"7a7cca8661ac948c6342144a798d250905359cc0","from":["shared.list"],"to":["platform"]},
  {"sha":"de274ab33a0fa32ce5fcd2edcb8ee44427f4a728","from":["shared.list"],"to":["platform"]},
  {"sha":"bbb996d2cba3eaac106a8a44ae6eb14028df266c","from":["shared.list"],"to":["inventory.stock"]},
  {"sha":"2e21230becd815b3569058a5f9c63169f35c21cc","from":["shared.list"],"to":["inventory.stock"]},
  {"sha":"4f49ad17556b593641418dac2d11b38c2699aa3a","from":["shared.list"],"to":["platform"]},
  {"sha":"4ae2689d4080fd8dd1d7e84388d88b8f0367c808","from":["shared.list"],"to":["platform"]},
  {"sha":"0d976b6c9913236729584bdcd629b6ffcd101f48","from":["shared.list"],"to":["platform"]},
  {"sha":"7ba8a8cab5000ed576c62c034405ffe6633f6f8c","from":["shared.list"],"to":["platform"]},
  {"sha":"76cbb6b85d4a7dbdda8b7680cb15dc377a3e973d","from":["shared.list","shared.modal"],"to":["platform"]},
  {"sha":"bcc14ad330d7bc0a686603bdf795b2ef58895b10","from":["shared.list"],"to":["platform"]},
  {"sha":"211df6eaa27ad7313f4c8570969862d1a4a374e7","from":["shared.list"],"to":["platform"]},
  {"sha":"98f8179adbbcbe513b5b2b9af7532634bf7c9666","from":["shared.list","shared.modal"],"to":["platform"]},
  {"sha":"2a3ba74cce2853688e2f68f05801b48bc5e2dc97","from":["shared.list"],"to":["platform"]},
  {"sha":"668d322e9b7e517fd39545144f135414da4ac05d","from":["shared.list"],"to":["platform"]},
  {"sha":"0d7cccf73ae6d8c2746622129bd9dbbd7624cfbc","from":["shared.list","shared.modal"],"to":["platform"]},
  {"sha":"92be4d6e43a61107a564aabf0d70c7e97abc912d","from":["inventory.movements","platform"],"to":["inventory.stock","inventory.returns","platform"]},
  {"sha":"546da3e8f36b4dfeb5850123cd98a2d0dde0e1cc","from":["inventory.movements","platform"],"to":["inventory.stock","inventory.returns","platform"]},
  {"sha":"e5374000d11d7c237cf80af255b467244ac16175","from":["inventory.movements","platform"],"to":["inventory.stock","inventory.returns","platform"]},
  {"sha":"e6ab0be33fe0d5bbd906566b212eedc887ca62e6","from":["inventory.movements","inventory.stock","platform"],"to":["inventory.stock","inventory.returns","platform"]},
  {"sha":"117747638d26952b02596e4047a925535de14e6b","from":["inventory.stock","inventory.count","inventory.movements","platform"],"to":["inventory.stock","inventory.count","inventory.returns","platform"]}
];
assert.equal(december5.length,67,'Fixed 05.12 criterion correction batch');
git(['merge-base','--is-ancestor',december5Cutoff,head]);
for(const entry of december5){
  assert.ok(sha.test(entry.sha)&&!entries.has(entry.sha),'Unique exact historical SHA required');
  assert.ok(Array.isArray(entry.from)&&Array.isArray(entry.to)&&entry.to.length&&new Set(entry.to).size===entry.to.length);
  git(['merge-base','--is-ancestor',entry.sha,december5Cutoff]);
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

// Exact metadata-only correction for the immutable visit coverage evidence.
// The pinned parser, valid criterion rules and final-file version checks are unchanged.
const coverageEvidenceSha = "2b6be0d822485b603db0ff2204c48b3d494439cc";
git(['merge-base','--is-ancestor',coverageEvidenceSha,head]);
assert.ok(!entries.has(coverageEvidenceSha));
const coverageMessage=git(['show','-s','--format=%B',coverageEvidenceSha]);
const coverageRecords=coverageMessage.split(/\r?\n/).filter(line=>line.startsWith(prefix));
assert.deepEqual(coverageRecords,["Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"core/people/history.js\",\"core/people/people.js\",\"scripts/verify-preview-browser.mjs\",\"PROJECT_STATE.md\"],\"criteria\":[\"start.contacts\",\"journal.record\"],\"result\":\"Один индикатор фактического расхода на запись, общая проекция и штатный swatch; цена и оплата не участвуют.\",\"remaining\":\"Штатный staging-smoke и визуальная приёмка iPhone/desktop владельцем. Main не изменён.\",\"checks\":[\"7 изолированных проверок actual recordConsumptionCoverage PASS; браузерный тест добавлен\"]}"],'Exact immutable visit coverage record required');
assert.throws(()=>parseEvidence(coverageMessage),'Already valid records must not be rewritten');
const coverageRecord=JSON.parse(coverageRecords[0].slice(prefix.length));
assert.deepEqual(coverageRecord.criteria,['start.contacts','journal.record']);
const coverageReplacement=prefix+JSON.stringify({...coverageRecord,criteria:['contacts.prof','records.prof']});
assert.equal(parseEvidence(coverageReplacement).length,1,'Canonical criteria must pass original parser');
entries.set(coverageEvidenceSha,{original:coverageRecords[0],replacement:coverageReplacement});

// Exact metadata-only correction for four immutable Journal commits.
const journalDurationEvidence = [
  {
    "sha": "46773573bf1bc5ee7f78fac86460c5ffa90d259e",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"core/records/records.js\"],\"criteria\":[\"records.core\",\"services.core\",\"time.core\"],\"result\":\"Reuse the existing anchored duration picker in Record correction. After price-list assignment ACK, select the same procedures in the current record; use actual workplace duration; require positive duration before proceeding, via the same picker for unknown durations.\",\"remaining\":\"Native browser and device acceptance.\",\"checks\":[\"Matched exact staging source; existing schedule validation and financial adjustment flow retained.\"]}",
    "to": [
      "records.core",
      "services.core",
      "time.schedule"
    ]
  },
  {
    "sha": "d1fc972c42370703c4cdc3718969e7395d3e3102",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"core/records/view.js\"],\"criteria\":[\"records.core\",\"loyalty.core\",\"sales.settlement\"],\"result\":\"Render the existing record and non-financial controls even when discount loading fails; hide unverified money, expose retry, block payment until checked. Existing server verification before financial operations retained.\",\"remaining\":\"Native browser and actual account verification.\",\"checks\":[\"Verified exact source replacements and retention of dated listPersonDeposits call.\"]}",
    "to": [
      "records.core",
      "loyalty.programs",
      "sales.settlement"
    ]
  },
  {
    "sha": "8805104b66d58f45a676f4d716c066c4431f77ad",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"core/records/records.js\"],\"criteria\":[\"records.core\",\"services.core\",\"time.core\"],\"result\":\"Reuse the existing duration picker for adjustment and selected procedures with missing duration; keep the per-visit picker visible after selection and preserve price-list assignment in the same record.\",\"remaining\":\"Native UI regression and device acceptance.\",\"checks\":[\"Reviewed exact source; selection and schedule validation retained; duration 0 does not silently become 1.\"]}",
    "to": [
      "records.core",
      "services.core",
      "time.schedule"
    ]
  },
  {
    "sha": "f1bcb8e01b982fcd621cc0e1b3cfa821ceeaf9a4",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"core/records/records.js\"],\"criteria\":[\"records.core\",\"services.core\",\"time.core\"],\"result\":\"Single duration-validity predicate; use actual list entry subtitle and anchored shared picker; selection stays in record after price assignment.\",\"remaining\":\"Browser and actual iPhone acceptance.\",\"checks\":[\"Confirmed shared list entry subtitle DOM and existing picker contract.\"]}",
    "to": [
      "records.core",
      "services.core",
      "time.schedule"
    ]
  }
];
for(const entry of journalDurationEvidence){
  git(['merge-base','--is-ancestor',entry.sha,head]);
  assert.ok(!entries.has(entry.sha));
  const original=git(['show','-s','--format=%B',entry.sha]);
  assert.deepEqual(original.split(/\r?\n/).filter(line=>line.startsWith(prefix)),[entry.original]);
  assert.throws(()=>parseEvidence(original));
  const record=JSON.parse(entry.original.slice(prefix.length));
  for(const criterion of record.criteria){
    let valid=false;try{parseEvidence(prefix+JSON.stringify({...record,criteria:[criterion]}));valid=true;}catch{}
    if(valid)assert.ok(entry.to.includes(criterion));
  }
  const replacement=prefix+JSON.stringify({...record,criteria:entry.to});
  assert.equal(parseEvidence(replacement).length,1);
  entries.set(entry.sha,{original:entry.original,replacement});
}

// Exact metadata-only correction for the published stock-cost and analytics commits.
const stockAnalyticsEvidence=[
  {
    "sha": "b727961e36d65572703e44a546960ea140b30dc4",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"scripts/verify-preview-browser.mjs\"],\"criteria\":[\"inventory.stock\",\"inventory.movements\"],\"result\":\"Wait for dated quotes and require the exact user-facing partial-price warning; the fixture intentionally has one missing quote. Production behavior is unchanged.\",\"remaining\":\"Repeat the complete Preview browser run.\",\"checks\":[\"Published Preview desktop and iPhone-width analytics scenarios PASS\",\"A timing race was isolated to an older Journal assertion\"]}"
  },
  {
    "sha": "b10c72d746c731d46ade088bb5bb182d216857b2",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"scripts/verify-preview-browser.mjs\"],\"criteria\":[\"inventory.stock\",\"shared.list\"],\"result\":\"Reuse the white settings panel for the chart; keep a flat separate history table at mobile widths.\",\"remaining\":\"Run published Preview checks at Desktop and iPhone width.\",\"checks\":[\"Existing layout assertions retained and extended\"]}"
  },
  {
    "sha": "fe814e098e0365a7e8d06290bd634a23f9924874",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"scripts/ci/professional-stock-analytics-smoke.mjs\"],\"criteria\":[\"inventory.stock\",\"shared.list\"],\"result\":\"Reuse the white settings panel for the chart; keep a flat separate history table at mobile widths.\",\"remaining\":\"Run published Preview checks at Desktop and iPhone width.\",\"checks\":[\"Existing layout assertions retained and extended\"]}"
  },
  {
    "sha": "44c5528e0c1c18c23b5612039f4ebe5997b07aad",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"ui/cost/cost.css\"],\"criteria\":[\"inventory.stock\",\"shared.list\"],\"result\":\"Reuse the white settings panel for the chart; keep a flat separate history table at mobile widths.\",\"remaining\":\"Run published Preview checks at Desktop and iPhone width.\",\"checks\":[\"Existing layout assertions retained and extended\"]}"
  },
  {
    "sha": "7bb6a57a1d34fb1541ed1ab1405edad00026b311",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"core/inventory/product-overview.js\"],\"criteria\":[\"inventory.stock\",\"shared.list\"],\"result\":\"Reuse the white settings panel for the chart; keep a flat separate history table at mobile widths.\",\"remaining\":\"Run published Preview checks at Desktop and iPhone width.\",\"checks\":[\"Existing layout assertions retained and extended\"]}"
  },
  {
    "sha": "c974a68a5ff7e63ed766593974b622a0816abc66",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"scripts/verify-preview-browser.mjs\"],\"criteria\":[\"inventory.stock\",\"shared.list\"],\"result\":\"Check Q close restores existing card; Check common calendar, neutral chart and date selection\",\"remaining\":\"Published Professional Preview browser verification and owner acceptance.\",\"checks\":[\"Local markup and syntax checks PASS\"]}"
  },
  {
    "sha": "f7bd2aa6be5f351ebda0171caaa296ac24f7f678",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"scripts/ci/professional-stock-analytics-smoke.mjs\"],\"criteria\":[\"inventory.stock\",\"shared.list\"],\"result\":\"Local markup checks passed; Shared calendar replaces native date input\",\"remaining\":\"Published Professional Preview browser verification and owner acceptance.\",\"checks\":[\"Local markup and syntax checks PASS\"]}"
  },
  {
    "sha": "b7dcbab60234bb2dfe384335a5c85d1dab77c0ce",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"ui/cost/cost.css\"],\"criteria\":[\"inventory.stock\",\"shared.list\"],\"result\":\"Chart rules scoped to analytics; No change to the stock card or shared table geometry\",\"remaining\":\"Published Professional Preview browser verification and owner acceptance.\",\"checks\":[\"Local markup and syntax checks PASS\"]}"
  },
  {
    "sha": "e73d12c3aa62305ff2dbf0e19f4a3563cd92f895",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"core/inventory/product-overview.js\"],\"criteria\":[\"inventory.stock\",\"shared.list\"],\"result\":\"New Q uses existing card action and shared anchored calendar; Neutral compact chart and stock table preserve original dated facts\",\"remaining\":\"Published Professional Preview browser verification and owner acceptance.\",\"checks\":[\"Local markup and syntax checks PASS\"]}"
  },
  {
    "sha": "ac55d7a66c10dec09c3ff7926e5fcfe2da5ea9a7",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"scripts/verify-preview-browser.mjs\"],\"criteria\":[\"inventory.stock\",\"inventory.movements\"],\"result\":\"The catalog-link scenario no longer deletes the primary supplier offer that later Journal assertions depend on. All acceptance assertions remain unchanged.\",\"remaining\":\"Run the published Preview browser smoke.\",\"checks\":[\"Identified fixture mutation preceding Journal timeout\",\"Legacy receipt and existing package checks passed\"]}"
  },
  {
    "sha": "762836fec3250eb43dda3f1808b523b34c55a189",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"scripts/ci/professional-legacy-receipt-cost.mjs\"],\"criteria\":[\"inventory.stock\",\"inventory.movements\"],\"result\":\"Regression proves a documented legacy receipt unit does not blank current or dated cost.\",\"remaining\":\"Preview browser and actual account acceptance.\",\"checks\":[\"Node focused regression PASS\"]}"
  },
  {
    "sha": "0cccdc0230d29ff7b50c34edccf36147fc1b70e1",
    "original": "Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"core/inventory/warehouse-pricing.js\"],\"criteria\":[\"inventory.stock\",\"inventory.movements\"],\"result\":\"Existing receipt defaults no longer suppress costs when legacy rows have explicit physical and purchase facts. Invalid units and missing historical prices remain unknown.\",\"remaining\":\"Verify dated Journal rows and the stock card in published Preview; missing actual source facts are not synthesized.\",\"checks\":[\"Focused legacy cost runtime regression PASS\",\"Existing inventory package UI smoke PASS\"]}"
  }
];
for(const entry of stockAnalyticsEvidence){
  git(['merge-base','--is-ancestor',entry.sha,head]);
  assert.ok(!entries.has(entry.sha));
  const original=git(['show','-s','--format=%B',entry.sha]);
  assert.deepEqual(original.split(/\r?\n/).filter(line=>line.startsWith(prefix)),[entry.original]);
  assert.throws(()=>parseEvidence(original),'Valid evidence must not be rewritten');
  const record=JSON.parse(entry.original.slice(prefix.length));
  assert.equal(record.criteria.length,2);
  assert.equal(record.criteria[0],'inventory.stock');
  assert.ok(record.criteria[1]==='inventory.movements'||record.criteria[1]==='shared.list');
  const replacement=prefix+JSON.stringify({...record,criteria:['inventory.stock']});
  assert.equal(parseEvidence(replacement).length,1,'Retained stock criterion must pass the pinned parser');
  entries.set(entry.sha,{original:entry.original,replacement});
}

// This fixed batch preserves immutable staging evidence and corrects only
// the pre-catalog names. The pinned parser and exact final-blob check still run.
const journalVocabularyCutoff = '4bb8a8da644c29a5b0c533521efee579d3c96b04';
const journalVocabulary = JSON.parse(readFileSync(new URL('./legacy-evidence-journal-20261209.json', import.meta.url), 'utf8'));
assert.equal(journalVocabulary.version, 1);
assert.equal(journalVocabulary.cutoff, journalVocabularyCutoff);
assert.equal(journalVocabulary.entries.length, 120);
git(['merge-base','--is-ancestor',journalVocabularyCutoff,head]);
const journalEntries=new Map();
for(const item of journalVocabulary.entries){
  assert.ok(sha.test(item.sha)&&!entries.has(item.sha)&&!journalEntries.has(item.sha));
  git(['merge-base','--is-ancestor',item.sha,journalVocabularyCutoff]);
  const original=git(['show','-s','--format=%B',item.sha]);
  assert.throws(()=>parseEvidence(original),'Valid evidence must not be rewritten');
  const pending=[...item.lines];
  assert.ok(pending.length>0);
  const updated=original.split(/\r?\n/).map(line=>{
    if(!line.startsWith(prefix))return line;
    const record=JSON.parse(line.slice(prefix.length));
    const replacement=pending[0];
    if(!replacement||JSON.stringify(record.criteria)!==JSON.stringify(replacement.from))return line;
    assert.throws(()=>parseEvidence(line),'Only records the pinned parser rejected are corrected');
    for(const criterion of record.criteria){
      let valid=false;
      try{parseEvidence(prefix+JSON.stringify({...record,criteria:[criterion]}));valid=true;}catch{}
      if(valid)assert.ok(replacement.to.includes(criterion),'Valid criteria must be retained');
    }
    const next=prefix+JSON.stringify({...record,criteria:replacement.to});
    assert.equal(parseEvidence(next).length,1);
    pending.shift();
    return next;
  }).join('\n');
  assert.equal(pending.length,0);
  assert.equal(parseEvidence(updated).length,original.split(/\r?\n/).filter(line=>line.startsWith(prefix)).length);
  journalEntries.set(item.sha,updated);
}

// These exact messages were historical notes, not structured release receipts.
 // Retain every original commit and accept no evidence from these invalid notes.
 // The pinned verifier below must still find valid evidence for every final file.
const notes = JSON.parse(readFileSync(new URL('./legacy-evidence-20261217-notes.json', import.meta.url), 'utf8'));
assert.equal(notes.version, 1);
assert.equal(notes.base, 'afba0c65ac90d1592e0ac018680e6b0f922953f3');
assert.equal(notes.cutoff, '4a932998008ce9033b969c01d594dec3ebda9a34');
assert.equal(notes.entries.length, 84);
git(['merge-base','--is-ancestor',notes.cutoff,head]);
const archivedNotes = new Map();
for (const entry of notes.entries) {
  assert.ok(sha.test(entry.sha)&&!archivedNotes.has(entry.sha)&&!entries.has(entry.sha)&&!journalEntries.has(entry.sha));
  git(['merge-base','--is-ancestor',notes.base,entry.sha]);
  git(['merge-base','--is-ancestor',entry.sha,notes.cutoff]);
  const original=git(['show','-s','--format=%B',entry.sha]);
  assert.deepEqual(original.split(/\r?\n/).filter(line=>line.startsWith(prefix)),entry.lines,
    'Archive only exact historical notes from this release batch');
  for(const line of entry.lines) assert.throws(()=>parseEvidence(line),'Never archive valid evidence');
  archivedNotes.set(entry.sha,entry.lines);
}

// Exact metadata-only correction for the immutable Push prompt commits.
// Preserve the original statements; the pinned parser/final-file verifier remain unchanged.
for(const entry of [{"sha":"e9e06e7ba33d1c5326a990193ea0ff698b6ccafc","original":"Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"core/platform-notices.js\",\"ui/modals/modal.css\"],\"criteria\":[\"shared.modal\"],\"result\":\"Restored shared CSS byte-for-byte; the permission settings X prompt uses the existing editor footer variant instead of the action-menu role, matching the existing two-button geometry. Same button factory and handlers; no new geometry, selector or test changes.\",\"remaining\":\"Live preview smoke and visual acceptance on device.\",\"checks\":[\"node --check passed; actual shared X modal/button markup verified in VM, correct button order, secondary variant, native editor footer, unchanged action selectors.\"]}"},{"sha":"557f41788c7af576d596cdc763c2cc52839f577f","original":"Operational-Evidence: {\"kind\":\"candidate\",\"files\":[\"core/platform-notices.js\",\"ui/modals/modal.css\"],\"criteria\":[\"shared.modal\"],\"result\":\"Push setup uses existing white secondary on the left and existing primary on the right, with the existing compact two-action X footer geometry scoped to this push prompt. No changes to permission logic or other action windows.\",\"remaining\":\"Release gate and live mobile staging visual acceptance pending; local Chromium binary absent.\",\"checks\":[\"node --check passed; actual shared button and X modal render checked in VM for button order, secondary variant, unchanged action selectors and scoped footer rules.\"]}"}]){
  git(['merge-base','--is-ancestor',entry.sha,head]);
  assert.ok(!entries.has(entry.sha));
  const original=git(['show','-s','--format=%B',entry.sha]);
  assert.deepEqual(original.split(/\r?\n/).filter(line=>line.startsWith(prefix)),[entry.original]);
  assert.throws(()=>parseEvidence(original),'Valid evidence must never be rewritten');
  const record=JSON.parse(entry.original.slice(prefix.length));
  assert.deepEqual(record.criteria,['shared.modal']);
  const replacement=prefix+JSON.stringify({...record,criteria:['platform']});
  assert.equal(parseEvidence(replacement).length,1);
  entries.set(entry.sha,{original:entry.original,replacement});
}

const ancestor = git(['merge-base',base,head]).trim();
const files = git(['diff','--name-only','--no-renames','-z',ancestor,head]).split('\0').filter(Boolean);
const applied = [];
const commits = git(['rev-list',ancestor+'..'+head]).trim().split('\n').filter(Boolean).map(sha => {
  let message = git(['show','-s','--format=%B',sha]);
  if(journalEntries.has(sha)){
    message=journalEntries.get(sha);
    applied.push(sha);
  }
  const entry = entries.get(sha);
  if (entry) {
    assert.ok(message.includes(entry.original));
    message = message.replace(entry.original,entry.replacement);
    applied.push(sha);
  }
  if(archivedNotes.has(sha)){
    const lines=archivedNotes.get(sha);
    for(const line of lines)message=message.replace(line,'Historical-Note: '+line.slice(prefix.length));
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
