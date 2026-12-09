# iOS and Android release checks — December 9, 2026

Source validation is not a release approval, a signed build, nor proof that a notification appeared on a phone.

## iOS release blockers

- Match the candidate to its **authorized Gateway**. Test authenticated consent capabilities and explicit acceptance, decline (no third-party dispatch), revocation, changed recipient/revision, model fallback, durable scheduling and paired flows. Apple requires explicit permission before sharing personal data with third-party AI ([Guidelines 5.1.2](https://developer.apple.com/app-store/review/guidelines/)).
- Verify **Delete Account** directly in the app, below Sign Out. Use a disposable Apple-sign-in account: confirm pending versus truly complete, token revocation and old-session rejection, scoped cleanup, and retained legal billing records. Preserve user-owned GitHub archives as disclosed. Confirm native signup/Apple/Google, Hide My Email, trial, and hooks for the chosen age policy. [Apple in-app deletion](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/).
- Verify StoreKit products, localized prices, paywall renewal terms, Restore Purchases, standard EULA and Privacy links; confirm App Store Connect age questionnaire, terms, privacy disclosures and reviewer account/instructions are consistent with the signed app. Verify system photo picker does not request whole-library access. [Complete review guidance](https://developer.apple.com/help/app-review/before-submitting-for-review/complete-review).
- Confirm the configured Expo project and APNs credential apply to the production bundle and its distribution profile. On a physical TestFlight device verify both independently: (a) local exact-time reminder and (b) Gateway result alert while open, locked/backgrounded and swiped away; verify tap opens the correct task chat, no private task text on lock screen and denied authorization still allows app functionality. Settings' local test is not a remote push; an Expo token/ticket or provider receipt alone is not proof of display. [Expo delivery receipts](https://docs.expo.dev/push-notifications/sending-notifications/).

## Android release blockers

- Verify the correct production Firebase package and approved private sender/poller and identity, authenticated Gateway notification capability, global installation ownership and revocation, and a signed Play-internal device result alert after background/swipe-away. Local reminder/channel permission is its own test, not FCM proof. Check ordinary sign-out/rebind and a revoked old account with generic lock-screen copy, durable result preserved, and deep link to the current account's chat.
- Test both platforms with push permission denied and callbacks interrupted. Planner/Chat History should still show actual verified results. Do not claim delivery from background polling or from a UI badge alone.

No build or distribution until approved. Reviewers should be given precise navigation for the above flows and approved synthetic account access, not a live admin account or production credentials.
