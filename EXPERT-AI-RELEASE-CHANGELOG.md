# Expert AI iOS release record

The repository-root `CHANGELOG.md` is inherited Pico history; it is not the Expert AI app release log.

## 2026-11-30 — Build 13 repair (1.5.5)

- Based on the exact App Store Build 12 source branch, `codex/ios-cloud-agent-build-12`, remote tip `c22475a`; bundle `com.ssvasia.expertai`; Share Extension `com.ssvasia.expertai.share-extension`. App marketing version remains `1.5.5`; iOS build number is `13`.
- **Help Center regression:** Build 12's source omitted the earlier fix and nested a Help Center `Modal` over the account `Modal`. The iOS repair now switches the contents of the existing account sheet to the Help Center, keeping the Delete Account control in that single native presentation. Added explicit accessible labels and test IDs. External website launch uses the guarded external-URL helper.
- **Calendar regression:** Build 12 still rendered `alarm-outline` and opened the planner on `scheduled`. The toolbar now displays `calendar-outline`, opens Daily Notes first, retains the existing Scheduled Tasks selector, and updates the onboarding tour wording.
- **iOS compatibility audit:** Expo public config resolves the production bundle/extension identifiers, version `1.5.5 (13)`, and iOS deployment target `16.0`; therefore iOS 17 is within the declared support range. The signed workflow uses `xcode-27` and checks scene lifecycle/signing capabilities for current SDK packaging. These checks do not substitute for runtime testing on iOS 17 and iOS 27 hardware.
- Validation before signing: `corepack yarn tsc --noEmit` passed; `corepack yarn lint` exited 0 with zero errors and 20 warnings; `git diff --check` passed. Signed Xcode 27 workflow `46307470946` completed successfully from commit `ae214ede446b74c8e62cda965fdabb425997d3c1`; IPA export and package/signing checks passed. App Store Connect upload workflow `46308974802` completed successfully and reported `UPLOAD SUCCEEDED with no errors`, delivery UUID `a3659f89-2265-40e2-9c4d-e499cb1fb93b` (72,513,151 bytes). Apple processing, TestFlight availability/review, distribution review, and device runtime remain separate and unverified.

## 2026-11-29 — Build 12 upload

- App version/build `1.5.5 (12)`; production bundle `com.ssvasia.expertai`; Share Extension `com.ssvasia.expertai.share-extension`.
- Source repository/branch `ssv-asia/localtest-temporary`, `codex/ios-cloud-agent-build-12`; commits `d99d56f`, `d217b32`, `b4ecac9`. Signing run `46197466142` passed on `xcode-27`; upload run `46199740185` reported success, delivery UUID `530eb1ce-9d36-4d55-889f-403b635b6b32`.
- Upload acceptance does not prove TestFlight assignment/review, App Store distribution review, or physical device runtime. Full record: `AI/Expert AI on Mobile/iOS/4-Session Handoffs/IOS-UPDATE-2026-11-29-BUILD-12.md` in the Obsidian archive.
