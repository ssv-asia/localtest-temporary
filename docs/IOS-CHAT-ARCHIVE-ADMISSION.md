# Safe chat archive export: remaining integration

This commit is an unmounted admission policy, not a new export feature. The current Simple Chat JSON history is device-global. None of its rows, including existing branch copies, can be promoted to "owned by the account that happens to be signed in". The local PDF and reply-to-Documents features retain their existing behavior.

Next patch: introduce a distinct account-scoped history store for new chats using the authenticated stable account ID, not an email, token, display name or selected archive. Capture the initial provenance on creation before content; use a storage mutation revision, never updatedAt alone. Follow new/project, retry/reopen and scheduled result producers. Keep legacy history readable locally and exclude it from archive export. A branch can retain ownership only after independently verifying the complete parent snapshot for that account.

Then add an explicit archive picker and preview. Revalidate account, private writable destination and exact chat revision at confirm. Wire the actual account-fenced write through the existing archive conflict/verification flow, distinguish queued from verified, and exercise restart, account switch, stale revision, access revocation, destination change and ambiguous transport outcomes before mounting.
