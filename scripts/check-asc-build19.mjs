
import { readFileSync } from "node:fs";
import { sign } from "node:crypto";

const mode = process.argv[2];
const keyId = process.env.ASC_KEY_ID, issuer = process.env.ASC_ISSUER_ID;
if (!["assert-missing","verify-when-visible","status-only"].includes(mode) || !/^[A-Z0-9]{10}$/.test(keyId || "") || !/^[0-9a-f-]{36}$/i.test(issuer || "")) {
  throw new Error("App Store Connect upload validation configuration is missing.");
}
const key = readFileSync(process.env.ASC_KEY_PATH, "utf8");
const b64 = v => Buffer.from(JSON.stringify(v)).toString("base64url");
async function get(path, params) {
  const t = Math.floor(Date.now() / 1000);
  const signing = b64({ alg:"ES256", kid:keyId, typ:"JWT" }) + "." + b64({ iss:issuer, iat:t, exp:t+240, aud:"appstoreconnect-v1" });
  const jwt = signing + "." + sign("sha256", Buffer.from(signing), {key,dsaEncoding:"ieee-p1363"}).toString("base64url");
  const url = new URL("https://api.appstoreconnect.apple.com/v1/" + path);
  for (const [k,v] of Object.entries(params)) url.searchParams.set(k,v);
  const r = await fetch(url,{ headers:{ Authorization:"Bearer " + jwt }, signal:AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error("App Store Connect read failed (" + r.status + ").");
  return r.json();
}
const apps = await get("apps",{"filter[bundleId]":"com.ssvasia.expertai",limit:"2"});
if (apps.data?.length !== 1) throw new Error("The exact Expert AI bundle ID could not be confirmed in App Store Connect.");
const appId = apps.data[0].id;
async function exactBuild() {
  const result = await get("builds",{"filter[app]":appId,"filter[version]":"19","include":"preReleaseVersion","limit":"30"});
  if (result.links?.next) throw new Error("Build number lookup requires manual disambiguation.");
  return (result.data || []).find(({attributes,relationships}) => attributes.version === "19" && (result.included||[])
    .some(v => v.type === "preReleaseVersions" && v.id === relationships?.preReleaseVersion?.data?.id && v.attributes?.version === "1.5.5" && v.attributes?.platform === "IOS"));
}

if (mode === "status-only") {
  const b = await exactBuild();
  if (!b) {
    console.log("App Store Connect has not returned iOS 1.5.5 Build 19 yet.");
  } else {
    let internalState = "UNKNOWN";
    let matchingGroups = null;
    try {
      const detail = await get("builds/" + encodeURIComponent(b.id),{include:"betaGroups,buildBetaDetail"});
      const related = Array.isArray(detail.data?.relationships?.betaGroups?.data)
        ? new Set(detail.data.relationships.betaGroups.data.map(row=>row.id)) : null;
      if (related && !detail.data?.relationships?.betaGroups?.links?.next) {
        const included = detail.included || [];
        matchingGroups = included.filter(row => row.type === "betaGroups" && related.has(row.id) && row.attributes?.isInternalGroup === true).length;
        if (related.size && !included.some(row=>row.type==="betaGroups"&&related.has(row.id))) matchingGroups = null;
      }
      internalState = (detail.included || []).find(row=>row.type==="buildBetaDetails")?.attributes?.internalBuildState ?? "UNKNOWN";
    } catch (e) {
      console.log("Could not check beta relationships: " + String(e.message).slice(0,120));
    }
    console.log("Build 19 TestFlight status " + JSON.stringify({processingState:b.attributes.processingState,internalState,linkedInternalGroups:matchingGroups}));
  }
} else if (mode === "assert-missing") {
  if (await exactBuild()) throw new Error("iOS version 1.5.5 Build 19 is already present. No second upload was attempted.");
  console.log("Exact bundle confirmed. There is no existing iOS 1.5.5 Build 19.");
} else {
  for (let n=0; n<12; n++) {
    const b = await exactBuild();
    if (b) {
      const state = b.attributes.processingState;
      if (state === "FAILED" || state === "INVALID") throw new Error("Apple reports processing " + state + " for Build 19.");
      console.log("App Store Connect sees iOS 1.5.5 Build 19: " + state + ".");
      if (state === "VALID") break;
    }
    if (n===11) console.log("Upload was accepted; Apple processing has not yet been confirmed complete.");
    else await new Promise(r=>setTimeout(r,10000));
  }
}
