# Build 17 — App Review readiness (working evidence, not a submission)

Build 17 has not been signed or uploaded. Keep the App Store listing, screenshots and review notes in sync with the binary and what a normal signed-in account can actually use. No reviewer-only capability bypass.

| Review path | Evidence required before submission |
| --- | --- |
| AI sharing | On a fresh, ordinary account: type a draft, decline and verify no send; accept the notice; verify the draft is not auto-sent; tap Send and get a reply. Repeat on an existing session and confirm disabling sharing blocks the next AI request. The notice identifies the data, the Expert AI Gateway and OpenRouter. Test any feature that sends data beyond plain chat under its own reviewed notice. |
| Account deletion | In Settings → Account, verify the in-app deletion request works on a disposable ordinary account and applicable Apple/guest accounts. Verify exact account isolation, lost-response reconciliation, published processing timeline, sign-in/token fence, and completion only after backing stores are cleared or a permitted retention reason has been recorded. Show the actual receipt, not a mock. |
| Purchase and restore | In the iOS sandbox, confirm plan name, renewal duration, localized price, subscription management and Restore Purchases. Confirm Terms of Use and Privacy Policy are reachable from the paywall. Verify the standard EULA link in App Store metadata and the support/privacy URLs. |
| Photo access | Use the Apple system picker. Verify selected media only, cancel/back, add/remove, and no blanket photo permission request. Any separate cloud photo transfer must match the consent it is shown with. |
| Age and reviewer access | Check the current rating answers and 18+ setting in App Store Connect. Prepare a safe reviewer account or applicable demo instructions and a live test URL. Do not include production credentials in source. |
| Agent modes | Test cloud and paired actions with ordinary account capabilities and the reviewed session. A mode that is not available cannot be advertised as working or left as a dead send button. |
| UI regressions | On iPhone and iPad: search (Google from landing, in-chat search in a conversation), onboarding including cold start, keyboard/composer, Owl settings dismissal and local equation previews. Source tests are not a device recording. |

Personal GitHub indexing, private ssv ingestion, and /logs sync status remain backend administration, not release gates. Test actual consented, source-grounded AEC answers on an eligible ordinary account; test private ssv answering separately on an entitled founder account without giving App Review private access. In both, decline the separate vault data notice and verify there is no model request. Do not claim an unindexed corpus can answer. Existing first-party data handling and user-facing account deletion remain mandatory.

References:
- https://developer.apple.com/app-store/review/guidelines/
- https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/

