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

## App Store Connect recheck and upload authorization

- The owner authorized the next working iOS upload; distribution submission remains separate. The current distribution listing still points to build 13.
- In App Store Connect, English (U.S.) includes the Apple standard EULA URL in the description. The separate App Privacy field contains the live ssv.asia Privacy Policy URL. Both destinations returned HTTP 200. Verify any additional active description localization before review.
- The actual rejection covers subscriptions (3.1.2(c)), third-party AI/privacy (5.1.1(i) and 5.1.2(i)), the photo-library purpose string (5.1.1(ii)), deletion (5.1.1(v)), and Age Assurance metadata (2.3.6).
- Apple asked for a subscription-flow recording showing the required information and a physical-device recording of sign-in, the deletion entry point, and the full deletion flow through confirmation. Replace the existing outdated reviewer directions and confirm the approved demo login can reach the same gated flows before attaching the recordings or resubmitting.
- The upload workflow now stops if the production capability discovery endpoint does not challenge an unauthenticated request. This would catch build 14's HTTP 404 regression but does not verify authenticated consent, real deletion, signed-device UI, or eligibility for approval.


## Same-email signup after deletion

Do not advertise this as live until the Gateway accepts a fresh, provider-verified
signup after completed cleanup. The same email is allowed to return, but must
get a fresh app identity, fresh Ghost login record, and no old messages, files,
credits, entitlements or consent. Invalidate old sessions, grants, and queued
jobs; preserve only limited completion/safety records and required financial
records. An old deletion receipt must not delete a replacement account.

Verify with a disposable test account only: create and seed app-owned content,
sign in on two devices, delete from iOS, confirm both sessions fail, verify real
downstream cleanup, then sign up again with the same verified login. Check
apple-private-relay and normal email paths, resubscription/Restore behavior, and
that a pending or incomplete cleanup never results in the old account reopening.
Confirm a user-owned GitHub repository and device-only notes remain untouched.

## Admin console

Keep Account's customer dashboard separate from the founder console. Verify
existing member lookup/grant controls and local-only diagnostic in the app.
Detailed request logs and additional controls open the Gateway logs in an
external browser with its own admin sign-in; no bearer or administrative secret
may be passed to the browser. Test unauthorized access with a regular account.
This does not imply parity between the web dashboards and native Console.