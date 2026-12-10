# Future Gateway connectors

A future Expert AI connector for ChatGPT, Claude or another compatible client belongs on the Gateway. It can use the existing owner-scoped archive inventory and explicit, synced Daily Note data. No external connector may read notes that are on a phone only. Existing opt-in archive backups can be a source when the owner includes that archive in the grant.

Proposed access model:
- Account linking uses an expiring, revocable OAuth grant. Read and write are separate permissions, restricted to the selected archives or synced note collection.
- Default integration may list, search and read. Writes need a separately granted permission, exact destination and confirmation when appropriate. Repository deletion, account deletion, billing and consent changes are never connector defaults.
- The Gateway checks current owner and grant on each request, verifies writes before returning success, and does not place private content in connector logs.
- Server tools and schemas are versioned and discoverable. New operations within an approved scope can ship through the Gateway without changing the installed UI. New local sync, device access, OS permission or app extensions still need the right device code and user permission.
- External service availability and distribution approval must be verified when the connector is shipped.

This is a design boundary, not a live connector. Build 19 does not automatically expose or sync private note contents to ChatGPT or Claude.
