const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = path => fs.readFileSync(path, 'utf8');
const panel = read('components/side-panel.tsx');
const chat = read('app/simple-chat.tsx');
const onboarding = read('features/onboarding/components/ios-onboarding.tsx');

assert.match(panel, /Platform\.OS === 'ios' \? 'Your Knowledge' : 'Workspace'/);
assert.match(panel, /const TAB_ORDER: PanelTab\[\] = \['github', 'projects', 'documents'\]/);
assert.match(panel, /t === 'documents' \? 'Documents' : t === 'projects' \? 'Projects' : 'Archive'/);
assert.match(panel, /<GithubPanel colors=\{colors\} onOpenFile=\{onOpenArchiveFile\}/);
assert.match(chat, /registerOnboardingChild\('workspace', 'toolbar'[\s\S]*?onPress=\{\(\) => setSidePanelOpen\(\(v\) => !v\)\}[\s\S]*?Platform\.OS === 'ios'\s*\? \(sidePanelOpen \? 'Close Your Knowledge' : 'Open Your Knowledge'\)[\s\S]*?'Open workspace panel \(documents & canvas\)'/);
assert.match(chat, /openWorkspace !== 'archive'[\s\S]+setSidePanelOpen\(true\)/);
assert.match(chat, /<SidePanel\s+visible=\{sidePanelOpen && !onboardingOpen\}/);
assert.match(onboarding, /icon: 'archive-outline', label: 'Your Knowledge', detail: 'Open Archive, Projects and Documents\.'/);
console.log('PASS iOS Your Knowledge: sheet title, accessible toolbar and onboarding labels; tab, visibility and link contracts unchanged.');
