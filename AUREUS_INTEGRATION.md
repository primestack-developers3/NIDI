# Aureus and NIDI: current connection status

NIDI does not currently have a verified Aureus OAuth flow or authenticated Aureus API. The earlier browser-side proposal relied on unverified Cloud Function routes; the repository contains no Aureus backend, and the previous integration notes recorded a platform 404. NIDI no longer displays a connected state or tries those routes. Aureus sign-in inside the Aureus app is separate from signing in to NIDI.

## Live deployment check — 2026-12-13

- `https://nidi-drab.vercel.app/` and `https://aureus-teal.vercel.app/` both loaded. The live NIDI Aureus panel says the integration is manual-import-only; it does not claim that holdings are connected.
- An unauthenticated `GET` to the previously documented simulator-portfolio route and an unauthenticated `OPTIONS` preflight to the previously documented NIDI-link route both returned HTTP 404. No Aureus data was requested with credentials, imported, or saved.
- Aureus's sign-in page displayed “Firebase connected,” but no sign-in was attempted. NIDI's sign-in button rendered, but no sign-in was attempted there either. The NIDI Firebase web config identifies the `nidi-financial-calculator` project; browser Firebase config is public client configuration, not proof of valid sign-in or private data access. This check does not verify authorized domains, Firestore security rules, or authenticated access.

## Manual fallback

In NIDI, open **Aureus options → Import JSON manually**, choose the active workspace, and paste the exported JSON. NIDI saves the original text as an unverified workspace note. It does not parse the JSON, verify its origin, identify holdings, or apply values to calculators. This is a note-taking fallback, not an authenticated data import.

## NIDI account and saved data

- NIDI's Google sign-in uses Firebase Authentication in the NIDI project configured in `index.html` (`nidi-financial-calculator`). The browser stores workspace state under a UID-specific local key (or a separate guest key).
- When signed in, NIDI reads/writes `nidi_users/{uid}` using the current Firebase Auth UID and checks that it matches the UI account. Firestore errors are reported in the UI; a local-only save is not presented as a successful cloud save.
- The repository does not include Firestore security rules or a deployed Firebase project to validate. In Firebase Console → Firestore Database → Rules, keep access private and ensure a user can read/write only their own `nidi_users/{uid}` document (for example, require `request.auth != null && request.auth.uid == uid`). Never use public access rules.
- The built-in workspaces, example saved calculations/trades, calculator defaults, and derived results are demo/simulated content. There is no live market-price feed, brokerage holdings import, or leaderboard persistence in this repository. Signed-in workspace notes, meetings, and saved calculator summaries are stored under that NIDI UID when Firestore writes succeed.

## Firebase Console setup

No Firebase sign-in failure was supplied or reproduced, so do not change Firebase settings speculatively. For NIDI Google sign-in, select the NIDI Firebase project and verify:

1. Authentication → Sign-in method: Google is enabled and its support email is configured.
2. Authentication → Settings → Authorized domains: the exact hostname serving NIDI is listed (host only, no scheme or path). Add a local hostname only if you use it.
3. Firestore Database → Rules: signed-in users are restricted to their own UID document as above.

These are checks, not a diagnosis. If NIDI sign-in fails, provide its exact on-screen Firebase error code and the deployed NIDI URL. Do not send passwords, tokens, or secrets. Do not change Aureus Firebase settings to troubleshoot NIDI sign-in.

## Smallest safe path to real integration

The Aureus owner would need to provide and deploy a documented authentication/consent flow and a secure server-side API that verifies the authenticated NIDI identity, authorizes access to only the matching Aureus user's simulator data, and returns explicitly simulation-labeled data. NIDI cannot safely infer endpoints, scopes, fields, or real holdings from the current repository. Until that exists and is end-to-end verified, use manual JSON note import.
