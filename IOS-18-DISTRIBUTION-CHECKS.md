# Expert AI iOS Build 18 distribution checks

Baseline: 1.5.5 (17), plus these changes only. Android is the behavioral reference. This is not approval or evidence that a check passed. Use disposable accounts, archives, files, notes, and paired devices. Record observed output and readback against the exact signed revision and Gateway revision. Do not make a public release or submit to review from this checklist alone.

| Required flow | Pass condition |
| --- | --- |
| Agent Cloud without a computer | New and returning accounts load Agent history and onboarding. Send a normal chat and list real GitHub-linked and managed archives. Select one, locate a file in a nested folder, and quote verified contents from that file. |
| Archive lifecycle and sync | Create a disposable archive, write and update a note, verify source revision in the correct repository and a second authorized client, and surface conflicts instead of overwriting unexpectedly. |
| Long and batch jobs | Start a multi-file job against a disposable archive; close and reopen the app; same conversation shows real progress and final results. Retry and cancel are visible and must not duplicate edits. Check independent accounts cannot view or continue each other's jobs. |
| Paired computer | Existing onboarding and reconnect continue to work. With a paired disposable computer, exercise one explicitly authorized note or file action and verify readback. Disconnect and verify cloud jobs still work while device-only actions clearly report disconnection. |
| Simple Chat and daily notes | Select a particular archive, reopen and edit its document from Simple Chat, and verify the next chat uses the intended archive. Create, open, and edit today's local daily note and confirm it persists across relaunch without silently uploading unrelated notes. |
| Inline AEC | An explicit AEC question yields an inline answer backed by real source titles, with no popup. A verified miss falls back to ordinary chat without invented citations. A backend error remains an error, not a false miss. No private ssv vault data is read or shared. |
| iOS regression and review | Test iPhone and iPad composer, signed-out and returning consent including Not now, account deletion, standard EULA and privacy, StoreKit purchase/restore, photo picker, onboarding, and Owl long-press/dismiss. Note OS-specific notifications separately. |

The dedicated production release-test account must pass the existing authenticated consent, deletion, and signed-in Agent checks before a distribution upload. Compilation and signing use offline fixtures and do not call the AEC service. Run the cited-answer check independently before rolling out the Gateway change. Capability flags alone are not proof of working actions. Keep the authenticated checks enabled and separately verify the flows above before calling the build ready for distribution.
