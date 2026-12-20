const fs = require('fs');
const path = require('path');

const DEFAULT_DATA_PATH = process.env.TINY_PROJECTS_DATA_PATH || path.join(__dirname, 'data.json');

const DEFAULT_DATA = {
  projects: [
    { id: 'proj_1', name: 'Product Launch', color: '#6366f1', rank: 100 },
    { id: 'proj_2', name: 'Personal Website', color: '#ec4899', rank: 90 },
    { id: 'proj_3', name: 'House Remodel', color: '#10b981', rank: 80 }
  ],
  tasks: [
    { id: 'task_1', projectId: 'proj_1', title: 'Prepare beta onboarding email sequence', completed: false, snoozedUntil: null, completedAt: null, rank: 50 },
    { id: 'task_2', projectId: 'proj_2', title: 'Design mobile responsive hero section', completed: false, snoozedUntil: null, completedAt: null, rank: 40 },
    { id: 'task_3', projectId: 'proj_1', title: 'Finalize pricing tiers & Stripe checkout', completed: false, snoozedUntil: null, completedAt: null, rank: 30 },
    { id: 'task_4', projectId: 'proj_3', title: 'Review contractor estimates for kitchen', completed: false, snoozedUntil: null, completedAt: null, rank: 20 },
    { id: 'task_5', projectId: 'proj_2', title: 'Publish case study to portfolio', completed: true, snoozedUntil: null, completedAt: Date.now() - 3600000, rank: 10 }
  ]
};

const COLOR_PALETTE = [
  '#6366f1', '#ec4899', '#10b981', '#f59e0b',
  '#3b82f6', '#8b5cf6', '#06b6d4', '#f43f5e'
];

class TinyProjectsStore {
  constructor(filePath = DEFAULT_DATA_PATH) {
    this.filePath = filePath;
    this._ensureFile();
  }

  _ensureFile() {
    try {
      if (!fs.existsSync(this.filePath)) {
        const dir = path.dirname(this.filePath);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(this.filePath, JSON.stringify(DEFAULT_DATA, null, 2), 'utf8');
      }
    } catch (err) {
      console.error(`[TinyProjectsStore] Error ensuring file ${this.filePath}:`, err);
    }
  }

