
import { readFileSync } from "node:fs";
import { sign } from "node:crypto";

const mode = process.argv[2];
const keyId = process.env.ASC_KEY_ID, issuer = process.env.ASC_ISSUER_ID;
if (!["assert-missing","verify-when-visible","status-only","attach-existing-internal"].includes(mode) || !/^[A-Z0-9]{10}$/.test(keyId || "") || !/^[0-9a-f-]{36}$/i.test(issuer || "")) {
  throw new Error("App Store Connect upload validation configuration is missing.");
}
const key = readFileSync(process.env.ASC_KEY_PATH, "utf8");
const b64 = v => Buffer.from(JSON.stringify(v)).toString("base64url");
async function get(path, params, body) {
  const t = Math.floor(Date.now() / 1000);
  const signing = b64({ alg:"ES256", kid:keyId, typ:"JWT" }) + "." + b64({ iss:issuer, iat:t, exp:t+240, aud:"appstoreconnect-v1" });
  const jwt = signing + "." + sign("sha256", Buffer.from(signing), {key,dsaEncoding:"ieee-p1363"}).toString("base64url");
  const url = new URL("https://api.appstoreconnect.apple.com/v1/" + path);
  for (const [k,v] of Object.entries(params)) url.searchParams.set(k,v);
  const r = await fetch(url,{ method:body ? "POST" : "GET", headers:{ Authorization:"Bearer " + jwt, ...(body ? {"Content-Type":"application/json"} : {}) }, body:body && JSON.stringify(body), signal:AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error("App Store Connect request failed (" + r.status + ").");
  if (r.status === 204) return null;
  return r.json();
}
const apps = await get("apps",{"filter[bundleId]":"com.ssvasia.expertai",limit:"2"});
if (apps.data?.length !== 1) throw new Error("The exact Expert AI bundle ID could not be confirmed in App Store Connect.");
const appId = apps.data[0].id;
async function exactBuild(number="20") {
  const result = await get("builds",{"filter[app]":appId,"filter[version]":number,"include":"preReleaseVersion","limit":"30"});
  if (result.links?.next) throw new Error("Build number lookup requires manual disambiguation.");
  return (result.data || []).find(({attributes,relationships}) => attributes.version === number && (result.included||[])
    .some(v => v.type === "preReleaseVersions" && v.id === relationships?.preReleaseVersion?.data?.id && v.attributes?.version === "1.5.5" && v.attributes?.platform === "IOS"));
}

if (mode === "attach-existing-internal") {
  const [previous,target] = await Promise.all([exactBuild("19"),exactBuild()]);
  if (!previous || !target || target.id===previous.id || target.attributes.processingState!=="VALID" || target.attributes.expired) throw new Error("Cannot confirm exact valid Build 20 and reference Build 19.");
  async function internalGroups(build) {
    const detail = await get("builds/"+encodeURIComponent(build.id),{include:"betaGroups"});
    const relation=detail.data?.relationships?.betaGroups;
    if (relation?.links?.next || !Array.isArray(relation?.data)) throw new Error("Could not resolve all groups safely.");
    const related=new Set(relation.data.map(g=>g.id));
    const groups=(detail.included||[]).filter(g=>g.type==="betaGroups" && related.has(g.id));
    if(groups.length!==related.size) throw new Error("Apple did not supply all tester-group metadata.");
    return groups.filter(g=>g.attributes?.isInternalGroup===true);
  }
  const source = await internalGroups(previous);
  if(source.length!==1) throw new Error("Build 19 does not have exactly one identifiable internal group; no group changed.");
  const intended=source[0];
  const contains=async()=> (await internalGroups(target)).some(g=>g.id===intended.id);
  if (!await contains()) {
    await get("betaGroups/"+encodeURIComponent(intended.id)+"/relationships/builds",{}, {data:[{type:"builds",id:target.id}]});
  }
  for(let i=0;i<6;i++) {
    if(await contains()) { console.log("Build 20 verified in the existing Build 19 internal TestFlight group."); break; }
    if(i===5) throw new Error("Build 20 internal group linkage was not yet visible.");
    await new Promise(r=>setTimeout(r,3000));
  }
} else if (mode === "status-only") {
  const b = await exactBuild();
  if (!b) {
    console.log("App Store Connect has not returned iOS 1.5.5 Build 20 yet.");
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
    console.log("Build 20 TestFlight status " + JSON.stringify({processingState:b.attributes.processingState,internalState,linkedInternalGroups:matchingGroups}));
  }
} else if (mode === "assert-missing") {
  if (await exactBuild()) throw new Error("iOS version 1.5.5 Build 20 is already present. No second upload was attempted.");
  console.log("Exact bundle confirmed. There is no existing iOS 1.5.5 Build 20.");
} else {
  for (let n=0; n<12; n++) {
    const b = await exactBuild();
    if (b) {
      const state = b.attributes.processingState;
      if (state === "FAILED" || state === "INVALID") throw new Error("Apple reports processing " + state + " for Build 20.");
      console.log("App Store Connect sees iOS 1.5.5 Build 20: " + state + ".");
      if (state === "VALID") break;
    }
    if (n===11) console.log("Upload was accepted; Apple processing has not yet been confirmed complete.");
    else await new Promise(r=>setTimeout(r,10000));
  }
}
