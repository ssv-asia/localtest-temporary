# Expert AI iOS release changelog

The root `CHANGELOG.md` is inherited Pico upstream history. This file records Expert AI app versions and Apple delivery evidence.

## 2026-11-29 — Build 12 upload

- Repository/branch: `ssv-asia/localtest-temporary`, `codex/ios-cloud-agent-build-12`; source `d99d56f` plus fixes `d217b32` and `b4ecac9`.
- App version/build `1.5.5 (12)`; bundle `com.ssvasia.expertai`; Share Extension `com.ssvasia.expertai.share-extension`.
- Signing run `46197466142` passed on `xcode-27`. Upload run `46199740185` reported success; delivery UUID `530eb1ce-9d36-4d55-889f-403b635b6b32`.
- Apple processing/TestFlight assignment and a physical iPhone/iPad pass were not verified in the build receipt. Upload success is not equivalent to external-testing approval or App Store release.
- The Build 12 source is not the current Windows checkout: that tree is branch `codex/agent-mode-stability-20261127`, HEAD `ac73e04`, dirty, with `app.json` version `1.5.10` / buildNumber `13`. Reconcile the exact desired commit and marketing version before producing another IPA.
- Build 11 rollback reference: `1.5.3 (11)`. TestFlight beta review is separate from App Store distribution review. Apple may review a new version's first external build; reusing a previously approved marketing version may avoid a full review for a later build, but is not guaranteed. Check App Store Connect before setting version/build metadata.

### Build 12 parity delivered

- Shared original Agent Chat shell for Gateway Cloud and paired computer; managed Git archive browsing/editing with offline cache; Agent transcript cache and message actions; native Apple speech input; custom date/time scheduling; notification routing; model preference/layout parity.
- Build corrections: restored and registered `withIosSceneLifecycle`; corrected quick-action scene delegate access from `private` to module-visible. The first preflight/compile failures and fixes are detailed in the archived Build 12 receipt.
- Source checks passed: TypeScript, ESLint (no errors; existing warnings), and changed-file whitespace. No physical-device runtime test is claimed.

## 2026-11-29 — Gateway-only follow-up

- Worker `89bdcc62-b9a5-4c88-becb-44609009fb2e` now formats Cloud Agent archive lists as compact bullets and sends less list metadata to the model. No iOS build was required or made.
- This may modestly reduce context/output work for archive-list turns. It does not change first-token latency or guarantee a faster response. A visible warm status before the app's local thinking state remains a client change for a later build.