  load() {
    this._ensureFile();
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const data = JSON.parse(raw);
      if (!Array.isArray(data.projects)) data.projects = [];
      if (!Array.isArray(data.tasks)) data.tasks = [];

      // Check auto unsnooze
      let changed = false;
      const now = Date.now();
      data.tasks.forEach(t => {
        if (!t.completed && t.snoozedUntil && Number(t.snoozedUntil) <= now) {
          t.snoozedUntil = null;
          changed = true;
        }
      });

      if (changed) {
        this.save(data);
      }

      return data;
    } catch (err) {
      console.error(`[TinyProjectsStore] Error loading data from ${this.filePath}:`, err);
      return JSON.parse(JSON.stringify(DEFAULT_DATA));
    }
  }

  save(data) {
    try {
      fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), 'utf8');
    } catch (err) {
      console.error(`[TinyProjectsStore] Error saving data to ${this.filePath}:`, err);
      throw err;
    }
  }

  getTaskStatus(task) {
    if (task.completed) return 'completed';
    if (task.snoozedUntil && Number(task.snoozedUntil) > Date.now()) return 'snoozed';
    return 'pending';
  }

  // --- Projects ---

  getProjects() {
    const data = this.load();
    return [...data.projects].sort((a, b) => (b.rank || 0) - (a.rank || 0));
  }

  findProject(query) {
    if (!query) return null;
    const clean = String(query).trim().toLowerCase();
    const projects = this.getProjects();

    // Exact ID
    const byId = projects.find(p => p.id === query || p.id.toLowerCase() === clean);
    if (byId) return byId;

    // Exact Name
    const byExactName = projects.find(p => p.name.toLowerCase() === clean);
    if (byExactName) return byExactName;

    // Substring Name
    const bySubName = projects.find(p => p.name.toLowerCase().includes(clean));
    if (bySubName) return bySubName;

    return null;
  }

  createProject(name, color = null) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Project name cannot be empty');

    const data = this.load();
    const minRank = data.projects.length === 0
      ? 100
      : Math.min(...data.projects.map(p => (typeof p.rank === 'number' ? p.rank : 100))) - 10;

    const chosenColor = color || COLOR_PALETTE[data.projects.length % COLOR_PALETTE.length];

    const newProj = {
      id: 'proj_' + Date.now(),
      name: cleanName,
      color: chosenColor,
      rank: minRank
    };

    data.projects.push(newProj);
    this.save(data);
    return newProj;
  }

  updateProject(query, updates = {}) {
    const data = this.load();
    const projIndex = data.projects.findIndex(p => {
      if (p.id === query) return true;
      const clean = String(query).trim().toLowerCase();
      return p.id.toLowerCase() === clean || p.name.toLowerCase() === clean;
    });

    if (projIndex === -1) {
      throw new Error(`Project not found matching "${query}"`);
    }

    const proj = data.projects[projIndex];
    if (updates.name && String(updates.name).trim()) {
      proj.name = String(updates.name).trim();
    }
    if (updates.color) {
      proj.color = updates.color;
    }
    if (typeof updates.rank === 'number') {
      proj.rank = updates.rank;
    }

    this.save(data);
    return proj;
  }

  deleteProject(query, deleteTasks = true) {
    const proj = this.findProject(query);
    if (!proj) throw new Error(`Project not found matching "${query}"`);

    const data = this.load();
    data.projects = data.projects.filter(p => p.id !== proj.id);

    let deletedTasksCount = 0;
    if (deleteTasks) {
      const initialCount = data.tasks.length;
      data.tasks = data.tasks.filter(t => t.projectId !== proj.id);
      deletedTasksCount = initialCount - data.tasks.length;
    }

    this.save(data);
    return { project: proj, deletedTasksCount };
  }

  // --- Tasks ---

  getTasks(filter = {}) {
    const data = this.load();
    let tasks = data.tasks;

    if (filter.project) {
      const proj = this.findProject(filter.project);
      if (proj) {
        tasks = tasks.filter(t => t.projectId === proj.id);
      } else {
        // match by projectId directly
        tasks = tasks.filter(t => t.projectId === filter.project);
      }
    }

    if (filter.search) {
      const q = String(filter.search).toLowerCase();
      tasks = tasks.filter(t => t.title.toLowerCase().includes(q));
    }

    if (filter.status && filter.status !== 'all') {
      tasks = tasks.filter(t => this.getTaskStatus(t) === filter.status);
    }

    // Sort: Pending by rank desc, Snoozed by snoozedUntil asc, Completed by completedAt desc
    tasks.sort((a, b) => {
      const statusA = this.getTaskStatus(a);
      const statusB = this.getTaskStatus(b);

      if (statusA === 'pending' && statusB === 'pending') {
        return (b.rank || 0) - (a.rank || 0);
      }
      if (statusA === 'snoozed' && statusB === 'snoozed') {
        return (a.snoozedUntil || 0) - (b.snoozedUntil || 0);
      }
      if (statusA === 'completed' && statusB === 'completed') {
        return (b.completedAt || 0) - (a.completedAt || 0);
      }
      const order = { pending: 0, snoozed: 1, completed: 2 };
      return order[statusA] - order[statusB];
    });

    if (filter.limit && filter.limit > 0) {
      tasks = tasks.slice(0, filter.limit);
    }

    return tasks.map(t => {
      const proj = data.projects.find(p => p.id === t.projectId);
      return {
        ...t,
        status: this.getTaskStatus(t),
        projectName: proj ? proj.name : 'Unknown Project',
        projectColor: proj ? proj.color : '#6366f1'
      };
    });
  }

  getNextTask(projectQuery = null) {
    const filter = { status: 'pending' };
    if (projectQuery) filter.project = projectQuery;
    const tasks = this.getTasks(filter);
    return tasks.length > 0 ? tasks[0] : null;
  }

  findTask(query) {
    if (!query) return null;
    const clean = String(query).trim().toLowerCase();
    const data = this.load();

    // 1. Exact task ID match
    const byId = data.tasks.find(t => t.id === query || t.id.toLowerCase() === clean);
    if (byId) return this._decorateTask(byId, data);

    // 2. Exact title match (case insensitive)
    const byExactTitle = data.tasks.find(t => t.title.toLowerCase() === clean);
    if (byExactTitle) return this._decorateTask(byExactTitle, data);

    // 3. Substring match
    const bySubstring = data.tasks.find(t => t.title.toLowerCase().includes(clean));
    if (bySubstring) return this._decorateTask(bySubstring, data);

    // 4. Word-level token match
    const queryTokens = clean.split(/\s+/).filter(Boolean);
    if (queryTokens.length > 0) {
      const scored = data.tasks.map(t => {
        const titleLower = t.title.toLowerCase();
        let matches = 0;
        for (const token of queryTokens) {
          if (titleLower.includes(token)) matches++;
        }
        return { task: t, score: matches / queryTokens.length };
      }).filter(x => x.score >= 0.5);

      if (scored.length > 0) {
        scored.sort((a, b) => b.score - a.score);
        return this._decorateTask(scored[0].task, data);
      }
    }

    return null;
  }

  _decorateTask(task, data = null) {
    if (!task) return null;
    const d = data || this.load();
    const proj = d.projects.find(p => p.id === task.projectId);
    return {
      ...task,
      status: this.getTaskStatus(task),
      projectName: proj ? proj.name : 'Unknown Project',
      projectColor: proj ? proj.color : '#6366f1'
    };
  }

  addTask({ title, project, priority = 'bottom' }) {
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) throw new Error('Task title cannot be empty');

    const data = this.load();

    // Resolve or create project
    let targetProject = null;
    if (project) {
      targetProject = this.findProject(project);
      if (!targetProject) {
        // Auto-create project if name provided
        targetProject = this.createProject(project);
        const refreshed = this.load();
        data.projects = refreshed.projects;
      }
    } else {
      if (data.projects.length === 0) {
        targetProject = this.createProject('General');
        const refreshed = this.load();
        data.projects = refreshed.projects;
      } else {
        // Sort projects by rank to pick the highest rank project as default
        const sorted = [...data.projects].sort((a, b) => (b.rank || 0) - (a.rank || 0));
        targetProject = sorted[0];
      }
    }

    // Determine rank
    let rank = 100;
    if (data.tasks.length > 0) {
      const ranks = data.tasks.map(t => (typeof t.rank === 'number' ? t.rank : 100));
      if (priority === 'top') {
        rank = Math.max(...ranks) + 10;
      } else {
        rank = Math.min(...ranks) - 10;
      }
    }

    const newTask = {
      id: 'task_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      projectId: targetProject.id,
      title: cleanTitle,
      completed: false,
      completedAt: null,
      snoozedUntil: null,
      rank: rank
    };

    data.tasks.push(newTask);
    this.save(data);
    return this._decorateTask(newTask, data);
  }

  completeTask(query) {
    const task = this.findTask(query);
    if (!task) throw new Error(`Task not found matching "${query}"`);

    const data = this.load();
    const target = data.tasks.find(t => t.id === task.id);
    if (!target) throw new Error(`Task with id ${task.id} not found`);

    target.completed = true;
    target.completedAt = Date.now();
    target.snoozedUntil = null;

    this.save(data);
    return this._decorateTask(target, data);
  }

  uncompleteTask(query) {
    const task = this.findTask(query);
    if (!task) throw new Error(`Task not found matching "${query}"`);

    const data = this.load();
    const target = data.tasks.find(t => t.id === task.id);
    if (!target) throw new Error(`Task with id ${task.id} not found`);

    target.completed = false;
    target.completedAt = null;

    this.save(data);
    return this._decorateTask(target, data);
  }

  snoozeTask(query, durationOrDate) {
    const task = this.findTask(query);
    if (!task) throw new Error(`Task not found matching "${query}"`);

    let untilTime;
    const dur = String(durationOrDate).trim().toLowerCase();

    if (dur === '1day' || dur === '1 day' || dur === 'tomorrow' || dur === '1d') {
      untilTime = Date.now() + 24 * 60 * 60 * 1000;
    } else if (dur === '2days' || dur === '2 days' || dur === '2d') {
      untilTime = Date.now() + 2 * 24 * 60 * 60 * 1000;
    } else if (dur === '1week' || dur === '1 week' || dur === '1w' || dur === '7days') {
      untilTime = Date.now() + 7 * 24 * 60 * 60 * 1000;
    } else {
      // Try parsing date string like '2026-08-28' or ISO format
      const parsed = new Date(dur.includes('T') ? dur : dur + 'T23:59:59');
      if (!isNaN(parsed.getTime())) {
        untilTime = parsed.getTime();
      } else {
        throw new Error(`Invalid snooze duration or date: "${durationOrDate}". Use '1day', '2days', '1week', or 'YYYY-MM-DD'.`);
      }
    }

    const data = this.load();
    const target = data.tasks.find(t => t.id === task.id);
    if (!target) throw new Error(`Task with id ${task.id} not found`);

    target.snoozedUntil = untilTime;
    target.completed = false;
    target.completedAt = null;

    this.save(data);
    return this._decorateTask(target, data);
  }

  unsnoozeTask(query) {
    const task = this.findTask(query);
    if (!task) throw new Error(`Task not found matching "${query}"`);

    const data = this.load();
    const target = data.tasks.find(t => t.id === task.id);
    if (!target) throw new Error(`Task with id ${task.id} not found`);

    target.snoozedUntil = null;

    this.save(data);
    return this._decorateTask(target, data);
  }

  updateTask(query, updates = {}) {
    const task = this.findTask(query);
    if (!task) throw new Error(`Task not found matching "${query}"`);

    const data = this.load();
    const target = data.tasks.find(t => t.id === task.id);
    if (!target) throw new Error(`Task with id ${task.id} not found`);

    if (updates.title && String(updates.title).trim()) {
      target.title = String(updates.title).trim();
    }
    if (updates.project) {
      const proj = this.findProject(updates.project);
      if (proj) {
        target.projectId = proj.id;
      }
    }
    if (typeof updates.rank === 'number') {
      target.rank = updates.rank;
    }

    this.save(data);
    return this._decorateTask(target, data);
  }

  deleteTask(query) {
    const task = this.findTask(query);
    if (!task) throw new Error(`Task not found matching "${query}"`);

    const data = this.load();
    data.tasks = data.tasks.filter(t => t.id !== task.id);

    this.save(data);
    return task;
  }

  setTaskPriority(query, { position, swapWithQuery } = {}) {
    const task = this.findTask(query);
    if (!task) throw new Error(`Task not found matching "${query}"`);

    const data = this.load();
    const target = data.tasks.find(t => t.id === task.id);
    if (!target) throw new Error(`Task with id ${task.id} not found`);

    const ranks = data.tasks.map(t => (typeof t.rank === 'number' ? t.rank : 100));

    if (position === 'top') {
      target.rank = Math.max(...ranks) + 10;
    } else if (position === 'bottom') {
      target.rank = Math.min(...ranks) - 10;
    } else if (position === 'swap' && swapWithQuery) {
      const other = this.findTask(swapWithQuery);
      if (!other) throw new Error(`Task to swap with not found: "${swapWithQuery}"`);
      const otherTarget = data.tasks.find(t => t.id === other.id);
      if (otherTarget) {
        const temp = target.rank;
        target.rank = otherTarget.rank;
        otherTarget.rank = temp;
      }
    }

    this.save(data);
    return this._decorateTask(target, data);
  }

  getSummary() {
    const data = this.load();
    const projects = this.getProjects();
    const tasks = data.tasks;

    const pending = tasks.filter(t => this.getTaskStatus(t) === 'pending');
    const snoozed = tasks.filter(t => this.getTaskStatus(t) === 'snoozed');
    const completed = tasks.filter(t => this.getTaskStatus(t) === 'completed');

    const nextTask = this.getNextTask();

    const projectBreakdown = projects.map(p => {
      const pTasks = tasks.filter(t => t.projectId === p.id);
      const pPending = pTasks.filter(t => this.getTaskStatus(t) === 'pending')
        .sort((a, b) => (b.rank || 0) - (a.rank || 0));
      return {
        id: p.id,
        name: p.name,
        color: p.color,
        pendingCount: pPending.length,
        snoozedCount: pTasks.filter(t => this.getTaskStatus(t) === 'snoozed').length,
        completedCount: pTasks.filter(t => this.getTaskStatus(t) === 'completed').length,
        topTask: pPending.length > 0 ? pPending[0].title : null
      };
    });

    return {
      totalProjects: projects.length,
      totalTasks: tasks.length,
      pendingCount: pending.length,
      snoozedCount: snoozed.length,
      completedCount: completed.length,
      nextTask: nextTask ? {
        id: nextTask.id,
        title: nextTask.title,
        projectName: nextTask.projectName,
        rank: nextTask.rank
      } : null,
      projects: projectBreakdown
    };
  }
}

module.exports = {
  TinyProjectsStore,
  DEFAULT_DATA,
  DEFAULT_DATA_PATH
};
