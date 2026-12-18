// db.js — SQLite layer for Freelance OS
const Database = require("better-sqlite3");
const path = require("path");

const DB_PATH = process.env.DB_PATH || path.join(__dirname, "freelance-os.db");
const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  email       TEXT NOT NULL UNIQUE,
  password    TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS clients (
  id       TEXT NOT NULL,
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  company  TEXT DEFAULT '',
  email    TEXT DEFAULT '',
  phone    TEXT DEFAULT '',
  status   TEXT DEFAULT 'active',
  notes    TEXT DEFAULT '',
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS projects (
  id        TEXT NOT NULL,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  client_id TEXT,
  value     REAL DEFAULT 0,
  stage     TEXT DEFAULT 'lead',
  deadline  TEXT,
  notes     TEXT DEFAULT '',
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS invoices (
  id        TEXT NOT NULL,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  number    TEXT NOT NULL,
  client_id TEXT,
  descr     TEXT DEFAULT '',
  subtotal  REAL DEFAULT 0,
  gst       REAL DEFAULT 0,
  status    TEXT DEFAULT 'draft',
  due       TEXT,
  paid_on   TEXT,
  created   TEXT,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS expenses (
  id       TEXT NOT NULL,
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount   REAL NOT NULL,
  date     TEXT,
  cat      TEXT DEFAULT 'Other',
  note     TEXT DEFAULT '',
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS tasks (
  id       TEXT NOT NULL,
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text     TEXT NOT NULL,
  proj_id  TEXT,
  done     INTEGER DEFAULT 0,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS events (
  id        TEXT NOT NULL,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title     TEXT NOT NULL,
  date      TEXT NOT NULL,
  time      TEXT,
  type      TEXT DEFAULT 'meeting',
  client_id TEXT,
  note      TEXT DEFAULT '',
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS settings (
  user_id  INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  json     TEXT NOT NULL DEFAULT '{}',
  inv_seq  INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_clients_user  ON clients(user_id);
CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);
CREATE INDEX IF NOT EXISTS idx_invoices_user ON invoices(user_id);
CREATE INDEX IF NOT EXISTS idx_expenses_user ON expenses(user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_user    ON tasks(user_id);
CREATE INDEX IF NOT EXISTS idx_events_user   ON events(user_id);
`);

/* ---------- users ---------- */
const stmts = {
  createUser: db.prepare("INSERT INTO users (email, password) VALUES (?, ?)"),
  userByEmail: db.prepare("SELECT * FROM users WHERE email = ?"),
  userById: db.prepare("SELECT id, email, created_at FROM users WHERE id = ?"),
  initSettings: db.prepare("INSERT OR IGNORE INTO settings (user_id, json, inv_seq) VALUES (?, '{}', 1)"),

  /* clients */
  listClients: db.prepare("SELECT * FROM clients WHERE user_id = ?"),
  upsertClient: db.prepare(`INSERT INTO clients (id, user_id, name, company, email, phone, status, notes)
    VALUES (@id, @user_id, @name, @company, @email, @phone, @status, @notes)
    ON CONFLICT(user_id, id) DO UPDATE SET name=@name, company=@company, email=@email, phone=@phone, status=@status, notes=@notes`),
  deleteClient: db.prepare("DELETE FROM clients WHERE user_id = ? AND id = ?"),
  clearClients: db.prepare("DELETE FROM clients WHERE user_id = ?"),

  /* projects */
  listProjects: db.prepare("SELECT * FROM projects WHERE user_id = ?"),
  upsertProject: db.prepare(`INSERT INTO projects (id, user_id, name, client_id, value, stage, deadline, notes)
    VALUES (@id, @user_id, @name, @client_id, @value, @stage, @deadline, @notes)
    ON CONFLICT(user_id, id) DO UPDATE SET name=@name, client_id=@client_id, value=@value, stage=@stage, deadline=@deadline, notes=@notes`),
  deleteProject: db.prepare("DELETE FROM projects WHERE user_id = ? AND id = ?"),
  clearProjects: db.prepare("DELETE FROM projects WHERE user_id = ?"),

  /* invoices */
  listInvoices: db.prepare("SELECT * FROM invoices WHERE user_id = ?"),
  upsertInvoice: db.prepare(`INSERT INTO invoices (id, user_id, number, client_id, descr, subtotal, gst, status, due, paid_on, created)
    VALUES (@id, @user_id, @number, @client_id, @descr, @subtotal, @gst, @status, @due, @paid_on, @created)
    ON CONFLICT(user_id, id) DO UPDATE SET number=@number, client_id=@client_id, descr=@descr, subtotal=@subtotal, gst=@gst, status=@status, due=@due, paid_on=@paid_on, created=@created`),
  deleteInvoice: db.prepare("DELETE FROM invoices WHERE user_id = ? AND id = ?"),
  clearInvoices: db.prepare("DELETE FROM invoices WHERE user_id = ?"),

  /* expenses */
  listExpenses: db.prepare("SELECT * FROM expenses WHERE user_id = ?"),
  upsertExpense: db.prepare(`INSERT INTO expenses (id, user_id, amount, date, cat, note)
    VALUES (@id, @user_id, @amount, @date, @cat, @note)
    ON CONFLICT(user_id, id) DO UPDATE SET amount=@amount, date=@date, cat=@cat, note=@note`),
  deleteExpense: db.prepare("DELETE FROM expenses WHERE user_id = ? AND id = ?"),
  clearExpenses: db.prepare("DELETE FROM expenses WHERE user_id = ?"),

  /* tasks */
  listTasks: db.prepare("SELECT * FROM tasks WHERE user_id = ?"),
  upsertTask: db.prepare(`INSERT INTO tasks (id, user_id, text, proj_id, done)
    VALUES (@id, @user_id, @text, @proj_id, @done)
    ON CONFLICT(user_id, id) DO UPDATE SET text=@text, proj_id=@proj_id, done=@done`),
  deleteTask: db.prepare("DELETE FROM tasks WHERE user_id = ? AND id = ?"),
  clearTasks: db.prepare("DELETE FROM tasks WHERE user_id = ?"),

  /* events */
  listEvents: db.prepare("SELECT * FROM events WHERE user_id = ?"),
  upsertEvent: db.prepare(`INSERT INTO events (id, user_id, title, date, time, type, client_id, note)
    VALUES (@id, @user_id, @title, @date, @time, @type, @client_id, @note)
    ON CONFLICT(user_id, id) DO UPDATE SET title=@title, date=@date, time=@time, type=@type, client_id=@client_id, note=@note`),
  deleteEvent: db.prepare("DELETE FROM events WHERE user_id = ? AND id = ?"),
  clearEvents: db.prepare("DELETE FROM events WHERE user_id = ?"),

  /* settings */
  getSettings: db.prepare("SELECT json, inv_seq FROM settings WHERE user_id = ?"),
  putSettings: db.prepare(`INSERT INTO settings (user_id, json, inv_seq) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET json = excluded.json, inv_seq = excluded.inv_seq`)
};

/* ---------- full-state sync (what the bundled frontend uses) ---------- */
function getFullState(userId) {
  const settingsRow = stmts.getSettings.get(userId) || { json: "{}", inv_seq: 1 };
  return {
    clients: stmts.listClients.all(userId).map(r => ({
      id: r.id, name: r.name, company: r.company, email: r.email,
      phone: r.phone, status: r.status, notes: r.notes
    })),
    projects: stmts.listProjects.all(userId).map(r => ({
      id: r.id, name: r.name, clientId: r.client_id, value: r.value,
      stage: r.stage, deadline: r.deadline, notes: r.notes
    })),
    invoices: stmts.listInvoices.all(userId).map(r => ({
      id: r.id, number: r.number, clientId: r.client_id, desc: r.descr,
      subtotal: r.subtotal, gst: r.gst, status: r.status,
      due: r.due, paidOn: r.paid_on, created: r.created
    })),
    expenses: stmts.listExpenses.all(userId).map(r => ({
      id: r.id, amount: r.amount, date: r.date, cat: r.cat, note: r.note
    })),
    tasks: stmts.listTasks.all(userId).map(r => ({
      id: r.id, text: r.text, projId: r.proj_id, done: !!r.done
    })),
    events: stmts.listEvents.all(userId).map(r => ({
      id: r.id, title: r.title, date: r.date, time: r.time,
      type: r.type, clientId: r.client_id, note: r.note
    })),
    settings: JSON.parse(settingsRow.json || "{}"),
    invSeq: settingsRow.inv_seq
  };
}

const putFullState = db.transaction((userId, S) => {
  stmts.clearClients.run(userId);
  stmts.clearProjects.run(userId);
  stmts.clearInvoices.run(userId);
  stmts.clearExpenses.run(userId);
  stmts.clearTasks.run(userId);
  stmts.clearEvents.run(userId);
  for (const c of S.clients || []) stmts.upsertClient.run({
    id: String(c.id), user_id: userId, name: String(c.name || ""), company: String(c.company || ""),
    email: String(c.email || ""), phone: String(c.phone || ""), status: String(c.status || "active"),
    notes: String(c.notes || "")
  });
  for (const p of S.projects || []) stmts.upsertProject.run({
    id: String(p.id), user_id: userId, name: String(p.name || ""), client_id: p.clientId || null,
    value: Number(p.value) || 0, stage: String(p.stage || "lead"), deadline: p.deadline || null,
    notes: String(p.notes || "")
  });
  for (const i of S.invoices || []) stmts.upsertInvoice.run({
    id: String(i.id), user_id: userId, number: String(i.number || ""), client_id: i.clientId || null,
    descr: String(i.desc || ""), subtotal: Number(i.subtotal) || 0, gst: Number(i.gst) || 0,
    status: String(i.status || "draft"), due: i.due || null, paid_on: i.paidOn || null,
    created: i.created || null
  });
  for (const e of S.expenses || []) stmts.upsertExpense.run({
    id: String(e.id), user_id: userId, amount: Number(e.amount) || 0, date: e.date || null,
    cat: String(e.cat || "Other"), note: String(e.note || "")
  });
  for (const t of S.tasks || []) stmts.upsertTask.run({
    id: String(t.id), user_id: userId, text: String(t.text || ""), proj_id: t.projId || null,
    done: t.done ? 1 : 0
  });
  for (const ev of S.events || []) stmts.upsertEvent.run({
    id: String(ev.id), user_id: userId, title: String(ev.title || ""), date: String(ev.date || ""),
    time: ev.time || null, type: String(ev.type || "meeting"), client_id: ev.clientId || null,
    note: String(ev.note || "")
  });
  stmts.putSettings.run(userId, JSON.stringify(S.settings || {}), Number(S.invSeq) || 1);
});

module.exports = { db, stmts, getFullState, putFullState };
