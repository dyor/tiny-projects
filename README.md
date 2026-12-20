# ⚡ TinyProjects

The smallest, cleanest little website & MCP tool in the world to manage a handful of projects and tasks with dual-view priority sorting, drag-and-drop rank swapping, and AI agent integration.

---

## 🤖 AI Agent & MCP Integration (Jetski, Claude, Cursor, Windsurf)

TinyProjects includes a native **Model Context Protocol (MCP)** server so you can pair program with your AI agents and manage tasks naturally from your chat prompt!

### What you can say to your Agent:
- *"What is my next task?"*
- *"Mark NEP lite FR as complete"*
- *"Add task 'Review contract' to House Remodel as top priority"*
- *"Snooze 'Design hero section' for 2 days"*
- *"Give me a summary of my projects"*

---

### 🛠️ Configured MCP Tools

| Tool | Description |
| :--- | :--- |
| **`get_next_task`** | Returns the single highest-priority active pending task (optionally for a specific project). |
| **`list_tasks`** | Lists tasks sorted by priority with filters: `status` (pending/snoozed/completed/all), `project`, `search`, `limit`. |
| **`complete_task`** | Marks a task as complete by ID or fuzzy title match (e.g. `NEP lite FR`). |
| **`uncomplete_task`** | Reopens a completed task back to active pending. |
| **`add_task`** | Adds a new task to a project (auto-creates project if needed, optional `priority: "top"` or `"bottom"`). |
| **`snooze_task`** | Snoozes a task for `1day`, `2days`, `1week`, or a specific date `YYYY-MM-DD`. |
| **`unsnooze_task`** | Unsnoozes a task immediately. |
| **`set_task_priority`** | Sets task priority to `top`, `bottom`, or swaps rank with another task. |
| **`update_task`** | Updates task title or changes its project. |
| **`delete_task`** | Deletes a task by ID or title. |
| **`list_projects`** | Lists all projects with pending, snoozed, and completed task stats. |
| **`create_project`** | Creates a new project with optional custom color. |
| **`delete_project`** | Deletes a project and its tasks. |
| **`get_projects_summary`** | Dashboard overview of all projects, total tasks, and top priority items. |

---

### ⚙️ How to Connect with AI Agents

#### 1. Jetski / Gemini CLI
Add to `~/.gemini/config/mcp_config.json`:
```json
{
  "mcpServers": {
    "tiny-projects": {
      "command": "node",
      "args": ["/Users/mattdyor/DyorProjects/tiny-projects/server.js"],
      "env": {
        "TINY_PROJECTS_DATA_PATH": "/Users/mattdyor/DyorProjects/tiny-projects/data.json"
      }
    }
  }
}
```

#### 2. Claude Desktop (`~/Library/Application Support/Claude/claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "tiny-projects": {
      "command": "node",
      "args": ["/Users/mattdyor/DyorProjects/tiny-projects/server.js"]
    }
  }
}
```

---

## 🌟 Web Features

- **📁 View 1: By Project**:
  - Organized by project cards in order of project priority.
  - **Drag and drop project headers** (via the `⋮⋮` grab handle) onto any other project card to swap project priority!
  - **Collapsible project cards**: Smooth collapse/expand toggle with smart default states.
  - Tasks inside each project are automatically sorted by relative priority.
  - Drag and drop tasks onto any other task **within the same project** to swap their priorities.
  - Collapsible task segments (Pending, Snoozed, and Completed).
  - Flexible snooze options (1 day, 2 days, 1 week, or custom date).
  - Inline `+ Add a task` input directly on each project card.
  - Editable project names and project delete protection.

- **⚡ View 2: By Priority**:
  - Unified flat global list of all tasks across all projects, sorted from highest priority (top) to lowest.
  - Collapsible Pending, Snoozed, and Completed segments.
  - Clear color-coded project pills for each task.
  - Drag and drop tasks across the entire list to swap priorities globally.

- **🔄 Dual Persistence & Live Sync**:
  - Automatically loads and saves to `data.json` when running the web server (`npm run serve`), keeping the browser UI in perfect live synchronization with changes made by your AI agent.
  - Automatically falls back to browser `localStorage` when opened as a standalone offline `file://`.
  - Export and Import JSON data anytime.

---

## 🚀 How to Run

### Start MCP Server directly:
```bash
npm start
# or
node server.js
```

### Start Web UI with live `data.json` synchronization:
```bash
npm run serve
```
Then visit [http://localhost:3333](http://localhost:3333) in your browser.

### Run Tests:
```bash
npm test
```

### GitHub Pages
The published copy lives at **https://dyor.github.io/tiny-projects/** (GitHub Pages,
served from `main`). Note that when opened without the local server, data is kept in
`localStorage`, which is scoped to the origin: what you add on the Pages URL is not
visible to a local copy, and vice versa.
