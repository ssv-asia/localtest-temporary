# iOS source release check

Run `node scripts/verify-ios-release-source.cjs` from the iOS checkout. It runs the maintained iOS fixtures, companion gestures, and model catalog, then performs a full no-emit TypeScript pass against the same checkout's agent-client source. Use `--fixtures-only` for the shorter iteration. No live accounts, external reviewers, Gateway, native build, or uploads are involved.

This is a source gate, not a device or release result:

| Surface | Repeat on candidate device or isolated Gateway |
| --- | --- |
| Account deletion | Start on a disposable verified account; cancel before confirm; wrong/expired code; lose the 202 reply and see only the reference, then reopen using a genuinely saved scoped receipt. Verify all pending, needs-attention, completed and optional Apple disconnect branches. Reconfirm App Store subscriptions are separate and verified data deletion matches the inventory. Never use a live customer account. |
| AI consent and Cloud | Decline/change version or sign in as another account; no prompt/file leaves until authorized. Validate model eligibility and consumed usage; paired, scheduled and automatic archival calls require attested recipients and real Gateway gates. Capabilities remain off until verified. |
| Composer and editors | Check iPhone QuickType on/off, reopen/dismiss, rotate, hardware keyboard and iPad floating/split. Confirm equal mic/Attach/Send position; check keyboard gap, stationary Save, selection and fast long-document flings. See `IOS-EDITOR-VIEWPORT-VERIFICATION.md`. |
| Owl | Hold opens existing Companion settings with no mic prompt; VoiceOver offers the same action. Test single, double, triple, and drag isolation, keyboard visible, draft preservation, animation restoration, Reduce Motion and foreground/background. No cross-app overlay or WidgetKit claim. |
| Distribution | Confirm public privacy disclosure and App Store metadata match actual processors/sign-in/retention. Verify StoreKit across supported storefronts, tested privacy permissions, signed release configuration, and the next unused build number. Obtain explicit authorization before running the release workflow. |
