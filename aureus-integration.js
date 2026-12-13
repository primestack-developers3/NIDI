(function (root, factory) {
  const integration = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = integration;
  }
  root.NidiAureusIntegration = integration;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const FIELD_MAPS = {
    capital: {
      'position-size': { capital: 'cashBalance' },
      'kelly-criterion': { capital: 'cashBalance' },
      'margin-leverage': { margin: 'cashBalance' }
    },
    position: {
      'position-size': { entry: 'avgPrice' },
      'stock-pnl': { buy: 'avgPrice', qty: 'qty' },
      'margin-leverage': { entry: 'avgPrice' }
    }
  };

  function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function isIsoTimestamp(value) {
    return typeof value === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
      Number.isFinite(Date.parse(value));
  }

  function buildSimulatorRequestHeaders(aureusToken, nidiToken) {
    if (typeof aureusToken !== 'string' || !aureusToken.trim() ||
        typeof nidiToken !== 'string' || !nidiToken.trim()) {
      throw new Error('Both NIDI and Aureus sign-in tokens are required.');
    }

    return {
      Authorization: `Bearer ${aureusToken}`,
      'X-NIDI-ID-Token': nidiToken,
      Accept: 'application/json'
    };
  }

  function validateSimulatorSnapshot(payload) {
    if (!payload || typeof payload !== 'object' ||
        payload.schemaVersion !== '1.0' ||
        payload.source !== 'aureus' ||
        payload.dataType !== 'simulated_portfolio' ||
        payload.simulationOnly !== true ||
        payload.currency !== 'USD' ||
        !isIsoTimestamp(payload.retrievedAt) ||
        !(payload.snapshotUpdatedAt === null || isIsoTimestamp(payload.snapshotUpdatedAt)) ||
        !payload.portfolio || typeof payload.portfolio !== 'object' ||
        !isFiniteNumber(payload.portfolio.cashBalance) ||
        payload.portfolio.cashBalance < 0 ||
        !Array.isArray(payload.portfolio.openPositions)) {
      throw new Error('Aureus returned an unsupported simulator response.');
    }

    const openPositions = payload.portfolio.openPositions.map(position => {
      if (!position || typeof position !== 'object' || Array.isArray(position) ||
          typeof position.symbol !== 'string' || !position.symbol.trim() ||
          typeof position.name !== 'string' || !position.name.trim() ||
          typeof position.type !== 'string' || !position.type.trim() ||
          !isFiniteNumber(position.qty) || position.qty <= 0 ||
          !isFiniteNumber(position.avgPrice) || position.avgPrice < 0) {
        throw new Error('Aureus returned an invalid open position.');
      }

      return {
        symbol: position.symbol,
        name: position.name,
        type: position.type,
        qty: position.qty,
        avgPrice: position.avgPrice
      };
    });

    return {
      schemaVersion: payload.schemaVersion,
      source: payload.source,
      dataType: payload.dataType,
      simulationOnly: true,
      currency: payload.currency,
      retrievedAt: payload.retrievedAt,
      snapshotUpdatedAt: payload.snapshotUpdatedAt,
      portfolio: {
        cashBalance: payload.portfolio.cashBalance,
        openPositions
      }
    };
  }

  function ensureAureusWorkspace(workspaces) {
    if (!Array.isArray(workspaces)) {
      throw new Error('NIDI workspaces are unavailable.');
    }

    let workspace = workspaces.find(item => item && item.aureusManaged === true);
    if (!workspace) {
      let id = 'ws-aureus';
      let suffix = 2;
      while (workspaces.some(item => item && item.id === id)) {
        id = `ws-aureus-${suffix++}`;
      }
      workspace = {
        id,
        name: 'Aureus Portfolio',
        company: 'Aureus Simulator',
        currency: '$',
        mode: 'trader',
        aureusManaged: true,
        updatedAt: 'Just now',
        savedCalcs: [],
        notes: [],
        meetings: [],
        calcInputs: {}
      };
      workspaces.push(workspace);
    }

    workspace.currency = '$';
    workspace.mode = 'trader';
    workspace.aureusManaged = true;
    if (typeof workspace.name !== 'string' || !workspace.name.trim()) {
      workspace.name = 'Aureus Portfolio';
    }
    workspace.savedCalcs = Array.isArray(workspace.savedCalcs) ? workspace.savedCalcs : [];
    workspace.notes = Array.isArray(workspace.notes) ? workspace.notes : [];
    workspace.meetings = Array.isArray(workspace.meetings) ? workspace.meetings : [];
    workspace.calcInputs = workspace.calcInputs && typeof workspace.calcInputs === 'object' &&
      !Array.isArray(workspace.calcInputs)
      ? workspace.calcInputs
      : {};
    return workspace;
  }

  function getPrefillTargets(calculators, sourceType, positionType) {
    const mapping = FIELD_MAPS[sourceType];
    if (!mapping) return [];

    return calculators
      .filter(calculator => calculator.mode === 'trader' && mapping[calculator.id] &&
        !(sourceType === 'position' && calculator.id === 'stock-pnl' && positionType !== 'STOCK'))
      .map(calculator => {
        const fields = mapping[calculator.id];
        const availableFields = calculator.fields
          .filter(field => Object.prototype.hasOwnProperty.call(fields, field.key))
          .map(field => field.key);
        return availableFields.length
          ? { id: calculator.id, name: calculator.name, fields: availableFields }
          : null;
      })
      .filter(Boolean);
  }

  function buildPrefillValues(calculators, snapshot, sourceType, calculatorId, positionIndex) {
    const position = sourceType === 'position' &&
      snapshot && snapshot.portfolio &&
      snapshot.portfolio.openPositions[positionIndex];
    const target = getPrefillTargets(calculators, sourceType, position && position.type)
      .find(item => item.id === calculatorId);
    if (!target || !snapshot || !snapshot.portfolio) return null;

    const source = sourceType === 'capital'
      ? { cashBalance: snapshot.portfolio.cashBalance }
      : position;
    if (!source) return null;

    const mapping = FIELD_MAPS[sourceType][calculatorId];
    return target.fields.reduce((values, fieldKey) => {
      values[fieldKey] = source[mapping[fieldKey]];
      return values;
    }, {});
  }

  function getHttpErrorMessage(status, errorCode) {
    if (status === 401) {
      return 'One or both Firebase sessions expired or were rejected. Sign in to NIDI and Aureus again.';
    }
    if (status === 403 && errorCode === 'google_identity_mismatch') {
      return 'Use the same Google account in NIDI and Aureus. The account must have a verified email.';
    }
    if (status === 403 && errorCode === 'nidi_connection_not_linked') {
      return 'Connect NIDI to Aureus before loading simulator data.';
    }
    if (status === 403) {
      return 'Aureus denied the request. Check the account, connection, and allowed website origin.';
    }
    if (status === 404 && errorCode === 'simulator_snapshot_not_found') {
      return 'Aureus has no saved simulator snapshot for this account yet.';
    }
    if (status === 404) {
      return 'The Aureus simulator API is not deployed or did not recognize the route.';
    }
    if (status >= 500) {
      return 'The Aureus service is unavailable. Try again later.';
    }
    return `Aureus could not provide simulator inputs (HTTP ${status}).`;
  }

  function getLinkHttpErrorMessage(status, errorCode) {
    if (status === 404) {
      return 'The Aureus connection API is not deployed or did not recognize the route.';
    }
    return getHttpErrorMessage(status, errorCode);
  }

  function getLinkStatusMessage(status) {
    if (status === 'linked') return 'Linked to Aureus. Simulator data refreshes while this panel is open.';
    if (status === 'unlinked') return 'Not linked to Aureus.';
    return 'Link status unknown. Sign in to NIDI and connect to check authorization.';
  }

  function getNetworkErrorMessage() {
    return 'Could not reach the Aureus service. Check your connection and try again.';
  }

  function isCurrentRequest(connection, requestId) {
    return connection.requestId === requestId && !!connection.user;
  }

  return {
    buildSimulatorRequestHeaders,
    validateSimulatorSnapshot,
    ensureAureusWorkspace,
    getPrefillTargets,
    buildPrefillValues,
    getHttpErrorMessage,
    getLinkHttpErrorMessage,
    getLinkStatusMessage,
    getNetworkErrorMessage,
    isCurrentRequest
  };
});
