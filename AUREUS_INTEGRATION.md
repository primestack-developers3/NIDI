# NIDI and Aureus simulator inputs

NIDI can optionally sign in to Aureus, fetch the signed-in user's simulator snapshot, and explicitly apply compatible values to Trader calculators. These are simulator inputs only; they are not brokerage holdings or company financial data.

## Before end-to-end testing

1. Deploy the Aureus HTTPS Function that serves:
   `https://us-central1-aerues-d317c.cloudfunctions.net/api/v1/me/simulator-portfolio`
2. In Aureus Firebase Console, enable Google sign-in and add `nidi-drab.vercel.app` and `127.0.0.1` under Authentication → Settings → Authorized domains.
3. Configure the Aureus Function CORS allowlist for exactly:
   - `https://nidi-drab.vercel.app`
   - `http://127.0.0.1:5500`
4. Serve the local NIDI page from `http://127.0.0.1:5500`; opening the HTML directly with `file://` does not provide an allowed CORS origin.

No Aureus deployment or Firebase Console settings were changed as part of the NIDI work. Until the Function is deployed and Firebase Auth domains are configured, connection or fetch attempts may fail; NIDI displays those failures instead of claiming the integration works.

## User flow and data boundaries

- The Aureus connection uses a separate named Firebase app and in-memory Auth persistence. It does not replace NIDI's Firebase app or sign-in.
- Connecting only signs in to Aureus. The user must separately request simulator inputs and then explicitly confirm before values replace calculator inputs.
- Simulated cash can prefill capital/collateral for Trader risk calculators. Open positions can prefill matching entry/buy-price and quantity fields. Closed positions are ignored.
- A USD Trader workspace is required so calculator results keep the correct currency.
- Imported snapshots and tokens are not saved to NIDI storage. Disconnect clears the imported snapshot, connection state, and unchanged imported calculator inputs. The user's existing manual JSON import remains available.
- A user may still explicitly save a calculation using NIDI's existing save action; its summary is labeled as using Aureus simulator input.

## Focused tests

Run with Node.js:

```powershell
node --test tests/aureus-integration.test.cjs
```
