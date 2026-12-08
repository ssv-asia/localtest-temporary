# iOS parity staging for Expert AI

- Base: the uploaded iOS 1.5.5 (13) source, ae214ede446b74c8e62cda965fdabb425997d3c1. No changes to bundle IDs, build number, StoreKit pricing, or signing.
- Android reference: 1.5.22 (77) local release output matched the user handoff AAB by SHA-256 DD70D58C40850D66A6451E8748A9B9B7C8259093F47BFC8EB53893D5BBC603FD. The Gradle log and native source map confirmed the released implementation. The Android integration Git tip is 3dfcf20; do not equate the full AAB to that exact clean commit.

## Source changes

- Search Images uses the Simple Chat composer with a separate transient query and explicit Google Images button. Cancel and successful browser return retain the previous chat draft.
- Allowlisted, text-only OpenUI cards render natively; ordinary prose, safe copying, and explicitly requested source are preserved.
- The signed-in Gateway provides available Agent models. The automatic choice is labelled Expert AI. The runtime revalidates account/token/tier and falls back safely; directly paired computers still use their own model.
- Daily Note and Archive editors now have bounded writing controls, keyboard-safe layouts, selection for line/paragraph, and copy/cut/undo. iOS retains local save verification and reports an actual local save failure. The Archive Save control stays in the header, and standard iOS New Chat retains the current document. Switching to a private chat still applies the existing discard safeguards.
- Daily Notes are still locally saved first. The user can explicitly choose an eligible private archive for a create-only copy, enable future copies, or confirm a bounded history batch. No overwrite, no sync back, and no background-execution guarantee. An uncertain write is checked by exact readback rather than replay.

## Physical device checks still required

1. Fresh and upgraded installs: test on an iPhone and iPad with stock and floating keyboards, portrait and landscape; verify long-text scrolling, selection, hiding the keyboard, and Save.
2. Use a disposable private archive. Make a last-keystroke edit and tap Save. Switch modes while saving, verify conflict and offline recovery, and confirm New Chat retains the document but private chats cannot inherit it.
3. Start in an ordinary chat with a draft; cancel Search Images, then use keyboard Search and the button with a Unicode phrase. Confirm no message was sent and the draft remains.
4. Trigger valid, malformed, and explicitly requested OpenUI; copy ordinary content and verify failed and streamed states remain usable.
5. Compare the signed-in model picker across eligible accounts. Change accounts while loading and test failure recovery. Confirm selection drives the actual run and paired runs stay separate.
6. Test Daily Note local persistence while disconnected. Reconnect, enable backup with explicit consent, verify the exact Markdown copy, then modify the note and verify nothing is overwritten. Test disabling before dispatch, an interrupted upload, and switching accounts. Use only disposable test data.

## Second source checkpoint

- Scheduled Task custom input supports individual minutes and the reschedule sheet shows the original time without a forced offset. Registered due alerts survive successful execution. iOS due-alert taps open Planner only after a current task/date lookup, not a new run. Result taps go to the saved conversation after account, history and app lock resolve, with a bounded loading state. Successful persisted task replies gain account-scoped unread markers if not being viewed; read and delete clear them. Device delivery still requires enabled permissions and a working push registration for closed-app completion.
- Revised iOS tour has keyboard-aware starter fields, reachable navigation, interactive control previews, native account/trial handoff and a draft-only Archive starter. It does not automatically create an Archive, start a trial, send a prompt or request a permission. The architecture keeps native authentication and payments in the existing screens.
- Signup audit: the native regular email OTP/create sheet has neither an explicit checkbox nor Terms/Privacy links in that sheet, and native Apple/Google controls do not presently check an acceptance box. The guest trial does link Terms and Privacy and presents an age/consent notice with Continue, but no checkbox. These findings are separate from AI data-sharing consent. No legal copy or signup gates were changed.
- Device test: exact-minute selection and rescheduling while active/backgrounded/closed, notifications enabled/denied, late old reminder, successful completion when the app is closed, tap opens the finished chat without first flashing the empty view; confirm unread goes away only on view. Verify tour first launch, extra-small screen and large accessibility fonts, native sign-in, existing trial handshake, and editable starter draft requiring user Send.

Deferred: owl gestures and WidgetKit need iOS-native interaction and capabilities, not Android launcher code. Cross-platform sign-in and Apple review changes remain separate. Keep each issue separate. No signed build, upload, release, physical device verification, or Gateway deployment is implied by this branch.
