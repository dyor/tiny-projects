#!/usr/bin/env node

const { McpServer, ResourceTemplate } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const path = require('path');
const { TinyProjectsStore, DEFAULT_DATA_PATH } = require('./store.js');

const store = new TinyProjectsStore(process.env.TINY_PROJECTS_DATA_PATH || DEFAULT_DATA_PATH);

const server = new McpServer({
  name: 'tiny-projects',
  version: '1.0.0'
});

/* ============================================================
   Helper Formatters
   ============================================================ */
function formatTask(task) {
  let statusStr = task.status;
  let extra = '';
  if (task.status === 'snoozed' && task.snoozedUntil) {
    extra = ` (snoozed until ${new Date(task.snoozedUntil).toLocaleDateString()})`;
  } else if (task.status === 'completed' && task.completedAt) {
    extra = ` (completed ${new Date(task.completedAt).toLocaleDateString()})`;
  }
  return `[${task.projectName}] ${task.title} (ID: ${task.id}, Status: ${statusStr}${extra}, Rank: ${task.rank})`;
}

function formatTasksList(tasks, header = 'Tasks:') {
  if (tasks.length === 0) {
    return `${header} No tasks found.`;
  }
  const lines = tasks.map((t, idx) => `${idx + 1}. [${t.projectName}] ${t.title} (ID: ${t.id} | Status: ${t.status} | Priority Rank: ${t.rank})`);
  return `${header} (${tasks.length} total)\n` + lines.join('\n');
}

/* ============================================================
   Tools
   ============================================================ */

// 1. get_next_task
server.tool(
  'get_next_task',
  'Get the highest priority active pending task to work on next. Can optionally filter by project name or ID.',
  {
    project: z.string().optional().describe('Optional project name (e.g. "Product Launch", "Personal Website") or project ID')
  },
  async ({ project }) => {
    try {
      const task = store.getNextTask(project);
      if (!task) {
        return {
          content: [{
            type: 'text',
            text: project 
              ? `No pending tasks found for project "${project}". All caught up!`
              : 'No pending tasks found across any projects. All caught up!'
          }]
        };
      }
      return {
        content: [{
          type: 'text',
          text: `🎯 Next Task to Work On:\n• Project: ${task.projectName}\n• Task: ${task.title}\n• Task ID: ${task.id}\n• Priority Rank: ${task.rank}`
        }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Error fetching next task: ${err.message}` }]
      };
    }
  }
);

// 2. list_tasks
server.tool(
  'list_tasks',
  'List tasks sorted by priority (highest priority first). Can filter by status (pending, snoozed, completed, all), project, search keyword, or limit.',
  {
    status: z.enum(['pending', 'snoozed', 'completed', 'all']).optional().default('pending').describe('Filter by task status (default: "pending")'),
    project: z.string().optional().describe('Filter by project name or ID'),
    search: z.string().optional().describe('Keyword to search in task title'),
    limit: z.number().optional().describe('Maximum number of tasks to return')
  },
  async ({ status, project, search, limit }) => {
    try {
      const tasks = store.getTasks({ status, project, search, limit });
      const text = formatTasksList(tasks, `📋 ${status ? status.toUpperCase() : 'PENDING'} TASKS`);
      return {
        content: [{ type: 'text', text }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Error listing tasks: ${err.message}` }]
      };
    }
  }
);

// 3. complete_task
server.tool(
  'complete_task',
  'Mark a task as completed. You can provide the task ID or a search string matching the task title (e.g. "NEP lite FR" or "Prepare beta onboarding").',
  {
    task: z.string().describe('Task ID or title query (e.g. "NEP lite FR", "task_1", "onboarding")')
  },
  async ({ task }) => {
    try {
      const completed = store.completeTask(task);
      return {
        content: [{
          type: 'text',
          text: `✅ Marked as complete: "${completed.title}" in [${completed.projectName}] (ID: ${completed.id})`
        }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Failed to complete task: ${err.message}` }]
      };
    }
  }
);

// 4. uncomplete_task
server.tool(
  'uncomplete_task',
  'Reopen/uncomplete a task, marking it back as active pending.',
  {
    task: z.string().describe('Task ID or title query')
  },
  async ({ task }) => {
    try {
      const reopened = store.uncompleteTask(task);
      return {
        content: [{
          type: 'text',
          text: `🔄 Reopened task (now pending): "${reopened.title}" in [${reopened.projectName}] (ID: ${reopened.id})`
        }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Failed to uncomplete task: ${err.message}` }]
      };
    }
  }
);

