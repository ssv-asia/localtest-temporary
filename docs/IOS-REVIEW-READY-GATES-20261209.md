# iOS and Android release checks — December 9, 2026

Source validation is not a release approval, a signed build, nor proof that a notification appeared on a phone.

## iOS release blockers

- Match the candidate to its **authorized Gateway**. Test authenticated consent capabilities and explicit acceptance, decline (no third-party dispatch), revocation, changed recipient/revision, model fallback, durable scheduling and paired flows. Apple requires explicit permission before sharing personal data with third-party AI ([Guidelines 5.1.2](https://developer.apple.com/app-store/review/guidelines/)).
- Verify **Delete Account** directly in the app, below Sign Out. Use a disposable Apple-sign-in account: confirm pending versus truly complete, token revocation and old-session rejection, scoped cleanup, and retained legal billing records. Preserve user-owned GitHub archives as disclosed. Confirm native signup/Apple/Google, Hide My Email, trial, and hooks for the chosen age policy. [Apple in-app deletion](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/).
- Verify StoreKit products, localized prices, paywall renewal terms, Restore Purchases, standard EULA and Privacy links; confirm App Store Connect age questionnaire, terms, privacy disclosures and reviewer account/instructions are consistent with the signed app. Verify system photo picker does not request whole-library access. [Complete review guidance](https://developer.apple.com/help/app-review/before-submitting-for-review/complete-review).
- Confirm the configured Expo project and APNs credential apply to the production bundle and its distribution profile. On a physical TestFlight device verify both independently: (a) local exact-time reminder and (b) Gateway result alert while open, locked/backgrounded and swiped away; verify tap opens the correct task chat, no private task text on lock screen and denied authorization still allows app functionality. Settings' local test is not a remote push; an Expo token/ticket or provider receipt alone is not proof of display. [Expo delivery receipts](https://docs.expo.dev/push-notifications/sending-notifications/).

### Consent incident: TestFlight 14

Build 14 reached TestFlight before its production Gateway implemented authenticated capability discovery. The live `/account/capabilities` response was HTTP 404. A signed binary and passing fixture tests did not validate this dependency. The local Gateway repair is account-limited and disabled by default; it is not a production rollout.

Device feedback: On iPad, accepting the terms revealed Sign in with Apple. The user reached AI Data Sharing, where the flow stopped. In the next verification pass, include a fresh Apple sign-in as well as an existing session.

Before building again, use a disposable first-use account and an existing signed-in session against the exact Gateway configured in the candidate. Verify:

- Capability discovery is available and uses the same policy version as the disclosure. OpenRouter is named when in the verified recipient set; list actual downstream recipients and the data/purpose. Do not claim that no other provider receives data if routing allows it. Keep unreviewed routes outside consent-scoped iOS dispatch.
- Simple Chat and Cloud Agent both let the user review the notice from the compose flow. While the notice is open, declining, or when verification fails, no prompt or attachment is dispatched. A draft survives; local notes remain available. Accepting records the current policy but does not silently send the held message; after explicit Send, get a real response. After relaunch, a saved grant must not need to be granted again.
- Withdrawal, changed recipient policy, expired sessions, a lost upgrade response, and an unlisted paired route all fail safely. Reauthentication, when required, must preserve the draft. Do not substitute a legacy AI path for a failed consent check.
- On iPhone, check Agent home and existing Cloud and paired conversations: suggested-keyboard clearance, tap outside to dismiss, restored bottom gap, Owl visible outside sheets, size persists and long press opens Owl Settings. Verify Simple Chat remains unchanged during keyboard open/close.

### Device feedback to carry forward

- iPhone TestFlight 14: the local test alert fired twice as requested. Daily Note check-in fired at the selected time and opened Daily Notes from the notification. These are local delivery passes only, not a remote task-result push pass. The registration button sent no push.
- The same iPhone could not create a real AI task because consent discovery failed. Verify with an authorized Gateway before the next build; do not bypass consent to test notifications.
- Android Play internal: the Daily Note check-in toggle still reverted on the installed build. Verify scheduling and reopening settings, then check notification delivery separately.
- Both platforms: custom time wheels lose vertical swipes to the parent scroller. Verify swipe, arrows, TalkBack/VoiceOver, one-minute selection, and switching focus between the form keyboard and the time picker.
- Owl: verify Simple Chat, Cloud Agent, and paired-agent surfaces independently on iPhone/iPad. Dictation and submitting an AI prompt are separate from directly controlling the app. Do not mark general voice app control as shipped.

## Android release blockers

- Verify the correct production Firebase package and approved private sender/poller and identity, authenticated Gateway notification capability, global installation ownership and revocation, and a signed Play-internal device result alert after background/swipe-away. Local reminder/channel permission is its own test, not FCM proof. Check ordinary sign-out/rebind and a revoked old account with generic lock-screen copy, durable result preserved, and deep link to the current account's chat.
- Test both platforms with push permission denied and callbacks interrupted. Planner/Chat History should still show actual verified results. Do not claim delivery from background polling or from a UI badge alone.

No build or distribution until approved. Reviewers should be given precise navigation for the above flows and approved synthetic account access, not a live admin account or production credentials.
