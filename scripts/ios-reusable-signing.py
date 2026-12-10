"""Validate and stage existing iOS App Store signing inputs without contacting Apple."""
import base64
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import sys

APP = "com.ssvasia.expertai"
SHARE = APP + ".share-extension"
GROUP = "group." + APP
UUID = re.compile(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")
PROFILE_ENV = {
    "distribution.p12": "APPLE_DISTRIBUTION_P12_B64",
    "app.mobileprovision": "APPLE_APP_STORE_APP_PROFILE_B64",
    "share.mobileprovision": "APPLE_APP_STORE_SHARE_PROFILE_B64",
}


def require(valid, reason):
    if not valid:
        raise ValueError(reason)


def decode(work):
    require(bool(os.environ.get("APPLE_DISTRIBUTION_P12_PASSWORD")), "Existing P12 password has not been configured.")
    for filename, label in PROFILE_ENV.items():
        encoded = "".join(os.environ.get(label, "").split())
        require(0 < len(encoded) < 8_000_000, "Missing or oversized protected signing input: " + label)
        try:
            raw = base64.b64decode(encoded, validate=True)
        except ValueError:
            raise ValueError("Invalid Base64 in protected signing input: " + label) from None
        require(bool(raw), "Empty protected signing input: " + label)
        (work / filename).write_bytes(raw)


def read_profile(raw, bundle, team, certificate, now):
    label = "App" if bundle == APP else "Share Extension"
    detail = lambda reason: label + " provisioning profile: " + reason
    require(isinstance(raw, dict), detail("invalid plist"))
    entitlements = raw.get("Entitlements")
    require(isinstance(entitlements, dict), detail("entitlements are unavailable"))
    require(raw.get("TeamIdentifier") == [team] and entitlements.get("com.apple.developer.team-identifier") == team,
            detail("the Apple Team ID does not match"))
    require(entitlements.get("application-identifier") == team + "." + bundle, detail("the explicit bundle ID does not match"))
    require(isinstance(raw.get("Platform"), list) and "iOS" in raw["Platform"], detail("expected an iOS profile"))
    require("ProvisionedDevices" not in raw and raw.get("ProvisionsAllDevices", False) is False and
            entitlements.get("get-task-allow") is False and entitlements.get("beta-reports-active") is True,
            detail("expected an App Store distribution profile, not development, enterprise, or Ad Hoc"))
    expiration = raw.get("ExpirationDate")
    require(isinstance(expiration, datetime), detail("expiration is missing"))
    expiration = expiration.replace(tzinfo=expiration.tzinfo or timezone.utc)
    require(expiration > now + timedelta(hours=1), detail("has expired or expires within one hour"))
    fingerprints = {hashlib.sha1(der).hexdigest().upper() for der in raw.get("DeveloperCertificates", [])
                    if isinstance(der, bytes)}
    require(certificate in fingerprints, detail("does not authorize the imported Apple Distribution certificate"))
    require(isinstance(raw.get("UUID"), str) and UUID.fullmatch(raw["UUID"]), detail("has no valid profile UUID"))
    require(isinstance(raw.get("Name"), str) and raw["Name"].strip(), detail("has no name"))
    require(GROUP in entitlements.get("com.apple.security.application-groups", []), detail("does not allow the production App Group"))
    if bundle == APP:
        require(entitlements.get("aps-environment") == "production", detail("production push notifications are missing"))
        require("Default" in entitlements.get("com.apple.developer.applesignin", []), detail("Sign in with Apple is missing"))
        domains = entitlements.get("com.apple.developer.associated-domains", [])
        require("*" in domains or "applinks:ssv.asia" in domains, detail("associated domains are not allowed"))
    return raw["UUID"]


def identity_hash(identity_output, team):
    pattern = r'^\s*\d+\)\s+([0-9A-Fa-f]{40})\s+"Apple Distribution:[^"\r\n]+\(' + re.escape(team) + r'\)"\s*$'
    matches = set(re.findall(pattern, identity_output, re.M))
    require(len(matches) == 1, "The isolated keychain must contain exactly one valid Apple Distribution identity for this team.")
    return matches.pop().upper()


def configure(work, team, now):
    require(bool(re.fullmatch(r"[A-Z0-9]{10}", team)), "Expected a ten-character Apple Team ID.")
    certificate = identity_hash((work / "identities.txt").read_text(encoding="utf-8"), team)
    profiles = {}
    for bundle, filename in ((APP, "app"), (SHARE, "share")):
        raw = plistlib.loads((work / (filename + ".plist")).read_bytes())
        profiles[bundle] = read_profile(raw, bundle, team, certificate, now)
    require(len(set(profiles.values())) == 2, "App and Share Extension require different provisioning profiles.")
    (work / "configuration.json").write_text(json.dumps({"team":team,"certificate":certificate,"profiles":profiles}), encoding="utf-8")
    (work / "ExportOptions.plist").write_bytes(plistlib.dumps({
        "destination":"export", "method":"app-store-connect", "signingStyle":"manual",
        "teamID":team, "signingCertificate":certificate, "provisioningProfiles":profiles,
        "uploadSymbols":True, "manageAppVersionAndBuildNumber":False,
    }))


if __name__ == "__main__":
    try:
        action, directory = sys.argv[1:]
        if action == "decode":
            decode(Path(directory))
        elif action == "configure":
            configure(Path(directory), os.environ.get("APPLE_TEAM_ID", ""), datetime.now(timezone.utc))
        else:
            raise ValueError("Unknown reusable signing command.")
    except (OSError, ValueError, TypeError, AttributeError, plistlib.InvalidFileException) as exc:
        msg = str(exc) if type(exc) is ValueError else "Signing material could not be read or validated."
        print(msg, file=sys.stderr)
        sys.exit(1)
