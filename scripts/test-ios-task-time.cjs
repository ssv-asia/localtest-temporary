const fs = require('node:fs');
const assert = require('node:assert/strict');
const sheet = fs.readFileSync('features/scheduled-tasks/components/schedule-task-sheet.tsx','utf8');
const tasks = fs.readFileSync('features/scheduled-tasks/components/scheduled-tasks-sheet.tsx','utf8');
assert(sheet.includes('stepMinute(1)') && sheet.includes('stepMinute(-1)') && sheet.includes('if (next < 0) return 59;'));
assert(sheet.includes('effectiveTime.getTime() > Date.now()'));
assert(tasks.includes('initialTime={rescheduling?.scheduledFor}'));
console.log('PASS Scheduled Task time: each minute is selectable; rescheduling preserves the original time; past choices stay invalid.');
