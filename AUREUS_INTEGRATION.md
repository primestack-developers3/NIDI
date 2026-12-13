# Aureus and NIDI simulator integration

NIDI's Aureus panel uses a Firebase Cloud Function in the Aureus project to read the signed-in Aureus user's persisted simulator portfolio. The API verifies both Firebase ID tokens and requires the same verified Google provider identity in each project. Only simulated cash and open positions are exposed; this is not brokerage access or real holdings.

## Rollout status — 2026-12-13

- Both deployed home pages load, but the live NIDI site has not received the current integration changes. The previously documented Cloud Function route returned HTTP 404.
- The Aureus Cloud Function backend and NIDI client flow now exist in the local repositories, but production deployment is still required. The Firebase CLI is not authenticated in this environment, so no Firebase project settings or live services have been changed.
- Aureus's sign-in page reports Firebase connected, but authentication, Authorized Domains, and Firestore rules have not been verified by signing in. The NIDI Firebase web config is public browser configuration, not a private credential or proof of account access.

## Manual fallback

In NIDI, open **Aureus options → Manual JSON note** to save pasted text as an unverified workspace note. It is not parsed, verified, treated as holdings, or applied to calculations.

## NIDI account and saved data

- NIDI's Google sign-in uses Firebase Authentication in the NIDI project configured in `index.html` (`nidi-financial-calculator`). The browser stores workspace state under a UID-specific local key (or a separate guest key).
- When signed in, NIDI reads/writes `nidi_users/{uid}` using the current Firebase Auth UID and checks that it matches the UI account. Firestore errors are reported in the UI; a local-only save is not presented as a successful cloud save.
- The repository does not include Firestore security rules or a deployed Firebase project to validate. In Firebase Console → Firestore Database → Rules, keep access private and ensure a user can read/write only their own `nidi_users/{uid}` document (for example, require `request.auth != null && request.auth.uid == uid`). Never use public access rules.
- Aureus tokens and fetched portfolio snapshots are kept in memory only. Snapshot data is fetched while the Aureus panel is open and refreshes every 30 seconds; closing the panel or signing out clears it.
- Applying values requires explicit confirmation. Only selected calculator input values are saved in a dedicated USD Trader workspace named **Aureus Portfolio**; calculator inputs are isolated per workspace. The raw Aureus portfolio is never written to NIDI Firestore or local storage.
- The built-in workspace data and derived results are simulated content. There is no live brokerage feed or real holdings import.

## Firebase Console setup

Before production use, verify these settings in the Firebase consoles:

1. In both Firebase projects, Authentication → Sign-in method has Google enabled.
2. In both projects, Authentication → Settings → Authorized domains includes the deployed hostname that initiates Google sign-in. Aureus must include `nidi-drab.vercel.app`; add `127.0.0.1` only for local testing.
3. NIDI Firestore rules restrict access to each user's own `nidi_users/{uid}` document. Never use public rules.
4. Aureus Firestore rules keep the simulator portfolio private to the Aureus UID. The Cloud Function uses Admin SDK and reads only `users/{verifiedAureusUid}/portfolios/current`.

NIDI's Firebase web configuration is public client configuration. Do not put service-account keys, passwords, or ID tokens in either repository or send them in bug reports.

## Deployment

From the Aureus repository, run the focused tests and deploy the API after authenticating as a Firebase project deployer:

```powershell
cd functions
npm.cmd test
cd ..
firebase.cmd deploy --only functions:api --project aerues-d317c
```

In the Aureus Firebase Console, add `nidi-drab.vercel.app` to Authentication → Settings → Authorized domains. Deploy the NIDI repository to Vercel after the Aureus API and Firebase domains are configured. Verify unauthenticated preflight returns `204`, then test link, refresh, calculation, and unlink using authorized test accounts. Do not claim a live connection until those authenticated checks pass.
