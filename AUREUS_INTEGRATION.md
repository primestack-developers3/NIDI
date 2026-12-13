# NIDI and Aureus connection

NIDI can create a persistent Aureus authorization link, fetch the user's simulator snapshot, and explicitly apply compatible values to Trader calculators. The link is authorization only; it does not mean NIDI is open or online in the background. Simulator values are not brokerage holdings or company financial data.

## Before end-to-end testing

1. Deploy the Aureus HTTPS Function routes:
   - `POST` and `DELETE https://us-central1-aerues-d317c.cloudfunctions.net/api/v1/me/nidi-connection`
   - `GET https://us-central1-aerues-d317c.cloudfunctions.net/api/v1/me/simulator-portfolio`
2. In Aureus Firebase Console, enable Google sign-in and add `nidi-drab.vercel.app` and `127.0.0.1` under Authentication → Settings → Authorized domains.
3. Configure the Aureus CORS allowlist for exactly these origins:
   - `https://nidi-drab.vercel.app`
   - `http://127.0.0.1:5500`
   - `https://aureus-teal.vercel.app` (Aureus's own status button; NIDI requests originate only from the first two)
   The Function must answer unauthenticated `OPTIONS` preflight requests with the matching `Access-Control-Allow-Origin`, allow `GET`, `POST`, `DELETE`, and `OPTIONS`, and allow `Authorization`, `Accept`, and `X-NIDI-ID-Token`. CORS headers must also be present on responses, including errors.
4. Serve the local NIDI page from `http://127.0.0.1:5500`; opening the HTML directly with `file://` does not provide an allowed CORS origin.

The Aureus Function has not been deployed and its Firebase Authorized Domains have not been updated. The last reported smoke test returned a platform 404. No live endpoint request was made as part of this NIDI change; link and fetch functionality are not verified against the deployed service.

## User flow and data boundaries

- The Aureus connection uses a separate named Firebase app and in-memory Auth persistence. It does not replace NIDI's Firebase app or sign-in.
- Link creation, unlinking, and simulator fetch each obtain an ID token from both Firebase Auth users and send `Authorization: Bearer <Aureus ID token>` plus `X-NIDI-ID-Token: <NIDI ID token>`. NIDI does not send email or UID claims. Aureus verifies both tokens and their email claims. The browser automatically performs unauthenticated OPTIONS preflight; tokens are sent only on the corresponding POST, DELETE, or GET request.
- Link status begins as unknown because NIDI has no link-status read route. NIDI shows linked only after a successful POST and not linked only after a successful DELETE. Failed requests leave the displayed link state unchanged. A link remains until explicitly removed; changing NIDI or Aureus users clears local Aureus state and resets the displayed link status to unknown but does not silently DELETE the persistent link.
- After successful Connect, NIDI creates or reuses the Trader workspace named `Aureus` and automatically fetches the latest simulator snapshot. A successful validated fetch replaces one simulation-only workspace note containing cash balance and open-position fields supported by Trader calculators; closed positions are excluded. The Fetch/Refresh button remains available, and applying values to calculator inputs still requires separate confirmation.
- Simulated cash can prefill capital/collateral for Trader risk calculators. Open positions can prefill matching entry/buy-price and quantity fields. Closed positions are ignored.
- A USD Trader workspace is required so calculator results keep the correct currency.
- Tokens and in-memory fetched snapshots are not saved. The latest validated Trader inputs are saved in the Aureus workspace using NIDI's existing workspace persistence, replacing the prior snapshot note. Closing the import flow clears its in-memory snapshot; disconnecting clears the active session and unchanged applied inputs but keeps the explicitly saved workspace note. Changing NIDI users removes the local snapshot note and resets link status; the original user's Firestore workspace data remains scoped to that user. Disconnect signs out only the separate Aureus Auth instance. Aureus data can only enter through the authenticated connection; the separate general AI text importer remains available for non-Aureus sources.
- A user may still explicitly save a calculation using NIDI's existing save action; its summary is labeled as using Aureus simulator input.
- HTTP 401 asks the user to sign in again; 403 reports access denial without exposing email addresses; 404 is treated as a failed operation, not a successful link or empty import.

## Focused tests

Run with Node.js:

```powershell
node --test tests/aureus-integration.test.cjs
```

These are client-side tests only. NIDI has no server-side OPTIONS handler to test; Aureus must verify preflight behavior for the allowed origins after deployment.
