#!/usr/bin/env node
const path = require('path');
const { TinyProjectsStore } = require('./store.js');

const dataPath = process.env.TINY_PROJECTS_DATA_PATH || path.join(__dirname, 'data.json');
const store = new TinyProjectsStore(dataPath);

const args = process.argv.slice(2);
const command = args[0];

function printHelp() {
  console.log(`Usage:
  node /Users/mattdyor/DyorProjects/tiny-projects/cli.js add "<title>" [--project "<project>"] [--priority top|bottom]
  node /Users/mattdyor/DyorProjects/tiny-projects/cli.js complete "<task id or title>"
  node /Users/mattdyor/DyorProjects/tiny-projects/cli.js list [--project "<project>"] [--status pending|completed|snoozed|all]
  node /Users/mattdyor/DyorProjects/tiny-projects/cli.js next [--project "<project>"]
  node /Users/mattdyor/DyorProjects/tiny-projects/cli.js projects
  node /Users/mattdyor/DyorProjects/tiny-projects/cli.js summary`);
}

function getFlag(flagName, defaultValue = null) {
  const idx = args.indexOf(flagName);
  if (idx !== -1 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  return defaultValue;
}

try {
  if (!command || command === '--help' || command === '-h') {
    printHelp();
    process.exit(0);
  }

  if (command === 'add') {
    const title = args[1];
    if (!title || title.startsWith('--')) {
      console.error('Error: Task title is required.');
      printHelp();
      process.exit(1);
    }
    const project = getFlag('--project', null);
    const priority = getFlag('--priority', 'top');
    const task = store.addTask({ title, project, priority });
    console.log(JSON.stringify(task, null, 2));
  } else if (command === 'complete') {
    const query = args[1];
    const task = store.completeTask(query);
    console.log(JSON.stringify(task, null, 2));
  } else if (command === 'list') {
    const project = getFlag('--project', null);
    const status = getFlag('--status', 'pending');
    const tasks = store.getTasks({ project, status });
    console.log(JSON.stringify(tasks, null, 2));
  } else if (command === 'next') {
    const project = getFlag('--project', null);
    const task = store.getNextTask(project);
    console.log(JSON.stringify(task, null, 2));
  } else if (command === 'projects') {
    console.log(JSON.stringify(store.getProjects(), null, 2));
  } else if (command === 'summary') {
    console.log(JSON.stringify(store.getSummary(), null, 2));
  } else {
    console.error(`Unknown command: ${command}`);
    printHelp();
    process.exit(1);
  }
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
