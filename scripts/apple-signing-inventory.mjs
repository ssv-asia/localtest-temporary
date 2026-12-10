import { createCipheriv, createPrivateKey, createPublicKey, publicEncrypt, constants, randomBytes, sign, X509Certificate } from "node:crypto";
import { writeFileSync } from "node:fs";

const origin = "https://api.appstoreconnect.apple.com";
const input=process.env;
const receiver = createPublicKey(Buffer.from(input.INVENTORY_RECIPIENT_B64??"", "base64").toString("utf8"));
if (receiver.asymmetricKeyType!=="rsa"||receiver.asymmetricKeyDetails?.modulusLength<3072) throw new Error("Inventory recipient key is invalid.");
const issued = Math.floor(Date.now()/1000), encode = x=>Buffer.from(JSON.stringify(x)).toString("base64url");
const jwtBody=encode({alg:"ES256",kid:input.APP_STORE_CONNECT_KEY_ID,typ:"JWT"})+"."+encode({
  iss:input.APP_STORE_CONNECT_ISSUER_ID,iat:issued,exp:issued+600,aud:"appstoreconnect-v1",
  scope:["GET /v1/certificates","GET /v1/profiles"],
});
const signer=createPrivateKey(input.APP_STORE_CONNECT_PRIVATE_KEY);
const token=jwtBody+"."+sign("sha256",Buffer.from(jwtBody),{key:signer,dsaEncoding:"ieee-p1363"}).toString("base64url");
async function pages(path,query){
 let current=new URL(path,origin);
 current.search=new URLSearchParams(query);
 const entries=[], includes=new Map();
 for(let i=0;i<20;i++){
  if(current.origin!==origin||current.pathname!==path)throw new Error("Unexpected inventory pagination.");
  const r=await fetch(current,{headers:{authorization:"Bearer "+token},redirect:"error",signal:AbortSignal.timeout(12_000)});
  if(!r.ok)throw new Error("Apple signing inventory request returned HTTP "+r.status+".");
  const page=await r.json();
  if(!Array.isArray(page.data))throw new Error("Apple returned an incomplete inventory.");
  entries.push(...page.data);
  for(const x of page.included??[])includes.set(x.type+":"+x.id,x.attributes);
  if(!page.links?.next)return {entries,includes};
  current=new URL(page.links.next);
 }
 throw new Error("Inventory pagination exceeded the safety limit.");
}
const [certs,profiles]=await Promise.all([
 pages("/v1/certificates",{limit:200,"fields[certificates]":"displayName,certificateType,serialNumber,certificateContent,expirationDate,platform,activated"}),
 pages("/v1/profiles",{limit:200,include:"bundleId,certificates","limit[certificates]":50,"fields[profiles]":"name,profileType,profileState,createdDate,expirationDate,bundleId,certificates","fields[bundleIds]":"identifier","fields[certificates]":"certificateType"}),
]);
const result={checkedAt:new Date().toISOString(),certificates:certs.entries.map(({id,attributes})=>{
 const {certificateContent,...metadata}=attributes;
 let identity=null;
 if(certificateContent){const cert=new X509Certificate(Buffer.from(certificateContent,"base64"));identity={validFrom:cert.validFrom,fingerprint:cert.fingerprint256};}
 return {id,...metadata,...identity};
}),profiles:profiles.entries.map(({id,attributes,relationships})=>({
 id,...attributes,bundle:profiles.includes.get("bundleIds:"+relationships?.bundleId?.data?.id)?.identifier??null,
 certificateIds:Array.isArray(relationships?.certificates?.data)?relationships.certificates.data.map(x=>x.id):null,
 linksComplete:!relationships?.certificates?.links?.next &&
  (!Number.isInteger(relationships?.certificates?.meta?.paging?.total)||
   relationships.certificates.meta.paging.total===relationships.certificates.data?.length),
}))};
const secret=randomBytes(32),iv=randomBytes(12);
const cipher=createCipheriv("aes-256-gcm",secret,iv);
const encrypted=Buffer.concat([cipher.update(JSON.stringify(result),"utf8"),cipher.final()]);
const b64=x=>x.toString("base64");
writeFileSync("signing-inventory.enc.json",JSON.stringify({key:b64(publicEncrypt({key:receiver,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:"sha256"},secret)),iv:b64(iv),tag:b64(cipher.getAuthTag()),ciphertext:b64(encrypted)}),{mode:0o600});
console.log("Encrypted read-only signing inventory prepared.");
