# Expert AI iOS Build 19 release gates

This is an evidence checklist, not an approval claim. No App Review submission may be inferred from a build, local test, or Gateway health response.

| Area | Verify before calling this submission-ready |
| --- | --- |
| iOS privacy and consent (5.1.2(i)) | On the actual signed build, decline and use notes locally; allow once; reopen both chat modes without another prompt for the same policy; sign out, switch accounts and withdraw. Verify no unapproved recipient or private content egress. For returning users, text must still work without a new approval. Only a user choosing to attach a photo should see the contextual photo disclosure; verify cancel preserves ordinary chat. |
| Core app and reviewer access (2.1) | On iPhone and iPad check both chat modes: greeting, first useful response, list/search/read, exact create/edit preview, Confirm, verified save and immediate same-device refresh. Test denied or interrupted action, retry without duplicate write, and hidden archive access. Supply a working reviewer account and directions. |
| Account deletion (5.1.1(v)) | Exercise an eligible disposable account end to end, including receipt, sign-out and actual cleanup. Verify Sign in with Apple revocation where applicable. An accepted request is not proof of deletion. |
| App Store subscriptions, photos and metadata | Device-test product display, purchase/restore/manage, terms and privacy links, photo-picker selection and cancel. Check App Store Connect age rating, data privacy answers, metadata and reviewer notes against the signed binary. |
| Vaults | Verify citation-backed AEC answer with an entitled reviewer-like account. Verify SSV lookup and explicitly approved private answer with a permitted owner fixture; verify non-owner denial. Never use private founder data in shared logs. |
| Native knowledge | Verify selected Daily Note, document or project conversation opens on-device and can be reviewed before a separate Send. Verify no automatic upload and no later paired replay of the Cloud-only Agent conversation. |
| Android baseline | Confirm the deployed APK works against the production Gateway: list, read, create/edit and verified readback in a disposable archive. Check automatic photo routing separately from an actually exhausted quota or a deliberately selected model. No Android build is part of this release. |
| Gateway ownership | Remote tools and server-routed actions can evolve within existing scope; OAuth/app authorization, newly disclosed recipients, and native permission/UI changes still need the appropriate approval and may require another app build. No blanket parity or future regression-free guarantee. |

## Account and archive UI checks
- Verify both chat entry points lead to Account controls. The final order is Sign Out, Sign Out of All Devices, Delete Account and Data, with consistent row typography.
- Verify consent buttons stay accessible on a small device and with larger text while disclosure details scroll.
- From Hidden Archives, explicitly unlink a disposable linked repo. Test that the repo still exists on GitHub and is absent from the sheet and both chat catalogs until the user links it again. Hiding without unlink stays local.
- From the archive sheet, Agent must restore or create a chat scoped to the chosen archive and show its verified name. Test the Folder/File and Outline views and one-device refresh after a change.
- The staged three-recipient iOS profile disables direct Tavily web search; do not claim we verified iOS web search parity under that profile.

Official references: [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) and [In-app account deletion](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/).
