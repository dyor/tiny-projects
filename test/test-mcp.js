const assert = require('assert');
const path = require('path');
const fs = require('fs');
const { TinyProjectsStore } = require('../store.js');

const TEST_DB = path.join(__dirname, 'test_data.json');
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);

console.log('🧪 Starting TinyProjects MCP & Store Tests...\n');

const store = new TinyProjectsStore(TEST_DB);

// 1. Initial data check
const projects = store.getProjects();
assert(projects.length >= 3, 'Should load default projects');
console.log('✅ Default projects loaded:', projects.length);

const tasks = store.getTasks({ status: 'all' });
assert(tasks.length >= 5, 'Should load default tasks');
console.log('✅ Default tasks loaded:', tasks.length);

// 2. get_next_task test
const nextTask = store.getNextTask();
assert(nextTask, 'Next task should exist');
assert.strictEqual(nextTask.title, 'Prepare beta onboarding email sequence');
console.log('✅ get_next_task returned top priority:', nextTask.title);

// 3. add_task test with user example "NEP lite FR"
const nepTask = store.addTask({
  title: 'NEP lite FR',
  project: 'Product Launch',
  priority: 'top'
});
assert.strictEqual(nepTask.title, 'NEP lite FR');
assert.strictEqual(nepTask.projectName, 'Product Launch');
console.log('✅ add_task added "NEP lite FR" with top priority rank:', nepTask.rank);

// 4. verify "NEP lite FR" is now next task
const nextTaskAfterAdd = store.getNextTask();
assert.strictEqual(nextTaskAfterAdd.title, 'NEP lite FR');
console.log('✅ get_next_task now correctly returns:', nextTaskAfterAdd.title);

// 5. complete_task fuzzy matching test (e.g. user says "mark NEP lite FR as complete")
const completedNep = store.completeTask('NEP lite FR');
assert.strictEqual(completedNep.completed, true);
assert(completedNep.completedAt > 0);
console.log('✅ completeTask successfully matched & completed "NEP lite FR"');

// 6. Next task after completion
const nextTaskAfterComplete = store.getNextTask();
assert.strictEqual(nextTaskAfterComplete.title, 'Prepare beta onboarding email sequence');
console.log('✅ Next task rolled to next in priority:', nextTaskAfterComplete.title);

// 7. Snooze task test
const snoozed = store.snoozeTask('Design mobile responsive hero section', '1day');
assert(snoozed.snoozedUntil > Date.now());
assert.strictEqual(snoozed.status, 'snoozed');
console.log('✅ snoozeTask successfully snoozed task for 1 day');

// 8. Unsnooze task test
const unsnoozed = store.unsnoozeTask('Design mobile responsive hero section');
assert.strictEqual(unsnoozed.snoozedUntil, null);
assert.strictEqual(unsnoozed.status, 'pending');
console.log('✅ unsnoozeTask successfully moved task back to pending');

// 9. Reorder / priority swapping test
const task1 = store.findTask('Finalize pricing tiers');
const task2 = store.findTask('Review contractor estimates');
const initialRank1 = task1.rank;
const initialRank2 = task2.rank;

store.setTaskPriority(task1.id, { position: 'swap', swapWithQuery: task2.id });
const swapped1 = store.findTask(task1.id);
const swapped2 = store.findTask(task2.id);
assert.strictEqual(swapped1.rank, initialRank2);
assert.strictEqual(swapped2.rank, initialRank1);
console.log('✅ setTaskPriority successfully swapped ranks');

// 10. Summary test
const summary = store.getSummary();
assert.strictEqual(typeof summary.pendingCount, 'number');
assert.strictEqual(typeof summary.totalProjects, 'number');
console.log('✅ getSummary returned dashboard status:', summary.pendingCount, 'pending across', summary.totalProjects, 'projects');

// Clean up
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);

console.log('\n🎉 ALL TESTS PASSED SUCCESSFULLY!');
