# Gateway-owned native action contract

The authenticated Agent catalog may include `clientActions: { version: 1, actions: [...] }`. An action is a stable ID and an allowlisted intent. Build 19 resolves `agent.archive-focus` as `choose-archive`, `open-your-knowledge`, or `presentation-only`. Invalid, duplicate, or unknown mappings use the local safe default. The name shown comes from the current account's archive catalog, not a deep link label.

This reuses foreground capability discovery; it adds no startup request. A Gateway change may select an existing implemented intent. It does not send executable code, run an action when a config loads, inject arbitrary links, or replace sign-in, billing, consent, sign-out, or account deletion. Signed Gateway routes still do their own authentication, authorization and mutation verification. Native UI and new OS permissions remain client releases.
