# Your Knowledge: writing workspace review

## Product decisions
- [Obsidian keeps notes as local files](https://obsidian.md/help/Files%2Band%2Bfolders/How%2BObsidian%2Bstores%2Bdata). Copy its responsiveness and portable Markdown, not the assumption that a GitHub archive is always on-device. Open previously seen folders immediately from scoped cache and refresh separately; never discard an unsent draft to refresh.
- [Obsidian Quick Switcher](https://obsidian.md/help/plugins/quick-switcher) makes opening familiar notes faster than navigating the folder tree. Prioritize recent files and quick open after the basic library and edits are reliable.
- [Ulysses Library](https://help.ulysses.app/en_US/ulysses-library) makes the distinction between library, groups, sheets and current editor clear. Keep the library action-first; place review and maintenance behind one accessible information button. Preserve place and unsaved work when changing views.
- [Ulysses Sheets and Groups](https://help.ulysses.app/567894-sheets-groups) treats an icon as a navigation cue, not a synced document property. The first Expert AI icon customization is local to this device/account and keyed by stable archive ID.

## Acceptance boundaries
- Keep cached, pending, and verified states distinct. A new verified file can appear locally before the next network refresh. Another device stays dependent on its own refresh.
- No GitHub-only empty folders. Save the first note to establish a folder where an authorized native flow supports it; never quietly add placeholder files.
- Private archive saves and selected model context are different actions and use different permissions. Never upload the whole device library or feed content read for a GitHub-only save to a model.
- Future tests: measure warm and cold folder open, pending-to-verified file visibility, failed-save drafts, cross-device freshness, and stale editing conflicts separately.
