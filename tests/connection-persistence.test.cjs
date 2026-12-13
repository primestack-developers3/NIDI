const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function functionBody(name, nextName) {
  const start = html.indexOf(`${name}(`);
  const end = html.indexOf(`${nextName}(`, start);
  assert.notEqual(start, -1, `${name} exists`);
  assert.notEqual(end, -1, `${nextName} exists after ${name}`);
  return html.slice(start, end);
}

test('local workspace storage is separated by signed-in UID', () => {
  assert.match(html, /function getLocalStorageKey\(uid\)[\s\S]*?STORAGE_KEY}_\$\{uid \|\| 'guest'\}/);
  assert.match(html, /localStorage\.setItem\(getLocalStorageKey\(state\.user && state\.user\.uid\)/);
  assert.match(html, /loadState\(user\.uid\);[\s\S]*?await loadFromFirestore\(user\.uid\)/);
  assert.match(html, /else if \(nidiUserChanged\) \{\s*loadState\(\);/);
});

test('Firestore reads and writes require the active NIDI UID to match', () => {
  const save = functionBody('async function syncToFirestore', 'async function loadFromFirestore');
  assert.match(save, /fbAuth\.currentUser/);
  assert.match(save, /user\.uid !== state\.user\.uid/);
  assert.match(save, /collection\('nidi_users'\)\.doc\(user\.uid\)\.set/);
  assert.match(save, /Cloud save failed/);

  const load = functionBody('async function loadFromFirestore', 'function fmtCur');
  assert.match(load, /collection\('nidi_users'\)\.doc\(uid\)\.get/);
  assert.match(load, /fbAuth\.currentUser\.uid !== uid/);
  assert.match(load, /saveLocalState\(\)/);
  assert.match(load, /Could not load cloud workspaces/);
});

test('Aureus UI does not claim a connection and retains manual JSON-note import', () => {
  assert.doesNotMatch(html, /id="btn-aureus-(connect|fetch|disconnect)"/);
  assert.doesNotMatch(html, /nidi-connection|simulator-portfolio|X-NIDI-ID-Token/);
  assert.match(html, /no verified authenticated Aureus connection or API/i);
  assert.match(html, /value="Aureus simulator JSON"/);
  assert.match(html, /btn-aureus-manual-import/);
  assert.match(html, /body: raw/);
  assert.match(html, /tag: src === 'Aureus simulator JSON' \? 'Unverified JSON'/);
});

test('NIDI Google sign-in failures report a Firebase error code without secrets', () => {
  assert.equal((html.match(/\.signInWithPopup\(provider\)/g) || []).length, 1);
  assert.match(html, /NIDI Google sign-in failed:', code/);
  assert.match(html, /NIDI sign-in failed \(\$\{code\}\)/);
  assert.doesNotMatch(html, /AUREUS_FIREBASE_CONFIG|nidi-connection|X-NIDI-ID-Token/);
});
