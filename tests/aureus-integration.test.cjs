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
  assert.match(integration.getHttpErrorMessage(401), /sign-in expired/i);
  assert.match(integration.getHttpErrorMessage(403), /denied access/i);
  assert.match(integration.getHttpErrorMessage(404), /not deployed/i);
  assert.match(integration.getHttpErrorMessage(503), /unavailable/i);
  assert.match(integration.getNetworkErrorMessage(), /CORS allowlist/i);
});

test('manual JSON import controls and handler remain available', () => {
  assert.match(html, /id="aureus-import-text"/);
  assert.match(html, /id="btn-import-aureus-confirm"/);
  assert.match(html, /document\.getElementById\('btn-import-aureus-confirm'\)\.addEventListener/);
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
