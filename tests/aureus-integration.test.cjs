const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const integration = require('../aureus-integration.js');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

const calculators = [
  {
    id: 'position-size',
    mode: 'trader',
    name: 'Position Size & Risk/Reward',
    fields: [
      { key: 'capital', val: 500000 },
      { key: 'entry', val: 250 }
    ]
  },
  {
    id: 'stock-pnl',
    mode: 'trader',
    name: 'Stock P&L & Brokerage',
    fields: [
      { key: 'buy', val: 1240 },
      { key: 'qty', val: 100 }
    ]
  },
  {
    id: 'kelly-criterion',
    mode: 'trader',
    name: 'Kelly Criterion & Expectancy',
    fields: [{ key: 'capital', val: 500000 }]
  },
  {
    id: 'margin-leverage',
    mode: 'trader',
    name: 'Margin & Leverage Risk',
    fields: [{ key: 'margin', val: 100000 }, { key: 'entry', val: 1000 }]
  },
  {
    id: 'profit-margin',
    mode: 'casual',
    name: 'Profit Margin',
    fields: [{ key: 'capital', val: 1000 }]
  }
];

function snapshot(overrides) {
  return Object.assign({
    schemaVersion: '1.0',
    source: 'aureus',
    dataType: 'simulated_portfolio',
    simulationOnly: true,
    currency: 'USD',
    retrievedAt: '2026-12-13T06:00:00.000Z',
    snapshotUpdatedAt: null,
    portfolio: {
      cashBalance: 98000,
      openPositions: [
        { symbol: 'AAPL', name: 'Apple Inc.', type: 'stock', qty: 2, avgPrice: 100 }
      ],
      closedPositions: [{ symbol: 'OLD', time: '10:30 PM', pnl: 10 }]
    }
  }, overrides || {});
}

test('validates simulator metadata and excludes closed positions', () => {
  const result = integration.validateSimulatorSnapshot(snapshot());
  assert.equal(result.simulationOnly, true);
  assert.equal(result.portfolio.cashBalance, 98000);
  assert.equal(result.portfolio.openPositions.length, 1);
  assert.equal(Object.hasOwn(result.portfolio, 'closedPositions'), false);
});

