const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const input=fs.readFileSync('lib/image-upload.ts','utf8');
const js=ts.transpileModule(input,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
function create(os,{cancel=false,granted=true}={}) {
 const events=[], mod={};
 const picker = {
   UIImagePickerPreferredAssetRepresentationMode:{Compatible:'compatible'},
   requestCameraPermissionsAsync:async()=>{events.push(['camera-permission']);return {granted};},
   requestMediaLibraryPermissionsAsync:async()=>{events.push(['photos-permission']);return {granted};},
   launchCameraAsync:async options=>{events.push(['camera',JSON.parse(JSON.stringify(options))]);return {canceled:cancel,assets:cancel?null:[{uri:'mock://camera'}]};},
   launchImageLibraryAsync:async options=>{events.push(['picker',JSON.parse(JSON.stringify(options))]);return {canceled:cancel,assets:cancel?null:[{uri:'mock://picked'}]};},
 };
 vm.runInNewContext(js,{exports:mod,require:name=>{
  if(name==='react-native')return {Platform:{OS:os}};
  if(name==='expo-image-picker')return picker;
  if(name==='expo-image-manipulator')return {manipulateAsync(){throw Error('Must not encode photo while choosing it');}};
  if(name==='./image-analysis')return {analyzeImageOnDevice:async uri=>{events.push(['analyze',uri]);return {labels:[]};}};
  throw Error('Unexpected dependency '+name);
 }});
 return {events,pick:mod.pickAndAnalyzeImage};
}
(async()=>{
 let io=create('ios',{granted:false});
 assert.equal((await io.pick(false)).uri,'mock://picked');
 assert.deepEqual(io.events,[['picker',{quality:0.8,allowsEditing:false,mediaTypes:['images'],allowsMultipleSelection:false,exif:false,preferredAssetRepresentationMode:'compatible'}],['analyze','mock://picked']]);
 io=create('ios',{cancel:true});
 assert.equal(await io.pick(false),null);
 assert.deepEqual(io.events.map(([event])=>event),['picker']);
 io=create('ios',{granted:false});
 assert.equal(await io.pick(true),null);
 assert.deepEqual(io.events,[['camera-permission']]);
 io=create('ios');
 assert.equal((await io.pick(true)).uri,'mock://camera');
 assert.deepEqual(io.events,[['camera-permission'],['camera',{quality:0.8,allowsEditing:false}],['analyze','mock://camera']]);
 for(const os of ['android','web']) {
   io=create(os);
   assert.equal((await io.pick(false)).uri,'mock://picked');
   assert.deepEqual(io.events,[['photos-permission'],['picker',{quality:0.8,allowsEditing:false}],['analyze','mock://picked']]);
 }
 const config=JSON.parse(fs.readFileSync('app.json','utf8')).expo;
 assert.match(config.ios.infoPlist.NSPhotoLibraryUsageDescription,/floor plan or a screenshot/);
 assert.match(config.ios.infoPlist.NSPhotoLibraryUsageDescription,/only the photo you choose/);
 assert.ok(!config.ios.infoPlist.NSPhotoLibraryAddUsageDescription);
 const camera=config.plugins.find(p=>Array.isArray(p)&&p[0]==='expo-camera')[1].cameraPermission;
 assert.match(camera,/scan a QR code/); assert.match(camera,/capture a photo such as a sketch/);
 const paywall=fs.readFileSync('features/billing/apple-subscriptions.tsx','utf8');
 assert.match(paywall,/https:\/\/www\.apple\.com\/legal\/internet-services\/itunes\/dev\/stdeula\//);
 assert.match(paywall,/https:\/\/ssv\.asia\/privacy-policy\//);
 assert.match(paywall,/ios-subscription-terms[\s\S]{1,180}openExternalUrl\(APPLE_TERMS_URL/);
 assert.match(paywall,/ios-subscription-privacy[\s\S]{1,180}openExternalUrl\(PRIVACY_POLICY_URL/);
 assert.ok(paywall.indexOf('ios-subscription-privacy') < paywall.indexOf('onPress={() => void startPurchase(selectedSku)}'));
 assert.match(paywall,/await restorePurchasesRef\.current/);
 assert.match(paywall,/selectedProduct\.displayPrice[\s\S]{0,50}per|displayPrice[\s\S]{0,40}period/);
 console.log('PASS: iOS selected-photo picker never requests gallery permission; cancel/camera/other platform behavior and StoreKit disclosure wiring checked.');
})().catch(error=>{console.error(error);process.exitCode=1;});

const renewalCopy = require('node:fs').readFileSync('features/billing/apple-subscriptions.tsx', 'utf8');
require('node:assert/strict').match(renewalCopy, /bills the price shown.*renews automatically unless you cancel.*Apple Subscriptions/);
require('node:assert/strict').doesNotMatch(renewalCopy, /Confirm the product is cleared for sale/);