// 5. add_task
server.tool(
  'add_task',
  'Add a new task to TinyProjects. If the specified project does not exist, it will be automatically created. Priority can be "top" (highest priority) or "bottom" (lowest priority, default).',
  {
    title: z.string().describe('The task title/description (e.g. "Review Q3 roadmap", "NEP lite FR")'),
    project: z.string().optional().describe('Project name or ID (e.g. "Product Launch", "Personal Website"). Defaults to first project if omitted.'),
    priority: z.enum(['top', 'bottom']).optional().default('bottom').describe('Where to rank the new task: "top" (highest priority) or "bottom" (lowest priority)')
  },
  async ({ title, project, priority }) => {
    try {
      const newTask = store.addTask({ title, project, priority });
      return {
        content: [{
          type: 'text',
          text: `➕ Added new task: "${newTask.title}" to project [${newTask.projectName}] (ID: ${newTask.id}, Priority: ${priority}, Rank: ${newTask.rank})`
        }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Failed to add task: ${err.message}` }]
      };
    }
  }
);

// 6. snooze_task
server.tool(
  'snooze_task',
  'Snooze a task until later so it disappears from pending until the snooze period ends. Supports "1day", "2days", "1week", or "YYYY-MM-DD".',
  {
    task: z.string().describe('Task ID or title query'),
    until: z.string().describe('Duration ("1day", "2days", "1week") or date ("YYYY-MM-DD")')
  },
  async ({ task, until }) => {
    try {
      const snoozed = store.snoozeTask(task, until);
      const wakeDate = new Date(snoozed.snoozedUntil).toLocaleString();
      return {
        content: [{
          type: 'text',
          text: `⏰ Snoozed task: "${snoozed.title}" until ${wakeDate} (ID: ${snoozed.id})`
        }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Failed to snooze task: ${err.message}` }]
      };
    }
  }
);

// 7. unsnooze_task
server.tool(
  'unsnooze_task',
  'Unsnooze a snoozed task and move it back to active pending status immediately.',
  {
    task: z.string().describe('Task ID or title query')
  },
  async ({ task }) => {
    try {
      const unsnoozed = store.unsnoozeTask(task);
      return {
        content: [{
          type: 'text',
          text: `🔔 Unsnoozed task (now pending): "${unsnoozed.title}" (ID: ${unsnoozed.id})`
        }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Failed to unsnooze task: ${err.message}` }]
      };
    }
  }
);

// 8. set_task_priority
server.tool(
  'set_task_priority',
  'Change priority of a task. Can move to "top" priority, "bottom" priority, or "swap" rank with another task.',
  {
    task: z.string().describe('Task ID or title to reprioritize'),
    position: z.enum(['top', 'bottom', 'swap']).describe('Target position: "top", "bottom", or "swap"'),
    swapWith: z.string().optional().describe('Task ID or title of the second task when position is "swap"')
  },
  async ({ task, position, swapWith }) => {
    try {
      const updated = store.setTaskPriority(task, { position, swapWithQuery: swapWith });
      return {
        content: [{
          type: 'text',
          text: `📶 Updated priority for "${updated.title}" (New Rank: ${updated.rank})`
        }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Failed to set task priority: ${err.message}` }]
      };
    }
  }
);

// 9. update_task
server.tool(
  'update_task',
  'Update a task title or move it to a different project.',
  {
    task: z.string().describe('Task ID or current title query'),
    newTitle: z.string().optional().describe('New task title'),
    project: z.string().optional().describe('New project name or ID to move task into')
  },
  async ({ task, newTitle, project }) => {
    try {
      const updated = store.updateTask(task, { title: newTitle, project });
      return {
        content: [{
          type: 'text',
          text: `✏️ Updated task: "${updated.title}" in [${updated.projectName}] (ID: ${updated.id})`
        }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Failed to update task: ${err.message}` }]
      };
    }
  }
);

// 10. delete_task
server.tool(
  'delete_task',
  'Permanently delete a task from TinyProjects.',
  {
    task: z.string().describe('Task ID or title to delete')
  },
  async ({ task }) => {
    try {
      const deleted = store.deleteTask(task);
      return {
        content: [{
          type: 'text',
          text: `🗑️ Deleted task: "${deleted.title}" (ID: ${deleted.id})`
        }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Failed to delete task: ${err.message}` }]
      };
    }
  }
);

// 11. list_projects
server.tool(
  'list_projects',
  'List all projects with task counts (pending, snoozed, completed) and current top task.',
  {},
  async () => {
    try {
      const summary = store.getSummary();
      const lines = summary.projects.map((p, idx) => {
        const top = p.topTask ? ` | Top task: "${p.topTask}"` : ' | (No pending tasks)';
        return `${idx + 1}. [${p.name}] (ID: ${p.id}) — ${p.pendingCount} pending, ${p.snoozedCount} snoozed, ${p.completedCount} completed${top}`;
      });
      const text = `📁 PROJECTS (${summary.totalProjects} total):\n` + lines.join('\n');
      return {
        content: [{ type: 'text', text }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Error listing projects: ${err.message}` }]
      };
    }
  }
);

// 12. create_project
server.tool(
  'create_project',
  'Create a new project in TinyProjects.',
  {
    name: z.string().describe('Name of the new project'),
    color: z.string().optional().describe('Hex color code (e.g. #6366f1, #ec4899, #10b981)')
  },
  async ({ name, color }) => {
    try {
      const proj = store.createProject(name, color);
      return {
        content: [{
          type: 'text',
          text: `📁 Created project: "${proj.name}" (ID: ${proj.id}, Color: ${proj.color}, Rank: ${proj.rank})`
        }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Failed to create project: ${err.message}` }]
      };
    }
  }
);

