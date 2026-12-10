"""Synthetic fixtures only; run with python3 -B scripts/test-ios-reusable-signing.py."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import base64
import copy
import hashlib
import importlib.util
import os
import plistlib
import unittest
from unittest.mock import patch

root = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("reusable_signing", root / "ios-reusable-signing.py")
signing = importlib.util.module_from_spec(spec)
spec.loader.exec_module(signing)

TEAM = "A0A0A0A0A0"
NOW = datetime(2026, 12, 10, tzinfo=timezone.utc)
DER = b"fixture DER bytes, not a credential"
FINGERPRINT = hashlib.sha1(DER).hexdigest().upper()
APP_UUID = "c1051f55-2bb8-4b83-bb96-e1d33f3b3d46"
SHARE_UUID = "847cfcaa-4b2f-4887-b480-158e74ad8ef2"


def fixture(bundle, uuid):
    return {
        "TeamIdentifier":[TEAM], "Name":bundle, "Platform":["iOS"], "UUID":uuid,
        "ExpirationDate":(NOW+timedelta(days=3)).replace(tzinfo=None), "DeveloperCertificates":[DER],
        "Entitlements":{
            "com.apple.developer.team-identifier":TEAM, "application-identifier":TEAM+"."+bundle,
            "aps-environment":"production", "get-task-allow":False,
            "beta-reports-active":True, "com.apple.security.application-groups":[signing.GROUP],
            "com.apple.developer.applesignin":["Default"], "com.apple.developer.associated-domains":["*"],
        },
    }


class Tests(unittest.TestCase):
    def test_manual_export_reuses_exact_identity_and_unique_profiles(self):
        with TemporaryDirectory() as work:
            p=Path(work)
            for file, bundle, uuid in (("app",signing.APP,APP_UUID),("share",signing.SHARE,SHARE_UUID)):
                (p/(file+".plist")).write_bytes(plistlib.dumps(fixture(bundle,uuid)))
            (p/"identities.txt").write_text(f'1) {FINGERPRINT} "Apple Distribution: Test ({TEAM})"\n    1 valid identities found\n')
            signing.configure(p,TEAM,NOW)
            options=plistlib.loads((p/"ExportOptions.plist").read_bytes())
            self.assertEqual(options["signingStyle"],"manual")
            self.assertEqual(options["method"],"app-store-connect")
            self.assertEqual(options["signingCertificate"],FINGERPRINT)
            self.assertFalse(options["manageAppVersionAndBuildNumber"])
            self.assertEqual(options["provisioningProfiles"],{signing.APP:APP_UUID,signing.SHARE:SHARE_UUID})
            (p/"share.plist").write_bytes(plistlib.dumps(fixture(signing.SHARE,APP_UUID)))
            with self.assertRaisesRegex(ValueError,"different provisioning profiles"):
                signing.configure(p,TEAM,NOW)

    def test_wrong_profile_never_authorizes_signing(self):
        scenarios = [
            ("entitlements",lambda x: x.pop("Entitlements")),
            ("Team ID",lambda x: x.update(TeamIdentifier=["B0B0B0B0B0"])),
            ("bundle ID",lambda x: x["Entitlements"].update({"application-identifier":TEAM+".*"})),
            ("iOS",lambda x: x.update(Platform=["watchOS"])),
            ("App Store",lambda x: x.update(ProvisionedDevices=[])),
            ("App Store",lambda x: x.update(ProvisionsAllDevices=True)),
            ("App Store",lambda x: x["Entitlements"].update({"get-task-allow":True})),
            ("expired",lambda x: x.update(ExpirationDate=NOW-timedelta(seconds=1))),
            ("imported Apple Distribution",lambda x: x.update(DeveloperCertificates=[b"wrong"])),
            ("App Group",lambda x: x["Entitlements"].pop("com.apple.security.application-groups")),
            ("push notifications",lambda x: x["Entitlements"].update({"aps-environment":"development"})),
            ("Sign in with Apple",lambda x: x["Entitlements"].pop("com.apple.developer.applesignin")),
            ("associated domains",lambda x: x["Entitlements"].pop("com.apple.developer.associated-domains")),
        ]
        valid=fixture(signing.APP,APP_UUID)
        for reason,break_profile in scenarios:
            with self.subTest(reason=reason):
                broken=copy.deepcopy(valid)
                break_profile(broken)
                with self.assertRaisesRegex(ValueError,reason):
                    signing.read_profile(broken,signing.APP,TEAM,FINGERPRINT,NOW)

    def test_find_valid_identity_and_protected_decode(self):
        one=f'1) {FINGERPRINT} "Apple Distribution: Test ({TEAM})"'
        self.assertEqual(signing.identity_hash(one,TEAM),FINGERPRINT)
        for invalid in (one.replace("Distribution","Development"),one.replace(TEAM,"B0B0B0B0B0"),
                        one+'\n'+one.replace(FINGERPRINT,"AB"*20),one+" (CSSMERR_TP_CERT_EXPIRED)"):
            with self.assertRaises(ValueError):
                signing.identity_hash(invalid,TEAM)
        with TemporaryDirectory() as work:
            target=Path(work)
            env={label:base64.b64encode(name.encode()).decode() for name,label in signing.PROFILE_ENV.items()}
            env["APPLE_DISTRIBUTION_P12_PASSWORD"]="fixture password"
            with patch.dict(os.environ,env,clear=True):
                signing.decode(target)
                self.assertEqual((target/"distribution.p12").read_text(),"distribution.p12")
                os.environ["APPLE_APP_STORE_SHARE_PROFILE_B64"]="***"
                with self.assertRaisesRegex(ValueError,"Invalid Base64"):
                    signing.decode(target)

    def test_script_does_not_attempt_automated_credentials(self):
        shell=(root/"ios-reusable-signing.sh").read_text(encoding="utf-8")
        project=(root/"ios-reusable-signing-project.rb").read_text(encoding="utf-8")
        self.assertNotIn("allowProvisioningUpdates",shell)
        self.assertNotIn("authenticationKeyPath",shell)
        self.assertIn("security import",shell)
        self.assertIn("security find-identity -v",shell)
        self.assertIn("security cms -D",shell)
        self.assertIn("config.name == 'Release'",project)
        self.assertIn("profiles.fetch(bundle)",project)
        self.assertNotIn("CODE_SIGN_STYLE'] = 'Automatic'",project)


if __name__ == "__main__":
    unittest.main()
