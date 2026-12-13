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
  assert.match(html, /else if \(nidiUserChanged\) \{\s*nidiWorkspaceLoading = false;\s*loadState\(\);/);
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

test('Aureus connection requires the same Google account and isolates applied inputs', () => {
  assert.match(html, /id="btn-aureus-connect"/);
  assert.match(html, /id="btn-aureus-fetch"/);
  assert.match(html, /id="btn-aureus-disconnect"/);
  assert.match(html, /same Google account/i);
  assert.match(html, /dedicated Aureus Portfolio Trader workspace/i);
  assert.match(html, /Raw portfolio snapshots are not saved to NIDI/i);
  assert.match(html, /X-NIDI-ID-Token/);
  assert.match(html, /NidiAureusIntegration\.validateSimulatorSnapshot/);
  assert.doesNotMatch(html, /Authenticated Aureus connection is not implemented|Authenticated Aureus data fetch is not implemented|Automatic Aureus calculator prefill is not available/);
  assert.doesNotMatch(html, /upsertAureusWorkspaceSnapshot|body: JSON\.stringify\(\{\s*source: 'aureus'/);
  assert.match(html, /btn-aureus-manual-import/);
  assert.match(html, /tag: src === 'Aureus simulator JSON' \? 'Unverified JSON'/);
});

test('calculator input state is stored per workspace', () => {
  const render = functionBody('function renderActiveCalculator', 'function renderCalcResults');
  assert.match(render, /getWorkspaceCalculatorValues\(ws, calc\)/);
  assert.match(render, /ws\.calcInputs\[calc\.id\] = vals/);
  assert.doesNotMatch(render, /f\.val = vals\[f\.key\]/);
  const save = functionBody("document.getElementById('btn-save-calc').addEventListener", "document.getElementById('btn-audit-calc').addEventListener");
  assert.match(save, /getWorkspaceCalculatorValues\(ws, calc\)/);
});

test('Aureus snapshots remain in memory until a user explicitly applies inputs', () => {
  const fetch = functionBody('async function fetchAureusSimulatorInputs', 'async function applyAureusSimulatorValue');
  assert.match(fetch, /aureusConnection\.snapshot = NidiAureusIntegration\.validateSimulatorSnapshot/);
  assert.doesNotMatch(fetch, /saveState\(\)|syncToFirestore|localStorage|notes/);
  const apply = functionBody('async function applyAureusSimulatorValue', 'function abandonAureusImportFlow');
  assert.match(apply, /workspace\.calcInputs\[calculatorId\]/);
  assert.match(apply, /aureusManaged === true/);
  assert.match(apply, /Only these calculator inputs will be saved in this workspace/);
});

test('NIDI polls the authenticated Aureus API only while its data panel is visible', () => {
  const refresh = functionBody('function startAureusRefresh', 'function clearAureusSimulatorData');
  assert.match(refresh, /30000/);
  assert.match(refresh, /!modal\.classList\.contains\('hidden'\)/);
  assert.match(refresh, /document\.visibilityState === 'visible'/);
  assert.match(html, /cache: 'no-store'/);
  assert.match(html, /setPersistence\(firebase\.auth\.Auth\.Persistence\.NONE\)/);
});

test('manual Aureus JSON import remains explicitly unverified', () => {
  assert.match(html, /value="Aureus simulator JSON"/);
  assert.match(html, /btn-aureus-manual-import/);
  assert.match(html, /body: raw/);
  assert.match(html, /tag: src === 'Aureus simulator JSON' \? 'Unverified JSON'/);
});

test('NIDI Google sign-in failures report a Firebase error code without secrets', () => {
  assert.equal((html.match(/\.signInWithPopup\(provider\)/g) || []).length, 2);
  assert.match(html, /NIDI Google sign-in failed:', code/);
  assert.match(html, /NIDI sign-in failed \(\$\{code\}\)/);
  assert.doesNotMatch(html, /console\.(?:log|error|warn)\([^)]*(?:idToken|aureusToken|nidiToken)/i);
});