test('builds the endpoint request with both ID tokens in their required headers', () => {
  assert.deepEqual(integration.buildSimulatorRequestHeaders('aureus-token', 'nidi-token'), {
    Authorization: 'Bearer aureus-token',
    'X-NIDI-ID-Token': 'nidi-token',
    Accept: 'application/json'
  });
  assert.throws(() => integration.buildSimulatorRequestHeaders('aureus-token', ''));
  assert.match(html, /aureusUser\.getIdToken\(\)/);
  assert.match(html, /nidiUser\.getIdToken\(\)/);
  assert.match(html, /buildSimulatorRequestHeaders\(aureusToken, nidiToken\)/);
  assert.match(html, /requestAureusEndpoint\(AUREUS_LINK_ENDPOINT, 'POST'/);
  assert.match(html, /requestAureusEndpoint\(AUREUS_LINK_ENDPOINT, 'DELETE'/);
  assert.match(html, /requestAureusEndpoint\(\s*AUREUS_SIMULATOR_ENDPOINT,\s*'GET'/);
  assert.doesNotMatch(html, /no-cors/);
  assert.match(html, /btn-aureus-connect'\)\.addEventListener\('click', connectAureus\)/);
  assert.match(html, /btn-aureus-disconnect'\)\.addEventListener\('click', disconnectAureus\)/);
});

test('only successful link responses change the displayed persistent link state', () => {
  const connection = { linkStatus: 'unknown' };
  assert.equal(integration.applyLinkResponse(connection, 'link', false), 'unknown');
  assert.match(integration.getLinkStatusMessage(connection.linkStatus), /unknown/i);
  assert.equal(integration.applyLinkResponse(connection, 'link', true), 'linked');
  assert.match(integration.getLinkStatusMessage(connection.linkStatus), /persistent authorization/i);

  assert.equal(integration.applyLinkResponse(connection, 'unlink', false), 'linked');
  assert.match(integration.getLinkStatusMessage(connection.linkStatus), /^Linked/i);
  assert.equal(integration.applyLinkResponse(connection, 'unlink', true), 'unlinked');
  assert.equal(integration.getLinkStatusMessage(connection.linkStatus), 'Not linked to Aureus.');
  assert.match(integration.getLinkHttpErrorMessage(401), /link status was not changed/i);
  assert.match(integration.getLinkHttpErrorMessage(403), /email addresses are not displayed/i);
});

test('creates the Aureus Trader workspace and replaces its latest supported-input snapshot', () => {
  const workspaces = [];
  const workspace = integration.ensureAureusWorkspace(workspaces);
  assert.equal(workspaces.length, 1);
  assert.equal(workspace.name, 'Aureus');
  assert.equal(workspace.mode, 'trader');
  assert.equal(workspace.currency, '$');

  const reusedWorkspaces = [{
    id: 'existing',
    name: 'Aureus',
    mode: 'casual',
    currency: '₹',
    savedCalcs: [],
    notes: [{ id: 'keep', title: 'Existing note', body: 'Keep me' }],
    meetings: []
  }];
  const reused = integration.ensureAureusWorkspace(reusedWorkspaces);
  assert.equal(reusedWorkspaces.length, 1);
  assert.equal(reused.id, 'existing');
  assert.equal(reused.mode, 'trader');
  assert.equal(reused.currency, '$');
  assert.equal(reused.notes[0].id, 'keep');

  const firstSnapshot = snapshot();
  integration.upsertAureusWorkspaceSnapshot(workspaces, firstSnapshot);
  const latestSnapshot = snapshot();
  latestSnapshot.portfolio.cashBalance = 50000;
  integration.upsertAureusWorkspaceSnapshot(workspaces, latestSnapshot);

  assert.equal(workspaces.length, 1);
  assert.equal(workspace.notes.length, 1);
  const stored = JSON.parse(workspace.notes[0].body);
  assert.equal(stored.simulationOnly, true);
  assert.equal(stored.cashBalance, 50000);
  assert.deepEqual(stored.openPositions, latestSnapshot.portfolio.openPositions);
  assert.equal(Object.hasOwn(stored, 'closedPositions'), false);
  const connect = html.match(/async function connectAureus\(\) \{([\s\S]*?)\n    \}/);
  const fetch = html.match(/async function fetchAureusSimulatorInputs\(\) \{([\s\S]*?)\n    \}/);
  assert.ok(connect);
  assert.ok(fetch);
  assert.match(connect[1], /ensureAureusWorkspace/);
  assert.match(connect[1], /await fetchAureusSimulatorInputs\(\)/);
  assert.match(fetch[1], /upsertAureusWorkspaceSnapshot/);

  integration.removeAureusWorkspaceSnapshot(workspaces);
  assert.equal(workspace.notes.length, 0);
});

test('keeps NIDI and Aureus authentication sessions separate', () => {
  assert.match(html, /firebase\.initializeApp\(AUREUS_FIREBASE_CONFIG, 'aureus'\)/);
  assert.match(html, /aureusConnection\.auth = app\.auth\(\)/);
  assert.match(html, /if \(nidiUserChanged\) \{\s*await resetAureusForNidiUserChange\(\);/);
  const loadWorkspaces = html.match(/async function loadFromFirestore\(uid\) \{([\s\S]*?)\n    \}/);
  assert.ok(loadWorkspaces);
  assert.match(loadWorkspaces[1], /fbAuth\.currentUser\.uid !== uid/);
  assert.match(loadWorkspaces[1], /await saveState\(\)/);
  const connect = html.match(/async function connectAureus\(\) \{([\s\S]*?)\n    \}/);
  assert.ok(connect);
  assert.match(connect[1], /if \(nidiWorkspaceLoading\)/);
  const reset = html.match(/async function resetAureusForNidiUserChange\(\) \{([\s\S]*?)\n    \}/);
  assert.ok(reset);
  assert.doesNotMatch(reset[1], /requestAureusEndpoint/);
  assert.match(reset[1], /removeAureusWorkspaceSnapshot/);
  const disconnect = html.match(/async function disconnectAureus\(\) \{([\s\S]*?)\n    \}/);
  assert.ok(disconnect);
  assert.match(disconnect[1], /auth\.signOut\(\)/);
  assert.doesNotMatch(disconnect[1], /fbAuth\.signOut\(\)/);
});

test('accepts empty open positions but rejects non-simulation responses', () => {
  const empty = snapshot();
  empty.portfolio.openPositions = [];
  assert.deepEqual(integration.validateSimulatorSnapshot(empty).portfolio.openPositions, []);

  for (const change of [
    { schemaVersion: '2.0' },
    { source: 'other' },
    { dataType: 'portfolio' },
    { simulationOnly: false },
    { retrievedAt: 'not-a-timestamp' },
    { snapshotUpdatedAt: 'not-a-timestamp' }
  ]) {
    assert.throws(() => integration.validateSimulatorSnapshot(snapshot(change)));
  }
});

test('rejects invalid cash and open-position values', () => {
  const invalidCash = snapshot();
  invalidCash.portfolio.cashBalance = '98000';
  assert.throws(() => integration.validateSimulatorSnapshot(invalidCash));

  const invalidPosition = snapshot();
  invalidPosition.portfolio.openPositions[0].qty = 0;
  assert.throws(() => integration.validateSimulatorSnapshot(invalidPosition));
});

test('cash only targets supported Trader risk calculators', () => {
  const targets = integration.getPrefillTargets(calculators, 'capital');
  assert.deepEqual(targets.map((target) => target.id), ['position-size', 'kelly-criterion', 'margin-leverage']);
  const values = integration.buildPrefillValues(calculators, snapshot(), 'capital', 'position-size');
  assert.deepEqual(values, { capital: 98000 });
  assert.deepEqual(
    integration.buildPrefillValues(calculators, snapshot(), 'capital', 'margin-leverage'),
    { margin: 98000 }
  );
  const zeroCash = snapshot();
  zeroCash.portfolio.cashBalance = 0;
  assert.deepEqual(
    integration.buildPrefillValues(calculators, zeroCash, 'capital', 'position-size'),
    { capital: 0 }
  );
});

test('open positions prefill only matching quantity and entry fields', () => {
  const values = integration.buildPrefillValues(calculators, snapshot(), 'position', 'stock-pnl', 0);
  assert.deepEqual(values, { buy: 100, qty: 2 });
  assert.deepEqual(
    integration.buildPrefillValues(calculators, snapshot(), 'position', 'position-size', 0),
    { entry: 100 }
  );
  assert.deepEqual(
    integration.buildPrefillValues(calculators, snapshot(), 'position', 'margin-leverage', 0),
    { entry: 100 }
  );
  assert.equal(
    integration.buildPrefillValues(calculators, snapshot(), 'position', 'stock-pnl', 1),
    null
  );
});

test('cancelled confirmation never changes calculator values', () => {
  const calculator = calculators[0];
  assert.equal(integration.applyConfirmedPrefill(calculator, { capital: 98000 }, false), false);
  assert.equal(calculator.fields[0].val, 500000);

  assert.equal(integration.applyConfirmedPrefill(calculator, { capital: 98000 }, true), true);
  assert.equal(calculator.fields[0].val, 98000);
});

test('marks only unchanged inputs that still use simulator values', () => {
  const applied = {
    'position-size': { values: { capital: 98000, entry: 100 } }
  };
  assert.equal(
    integration.hasAppliedSimulatorValues(applied, 'position-size', { capital: 98000, entry: 100 }),
    true
  );
  assert.equal(
    integration.hasAppliedSimulatorValues(applied, 'position-size', { capital: 100000, entry: 100 }),
    true
  );
  assert.equal(
    integration.hasAppliedSimulatorValues(applied, 'position-size', { capital: 100000, entry: 250 }),
    false
  );
});

test('maps endpoint and network failures to explicit messages', () => {
  assert.match(integration.getHttpErrorMessage(401), /both sign-in tokens/i);
  assert.match(integration.getHttpErrorMessage(403), /email addresses are not displayed/i);
  assert.match(integration.getHttpErrorMessage(404), /not deployed/i);
  assert.match(integration.getHttpErrorMessage(503), /unavailable/i);
  assert.match(integration.getNetworkErrorMessage(), /CORS allowlist/i);
});

test('Aureus manual JSON import is removed while the general AI importer remains', () => {
  assert.doesNotMatch(html, /aureus-import-text|btn-import-aureus-confirm|Aureus manual import/);
  assert.doesNotMatch(html, /value="aureus-teal\.vercel\.app"/);
  assert.match(html, /id="import-ai-text"/);
  assert.match(html, /id="btn-confirm-ai-import"/);
});

test('disconnect clears auth and imported simulator state', () => {
  const connection = { user: { uid: 'user-1' }, snapshot: snapshot(), applied: { capital: 98000 } };
  integration.clearConnectionData(connection);
  assert.deepEqual(connection, { user: null, snapshot: null, applied: null });
});

test('disconnect restores unchanged imported inputs but preserves later user edits', () => {
  const calculator = {
    id: 'stock-pnl',
    fields: [
      { key: 'buy', val: 75 },
      { key: 'qty', val: 2 }
    ]
  };
  integration.restoreAppliedValues([calculator], {
    'stock-pnl': {
      values: { buy: 100, qty: 2 },
      previousValues: { buy: 1240, qty: 100 }
    }
  });
  assert.deepEqual(calculator.fields.map((field) => field.val), [75, 100]);
});

test('disconnect invalidates any in-flight fetch request', () => {
  const connection = { user: { uid: 'user-1' }, requestId: 4 };
  assert.equal(integration.isCurrentRequest(connection, 4), true);
  connection.requestId++;
  integration.clearConnectionData(connection);
  assert.equal(integration.isCurrentRequest(connection, 4), false);
});

test('abandoning an import clears the fetched snapshot and invalidates its request', () => {
  const connection = {
    user: { uid: 'aureus-user' },
    snapshot: snapshot(),
    applied: { 'position-size': { values: { capital: 98000 } } },
    requestId: 7
  };
  integration.clearFetchedSnapshot(connection);
  assert.equal(connection.snapshot, null);
  assert.equal(connection.requestId, 8);
  assert.equal(connection.user.uid, 'aureus-user');
  assert.deepEqual(connection.applied, { 'position-size': { values: { capital: 98000 } } });
  assert.match(html, /addEventListener\('click', abandonAureusImportFlow\)/);
});

test('application requires a separate explicit confirmation without Aureus JSON import', () => {
  assert.match(html, /window\.confirm\(\s*`Apply simulated Aureus data/);
  assert.match(html, /id="btn-aureus-apply"/);
  assert.doesNotMatch(html, /btn-import-aureus-confirm/);
});
