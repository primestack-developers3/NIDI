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

  function applyLinkResponse(connection, action, succeeded) {
    if (action !== 'link' && action !== 'unlink') {
      throw new Error('Unsupported Aureus link action.');
    }
    if (!succeeded) return connection.linkStatus;
    connection.linkStatus = action === 'link' ? 'linked' : 'unlinked';
    return connection.linkStatus;
  }

  function getLinkStatusMessage(status) {
    if (status === 'linked') {
      return 'Linked to Aureus. This is persistent authorization; it does not mean NIDI is online.';
    }
    if (status === 'unlinked') return 'Not linked to Aureus.';
    return 'Link status unknown. Choose Connect to request the persistent link.';
  }

  function getLinkHttpErrorMessage(status) {
    if (status === 401) return 'One or both sign-in tokens were rejected or expired. Sign in to NIDI and Aureus again; link status was not changed.';
    if (status === 403) return 'Aureus denied the link request. Verify both sign-in sessions, matching email claims, and the allowed NIDI origin. Email addresses are not displayed; link status was not changed.';
    if (status === 404) return 'Aureus did not confirm the link change (404). The endpoint may not be deployed; link status was not changed.';
    if (status >= 500) return 'Aureus could not confirm the link change. Link status was not changed.';
    return 'Aureus could not confirm the link change (HTTP ' + status + '). Link status was not changed.';
  }

  function ensureAureusWorkspace(workspaces) {
    let workspace = workspaces.find((item) =>
      item && (item.aureusManaged === true ||
        (typeof item.name === 'string' && item.name.trim().toLowerCase() === 'aureus'))
    );
    if (!workspace) {
      let id = 'ws-aureus';
      let suffix = 2;
      while (workspaces.some((item) => item && item.id === id)) {
        id = 'ws-aureus-' + suffix++;
      }
      workspace = {
        id,
        name: 'Aureus',
        company: 'Aureus Simulator',
        currency: '$',
        mode: 'trader',
        aureusManaged: true,
        updatedAt: 'Just now',
        savedCalcs: [],
        notes: [],
        meetings: []
      };
      workspaces.push(workspace);
    }

    workspace.name = 'Aureus';
    workspace.company = 'Aureus Simulator';
    workspace.mode = 'trader';
    workspace.currency = '$';
    workspace.aureusManaged = true;
    workspace.savedCalcs = Array.isArray(workspace.savedCalcs) ? workspace.savedCalcs : [];
    workspace.notes = Array.isArray(workspace.notes) ? workspace.notes : [];
    workspace.meetings = Array.isArray(workspace.meetings) ? workspace.meetings : [];
    return workspace;
  }

  function removeAureusWorkspaceSnapshot(workspaces) {
    workspaces.forEach((workspace) => {
      if (Array.isArray(workspace.notes)) {
        workspace.notes = workspace.notes.filter((note) => note.id !== 'aureus-simulator-inputs');
      }
    });
  }

  function upsertAureusWorkspaceSnapshot(workspaces, snapshot) {
    const workspace = ensureAureusWorkspace(workspaces);
    const note = {
      id: 'aureus-simulator-inputs',
      title: 'Aureus Simulator Inputs',
      tag: 'Simulation only',
      body: JSON.stringify({
        source: 'aureus',
        dataType: 'simulated_portfolio',
        simulationOnly: true,
        currency: snapshot.currency,
        retrievedAt: snapshot.retrievedAt,
        snapshotUpdatedAt: snapshot.snapshotUpdatedAt,
        cashBalance: snapshot.portfolio.cashBalance,
        openPositions: snapshot.portfolio.openPositions
      }, null, 2),
      updatedAt: new Date().toISOString()
    };
    const existingIndex = workspace.notes.findIndex((item) => item.id === note.id);
    if (existingIndex === -1) {
      workspace.notes.unshift(note);
    } else {
      workspace.notes[existingIndex] = note;
    }
    workspace.updatedAt = 'Just now';
    return workspace;
  }

  function isIsoTimestamp(value) {
    return typeof value === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
      Number.isFinite(Date.parse(value));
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

    const openPositions = payload.portfolio.openPositions.map((position) => {
      if (!position || typeof position !== 'object' ||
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

  function getPrefillTargets(calculators, sourceType) {
    const mapping = FIELD_MAPS[sourceType];
    if (!mapping) return [];

    return calculators
      .filter((calculator) => calculator.mode === 'trader' && mapping[calculator.id])
      .map((calculator) => {
        const fields = mapping[calculator.id];
        const availableFields = calculator.fields
          .filter((field) => Object.prototype.hasOwnProperty.call(fields, field.key))
          .map((field) => field.key);
        return availableFields.length
          ? { id: calculator.id, name: calculator.name, fields: availableFields }
          : null;
      })
      .filter(Boolean);
  }

  function buildPrefillValues(calculators, snapshot, sourceType, calculatorId, positionIndex) {
    const target = getPrefillTargets(calculators, sourceType)
      .find((item) => item.id === calculatorId);
    if (!target) return null;

    const calculator = calculators.find((item) => item.id === calculatorId);
    const mapping = FIELD_MAPS[sourceType][calculatorId];
    const source = sourceType === 'capital'
      ? { cashBalance: snapshot.portfolio.cashBalance }
      : snapshot.portfolio.openPositions[positionIndex];
    if (!source) return null;

    return target.fields.reduce((values, fieldKey) => {
      values[fieldKey] = source[mapping[fieldKey]];
      return values;
    }, {});
  }

  function applyConfirmedPrefill(calculator, values, confirmed) {
    if (!confirmed || !calculator || !values) return false;
    let updated = false;
    calculator.fields.forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(values, field.key)) {
        field.val = values[field.key];
        updated = true;
      }
    });
    return updated;
  }

  function hasAppliedSimulatorValues(applied, calculatorId, values) {
    const record = applied && applied[calculatorId];
    if (!record || !record.values) return false;
    return Object.keys(record.values).some((key) =>
      Object.prototype.hasOwnProperty.call(values, key) &&
      values[key] === record.values[key]
    );
  }

  function getHttpErrorMessage(status) {
    if (status === 401) return 'One or both sign-in tokens expired or were rejected. Sign in to NIDI and Aureus again, then retry.';
    if (status === 403) return 'Aureus denied this request. Verify both sign-in sessions are active and include email claims, the accounts match, and this NIDI origin is authorized. Email addresses are not displayed.';
    if (status === 404) return 'No saved Aureus simulator snapshot was found, or the Aureus endpoint is not deployed. No data was imported.';
    if (status >= 500) return 'The Aureus service is unavailable. Try again later.';
    return 'Aureus could not provide simulator inputs (HTTP ' + status + ').';
  }

  function getNetworkErrorMessage() {
    return 'Could not reach Aureus. Check the network, endpoint deployment, and CORS allowlist.';
  }

  function clearConnectionData(connection) {
    connection.user = null;
    connection.snapshot = null;
    connection.applied = null;
  }

  function clearFetchedSnapshot(connection) {
    connection.requestId++;
    connection.snapshot = null;
  }

  function restoreAppliedValues(calculators, applied) {
    if (!applied) return;
    Object.keys(applied).forEach((calculatorId) => {
      const record = applied[calculatorId];
      const calculator = calculators.find((item) => item.id === calculatorId);
      if (!calculator) return;
      calculator.fields.forEach((field) => {
        if (Object.prototype.hasOwnProperty.call(record.values, field.key) &&
            Object.prototype.hasOwnProperty.call(record.previousValues, field.key) &&
            field.val === record.values[field.key]) {
          field.val = record.previousValues[field.key];
        }
      });
    });
  }

  function isCurrentRequest(connection, requestId) {
    return connection.requestId === requestId && !!connection.user;
  }

  return {
    buildSimulatorRequestHeaders,
    applyLinkResponse,
    getLinkStatusMessage,
    getLinkHttpErrorMessage,
    ensureAureusWorkspace,
    removeAureusWorkspaceSnapshot,
    upsertAureusWorkspaceSnapshot,
    validateSimulatorSnapshot,
    getPrefillTargets,
    buildPrefillValues,
    applyConfirmedPrefill,
    hasAppliedSimulatorValues,
    getHttpErrorMessage,
    getNetworkErrorMessage,
    clearConnectionData,
    clearFetchedSnapshot,
    restoreAppliedValues,
    isCurrentRequest
  };
});
