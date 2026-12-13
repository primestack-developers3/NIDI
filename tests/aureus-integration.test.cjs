const test = require('node:test');
const assert = require('node:assert/strict');
const integration = require('../aureus-integration.js');

const calculators = [
  {
    id: 'position-size',
    name: 'Position Size',
    mode: 'trader',
    fields: [{ key: 'capital' }, { key: 'entry' }]
  },
  {
    id: 'stock-pnl',
    name: 'Stock P&L',
    mode: 'trader',
    fields: [{ key: 'buy' }, { key: 'qty' }]
  },
  {
    id: 'profit-margin',
    name: 'Profit Margin',
    mode: 'casual',
    fields: [{ key: 'capital' }]
  }
];

function snapshot(overrides = {}) {
  return {
    schemaVersion: '1.0',
    source: 'aureus',
    dataType: 'simulated_portfolio',
    simulationOnly: true,
    currency: 'USD',
    retrievedAt: '2026-12-13T10:00:00.000Z',
    snapshotUpdatedAt: '2026-12-13T09:59:00.000Z',
    portfolio: {
      cashBalance: 12000,
      openPositions: [{
        symbol: 'ABC',
        name: 'Example Inc.',
        type: 'STOCK',
        qty: 4,
        avgPrice: 125
      }],
      unrelated: 'must not be copied'
    },
    ...overrides
  };
}

test('Aureus API requests require both Firebase tokens and never put them in the URL', () => {
  assert.deepEqual(integration.buildSimulatorRequestHeaders('a-token', 'n-token'), {
    Authorization: 'Bearer a-token',
    'X-NIDI-ID-Token': 'n-token',
    Accept: 'application/json'
  });
  assert.throws(() => integration.buildSimulatorRequestHeaders('', 'n-token'), /Both NIDI and Aureus/);
});

test('only validated simulated cash and open positions are accepted', () => {
  const validated = integration.validateSimulatorSnapshot(snapshot());
  assert.deepEqual(validated.portfolio, {
    cashBalance: 12000,
    openPositions: [{
      symbol: 'ABC',
      name: 'Example Inc.',
      type: 'STOCK',
      qty: 4,
      avgPrice: 125
    }]
  });
  assert.throws(
    () => integration.validateSimulatorSnapshot(snapshot({ simulationOnly: false })),
    /unsupported simulator response/
  );
  assert.throws(
    () => integration.validateSimulatorSnapshot(snapshot({
      portfolio: { cashBalance: 12000, openPositions: [{ symbol: 'ABC', qty: 0 }] }
    })),
    /invalid open position/
  );
});

test('cash and position values map only to compatible Trader calculator fields', () => {
  const validated = integration.validateSimulatorSnapshot(snapshot());
  assert.deepEqual(
    integration.buildPrefillValues(calculators, validated, 'capital', 'position-size', 0),
    { capital: 12000 }
  );
  assert.deepEqual(
    integration.buildPrefillValues(calculators, validated, 'position', 'stock-pnl', 0),
    { buy: 125, qty: 4 }
  );
  assert.equal(
    integration.buildPrefillValues(calculators, validated, 'capital', 'profit-margin', 0),
    null
  );
  assert.equal(
    integration.buildPrefillValues(calculators, validated, 'position', 'stock-pnl', 4),
    null
  );
  const bondSnapshot = integration.validateSimulatorSnapshot(snapshot({
    portfolio: {
      cashBalance: 12000,
      openPositions: [{
        symbol: 'US10Y',
        name: 'US Treasury 10Y',
        type: 'BOND 24/7',
        qty: 2,
        avgPrice: 99
      }]
    }
  }));
  assert.equal(
    integration.buildPrefillValues(calculators, bondSnapshot, 'position', 'stock-pnl', 0),
    null
  );
  assert.deepEqual(
    integration.getPrefillTargets(calculators, 'position', 'BOND 24/7').map(target => target.id),
    ['position-size']
  );
});

test('Aureus workspace is dedicated and does not take over a user workspace', () => {
  const workspaces = [{
    id: 'user-aureus',
    name: 'Aureus',
    mode: 'casual',
    currency: '₹',
    savedCalcs: [],
    notes: [],
    meetings: []
  }];
  const workspace = integration.ensureAureusWorkspace(workspaces);
  assert.equal(workspaces.length, 2);
  assert.equal(workspaces[0].mode, 'casual');
  assert.equal(workspaces[0].currency, '₹');
  assert.equal(workspace.name, 'Aureus Portfolio');
  assert.equal(workspace.mode, 'trader');
  assert.equal(workspace.currency, '$');
  assert.equal(workspace.aureusManaged, true);
  assert.deepEqual(workspace.calcInputs, {});
  assert.equal(integration.ensureAureusWorkspace(workspaces), workspace);
  assert.equal(workspaces.length, 2);
});

test('connection errors distinguish an unlinked Google account from an unavailable API', () => {
  assert.match(
    integration.getHttpErrorMessage(403, 'google_identity_mismatch'),
    /same Google account/
  );
  assert.match(
    integration.getHttpErrorMessage(404, 'simulator_snapshot_not_found'),
    /no saved simulator snapshot/
  );
  assert.match(
    integration.getHttpErrorMessage(404),
    /API is not deployed/
  );
  assert.match(integration.getNetworkErrorMessage(), /could not reach the Aureus service/i);
});