// 13. delete_project
server.tool(
  'delete_project',
  'Delete a project and optionally all of its associated tasks.',
  {
    project: z.string().describe('Project name or ID to delete'),
    deleteTasks: z.boolean().optional().default(true).describe('Whether to also delete all tasks under this project (default: true)')
  },
  async ({ project, deleteTasks }) => {
    try {
      const result = store.deleteProject(project, deleteTasks);
      return {
        content: [{
          type: 'text',
          text: `🗑️ Deleted project "${result.project.name}" (ID: ${result.project.id}) and ${result.deletedTasksCount} associated task(s).`
        }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Failed to delete project: ${err.message}` }]
      };
    }
  }
);

// 14. get_projects_summary
server.tool(
  'get_projects_summary',
  'Get a high-level summary overview of all projects, task counts, and the current overall top priority task.',
  {},
  async () => {
    try {
      const s = store.getSummary();
      let text = `⚡ TINYPROJECTS SUMMARY DASHBOARD\n`;
      text += `• Projects: ${s.totalProjects}\n`;
      text += `• Tasks: ${s.totalTasks} total (${s.pendingCount} pending, ${s.snoozedCount} snoozed, ${s.completedCount} completed)\n`;
      if (s.nextTask) {
        text += `• 🎯 Overall Next Task: "${s.nextTask.title}" [${s.nextTask.projectName}]\n`;
      } else {
        text += `• 🎯 Overall Next Task: None (all caught up!)\n`;
      }
      text += `\n📁 Projects Breakdown:\n`;
      s.projects.forEach(p => {
        text += `  - ${p.name}: ${p.pendingCount} pending, ${p.snoozedCount} snoozed, ${p.completedCount} completed`;
        if (p.topTask) text += ` (Next: "${p.topTask}")`;
        text += `\n`;
      });
      return {
        content: [{ type: 'text', text: text.trim() }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Error getting summary: ${err.message}` }]
      };
    }
  }
);

/* ============================================================
   Resources
   ============================================================ */
server.resource(
  'tasks',
  'tinyprojects://tasks',
  { description: 'Complete list of all tasks across all projects in TinyProjects' },
  async () => {
    const data = store.load();
    const tasks = store.getTasks({ status: 'all' });
    return {
      contents: [{
        uri: 'tinyprojects://tasks',
        mimeType: 'application/json',
        text: JSON.stringify(tasks, null, 2)
      }]
    };
  }
);

server.resource(
  'projects',
  'tinyprojects://projects',
  { description: 'Complete list of all projects in TinyProjects' },
  async () => {
    const projects = store.getProjects();
    return {
      contents: [{
        uri: 'tinyprojects://projects',
        mimeType: 'application/json',
        text: JSON.stringify(projects, null, 2)
      }]
    };
  }
);

server.resource(
  'summary',
  'tinyprojects://summary',
  { description: 'Quick text dashboard summary of TinyProjects' },
  async () => {
    const summary = store.getSummary();
    return {
      contents: [{
        uri: 'tinyprojects://summary',
        mimeType: 'text/plain',
        text: JSON.stringify(summary, null, 2)
      }]
    };
  }
);

/* ============================================================
   Prompts
   ============================================================ */
server.prompt(
  'what_next',
  { description: 'Identify the highest priority task and suggest a quick action plan' },
  () => {
    const nextTask = store.getNextTask();
    const summary = store.getSummary();
    return {
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `I want to focus on my most important task right now.

Current TinyProjects status:
- Total pending tasks: ${summary.pendingCount}
- Highest priority task: ${nextTask ? `"${nextTask.title}" in project [${nextTask.projectName}] (ID: ${nextTask.id})` : 'None'}

Please review this task, tell me why it is top priority, and provide a clear 3-step action plan to complete it efficiently.`
        }
      }]
    };
  }
);

server.prompt(
  'daily_briefing',
  { description: 'Generate a daily briefing of tasks and priorities across all projects' },
  () => {
    const summary = store.getSummary();
    const pendingTasks = store.getTasks({ status: 'pending', limit: 10 });
    const snoozedTasks = store.getTasks({ status: 'snoozed', limit: 5 });

    return {
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Please give me a morning briefing of my TinyProjects:

Projects Summary:
${JSON.stringify(summary.projects, null, 2)}

Top Pending Tasks:
${pendingTasks.map(t => `- [${t.projectName}] ${t.title}`).join('\n')}

Upcoming Snoozed Tasks:
${snoozedTasks.map(t => `- [${t.projectName}] ${t.title} (Snoozed until ${new Date(t.snoozedUntil).toLocaleDateString()})`).join('\n') || 'None'}

Please give me an inspiring overview, recommend the top 3 focus items for today, and highlight anything needing attention.`
        }
      }]
    };
  }
);

/* ============================================================
   Server Startup
   ============================================================ */
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[TinyProjects MCP Server] Connected and running via stdio');
}

if (require.main === module) {
  main().catch(err => {
    console.error('[TinyProjects MCP Server] Fatal error:', err);
    process.exit(1);
  });
}

module.exports = { server, store };
