// server.js — Freelance OS backend
// Auth (JWT) + full-state sync endpoint (used by the bundled frontend)
// + a normalized REST API for anything you build later (mobile app, automations, n8n…)

const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const path = require("path");
const { stmts, getFullState, putFullState } = require("./db");

const app = express();
const PORT = process.env.PORT || 3000;

// JWT secret: use env var in production. Falls back to a random one (sessions
// won't survive a restart without JWT_SECRET set — fine for local testing).
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString("hex");
if (!process.env.JWT_SECRET) {
  console.warn("[warn] JWT_SECRET not set — using a random secret. Set JWT_SECRET in production.");
}

app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));

// Basic security headers
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  next();
});

/* =====================  rate limit (auth endpoints)  ===================== */
const attempts = new Map(); // ip -> { count, reset }
function authLimiter(req, res, next) {
  const ip = req.ip || "unknown";
  const now = Date.now();
  let rec = attempts.get(ip);
  if (!rec || now > rec.reset) rec = { count: 0, reset: now + 15 * 60 * 1000 };
  rec.count++;
  attempts.set(ip, rec);
  if (rec.count > 30) return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
  next();
}

/* =====================  auth  ===================== */
function signToken(user) {
  return jwt.sign({ uid: user.id, email: user.email }, JWT_SECRET, { expiresIn: "30d" });
}

function requireAuth(req, res, next) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Not signed in" });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.userId = payload.uid;
    next();
  } catch {
    return res.status(401).json({ error: "Session expired — sign in again" });
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

app.post("/api/auth/register", authLimiter, async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "Enter a valid email address" });
  if (password.length < 8) return res.status(400).json({ error: "Password must be at least 8 characters" });
  if (stmts.userByEmail.get(email)) return res.status(409).json({ error: "An account with this email already exists" });
  const hash = await bcrypt.hash(password, 10);
  const info = stmts.createUser.run(email, hash);
  stmts.initSettings.run(info.lastInsertRowid);
  const user = { id: info.lastInsertRowid, email };
  res.json({ token: signToken(user), email });
});

app.post("/api/auth/login", authLimiter, async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const user = stmts.userByEmail.get(email);
  if (!user || !(await bcrypt.compare(password, user.password))) {
    return res.status(401).json({ error: "Wrong email or password" });
  }
  res.json({ token: signToken(user), email: user.email });
});

app.get("/api/auth/me", requireAuth, (req, res) => {
  const user = stmts.userById.get(req.userId);
  if (!user) return res.status(404).json({ error: "User not found" });
  res.json(user);
});

/* =====================  full-state sync (used by the app UI)  ===================== */
app.get("/api/sync", requireAuth, (req, res) => {
  res.json(getFullState(req.userId));
});

app.put("/api/sync", requireAuth, (req, res) => {
  const S = req.body;
  if (!S || typeof S !== "object" || Array.isArray(S)) {
    return res.status(400).json({ error: "Body must be the full state object" });
  }
  // sanity caps so one bad request can't bloat the DB
  for (const k of ["clients", "projects", "invoices", "expenses", "tasks", "events"]) {
    if (S[k] && (!Array.isArray(S[k]) || S[k].length > 20000)) {
      return res.status(400).json({ error: `Invalid ${k} payload` });
    }
  }
  try {
    putFullState(req.userId, S);
    res.json({ ok: true, savedAt: new Date().toISOString() });
  } catch (e) {
    console.error("sync error:", e.message);
    res.status(500).json({ error: "Could not save data" });
  }
});

/* =====================  normalized REST API  =====================
   Not used by the bundled UI (it uses /api/sync), but available for
   integrations: n8n workflows, a future mobile app, Zapier-style tools.  */

function crudRoutes(name, listStmt, upsertStmt, deleteStmt, toRow, fromRow) {
  app.get(`/api/${name}`, requireAuth, (req, res) => {
    res.json(listStmt.all(req.userId).map(fromRow));
  });
  app.put(`/api/${name}/:id`, requireAuth, (req, res) => {
    try {
      const row = toRow(req.params.id, req.userId, req.body || {});
      upsertStmt.run(row);
      res.json({ ok: true, id: req.params.id });
    } catch (e) {
      res.status(400).json({ error: "Invalid payload" });
    }
  });
  app.delete(`/api/${name}/:id`, requireAuth, (req, res) => {
    const info = deleteStmt.run(req.userId, req.params.id);
    res.json({ ok: true, deleted: info.changes });
  });
}

