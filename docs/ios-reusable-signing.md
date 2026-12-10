# Reusable iOS signing

Automatic provisioning is not used by the App Store IPA job. The workflow must
not create or revoke Apple certificates or create provisioning profiles.

## Protected inputs

Install an existing Apple Distribution signing identity and its two App Store
provisioning profiles as repository secrets. Never put the identity, password,
or profile files in Git or Actions output.

- APPLE_DISTRIBUTION_P12_B64: Base64 of the existing identity exported as PKCS#12.
- APPLE_DISTRIBUTION_P12_PASSWORD: Password for that export.
- APPLE_APP_STORE_APP_PROFILE_B64: App Store profile for com.ssvasia.expertai.
- APPLE_APP_STORE_SHARE_PROFILE_B64: App Store profile for com.ssvasia.expertai.share-extension.

The two profiles must be current, match the team and production capabilities,
and contain the same distribution certificate loaded from the P12. The job uses
a temporary keychain and removes runner-local copies at completion. No library or
profile is fetched through automatic provisioning.

For cleanup, compare certificate fingerprints with the exact CI code-signing
logs and verify every active profile before revoking a development certificate.
A certificate name such as Apple Development: Created via API is not sufficient
to establish that it is disposable. Do not revoke distribution, Developer ID,
push, or other team identities to free an iOS development slot.

An App Store distribution signing identity includes the certificate and its
private key. Downloading the public certificate alone cannot replace the key.
The signed IPA and App Store Connect upload remain distinct operations.
