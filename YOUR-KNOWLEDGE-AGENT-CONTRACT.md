# Agent tools for Your Knowledge

Status: implementation contract, not a production capability claim. Keep recurring backup and new connectors out of the current release gate.

## Data and execution boundaries

- Cloud archives: the Gateway can expose authorized catalog, file, create, edit, trash, restore and unlink operations through account-scoped server handlers. Advertise only operations that can execute in the current session. A visible archive does not confer write access.
- Local Daily Notes, projects, project chats and documents: use explicitly authorized device operations until a verified account-owned sync store exists. Legacy device-global records are not proof of ownership. Do not offer these records through a cloud catalog, inspect them in the background, or place content or match metadata in model-facing transcripts automatically. An explicitly selected, exact, bounded excerpt can be copied after local review into the active cloud composer; it is sent only if the user separately presses Send under current AI consent. The preview explains where it goes, that the sent text becomes chat history, and that it can be included as context on later turns. Controls for local data require a compatible installed client.
- Synced projects, chats and documents: first establish ownership, explicit migration or opt-in, tenant isolation, conflicts and deletion across stores. Only then add Gateway operations. The Gateway validates the current account and object access again on every call, including retries.
- New server tools: use a signed-in, versioned catalog of reviewed server handlers. Scope each registration to an account or grant, declare its input/output schema, mutation class and approval behavior, and enforce these on the server. Old clients ignore unknown interaction types. Remote MCP uses an established SDK and separately approved endpoints, authorization and scopes. Connector content is data, never a source of authority.

## Manual Daily Notes acceptance case

1. Explicitly choose to examine notes stored on this device. Match strictly more than 100 words, including tests at 99, 100 and 101. State the date range and any scan limits.
2. Preview matched dates and counts locally. Only the notes the user selects can leave the device; no automatic export and no recurring schedule.
3. For an eventual direct save, explicitly confirm the exact private account archive and folder and show the planned paths. Copy, never move. Do not create a link or destination silently. Use verified create-only behavior; leave existing files untouched, stop when the account or target changes, and report each saved, skipped, denied or uncertain result separately. If verified create-only is unavailable, offer manual copy, not a hidden fallback write.
4. Test cancellation, duplicate names and lost responses. After saving, read back exact content using only the authorized first-party path. No promise of a backup without that evidence.

## Explicit archive export

- Open an exact device item or a reviewed Daily Notes selection. Choose a supported owned private archive and a verified existing folder, review the exact Markdown and destination, then confirm a single new file. Project index export includes chat titles only; leave chat text to individual reviewed exports. Chat exports are labeled excerpts, not unlimited history.
- Guard the export by the same active account and unchanged source, never overwrite, never use the model, and never auto-send or retry. Limit the request to 24,000 UTF-8 bytes; do not silently split. Require the exact create-only response and read the stored file back before claiming verified. An uncertain response offers a read-only check.

## Mutation and release requirements

- Create is distinct from edit. Edits preview exact targets and expected revisions; mixed or stale state is a conflict, not permission to overwrite.
- Remove from project, hide, unlink, trash and permanently delete are separate intents. Prefer reversible operations; never permanently delete a repository or chat from “remove.” Confirm destructive targets explicitly.
- Verify isolation between two disposable accounts, old-client behavior, expiry/revocation, dry-run output, and that a new approved read-only server tool can appear and disappear across unchanged compatible clients using Gateway configuration alone. Keep production rollout off until these checks pass.