crudRoutes("clients", stmts.listClients, stmts.upsertClient, stmts.deleteClient,
  (id, uid, b) => ({ id, user_id: uid, name: String(b.name || ""), company: String(b.company || ""),
    email: String(b.email || ""), phone: String(b.phone || ""), status: String(b.status || "active"),
    notes: String(b.notes || "") }),
  r => ({ id: r.id, name: r.name, company: r.company, email: r.email, phone: r.phone, status: r.status, notes: r.notes }));

crudRoutes("projects", stmts.listProjects, stmts.upsertProject, stmts.deleteProject,
  (id, uid, b) => ({ id, user_id: uid, name: String(b.name || ""), client_id: b.clientId || null,
    value: Number(b.value) || 0, stage: String(b.stage || "lead"), deadline: b.deadline || null,
    notes: String(b.notes || "") }),
  r => ({ id: r.id, name: r.name, clientId: r.client_id, value: r.value, stage: r.stage, deadline: r.deadline, notes: r.notes }));

crudRoutes("invoices", stmts.listInvoices, stmts.upsertInvoice, stmts.deleteInvoice,
  (id, uid, b) => ({ id, user_id: uid, number: String(b.number || ""), client_id: b.clientId || null,
    descr: String(b.desc || ""), subtotal: Number(b.subtotal) || 0, gst: Number(b.gst) || 0,
    status: String(b.status || "draft"), due: b.due || null, paid_on: b.paidOn || null,
    created: b.created || new Date().toISOString() }),
  r => ({ id: r.id, number: r.number, clientId: r.client_id, desc: r.descr, subtotal: r.subtotal,
    gst: r.gst, status: r.status, due: r.due, paidOn: r.paid_on, created: r.created }));

crudRoutes("expenses", stmts.listExpenses, stmts.upsertExpense, stmts.deleteExpense,
  (id, uid, b) => ({ id, user_id: uid, amount: Number(b.amount) || 0, date: b.date || null,
    cat: String(b.cat || "Other"), note: String(b.note || "") }),
  r => ({ id: r.id, amount: r.amount, date: r.date, cat: r.cat, note: r.note }));

crudRoutes("tasks", stmts.listTasks, stmts.upsertTask, stmts.deleteTask,
  (id, uid, b) => ({ id, user_id: uid, text: String(b.text || ""), proj_id: b.projId || null,
    done: b.done ? 1 : 0 }),
  r => ({ id: r.id, text: r.text, projId: r.proj_id, done: !!r.done }));

crudRoutes("events", stmts.listEvents, stmts.upsertEvent, stmts.deleteEvent,
  (id, uid, b) => ({ id, user_id: uid, title: String(b.title || ""), date: String(b.date || ""),
    time: b.time || null, type: String(b.type || "meeting"), client_id: b.clientId || null,
    note: String(b.note || "") }),
  r => ({ id: r.id, title: r.title, date: r.date, time: r.time, type: r.type, clientId: r.client_id, note: r.note }));

app.get("/api/settings", requireAuth, (req, res) => {
  const row = stmts.getSettings.get(req.userId) || { json: "{}", inv_seq: 1 };
  res.json({ settings: JSON.parse(row.json), invSeq: row.inv_seq });
});
app.put("/api/settings", requireAuth, (req, res) => {
  stmts.putSettings.run(req.userId, JSON.stringify(req.body.settings || {}), Number(req.body.invSeq) || 1);
  res.json({ ok: true });
});

/* =====================  health + static frontend  ===================== */
app.get("/api/health", (req, res) => res.json({ ok: true, ts: new Date().toISOString() }));

app.use(express.static(path.join(__dirname, "public")));
app.get("*", (req, res) => {
  if (req.path.startsWith("/api/")) return res.status(404).json({ error: "Not found" });
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Freelance OS running → http://localhost:${PORT}`);
});
