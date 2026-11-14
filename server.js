// ---------------------------------------------------------------
// "Ready? Set, Friend!" demo server
//
// No database and no packages to install: everything lives in memory
// (like Kahoot, it's all discarded when the server stops or a person leaves).
// The phones ask the server "what's my state?" about once a second.
//
// Run:   node server.js
// Admin: http://localhost:3000/admin   (PIN: friend, or set ADMIN_PIN)
// ---------------------------------------------------------------
const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const INTERESTS = require("./interests");
const { matchPool } = require("./matching");

const PORT = process.env.PORT || 3000;
const ADMIN_PIN = process.env.ADMIN_PIN || "friend";
const PUBLIC_DIR = path.join(__dirname, "public");
const STALE_MS = 2 * 60 * 1000; // forget people who stopped checking in for 2 min
const MIN_INTERESTS = 3;
const MAX_INTERESTS = 8;
const INTEREST_IDS = new Set(INTERESTS.map((i) => i.id));
const labelOf = (id) => (INTERESTS.find((i) => i.id === id) || { label: id }).label;

// ---------- in-memory "database" ----------
const state = {
  poolOpen: false, // admin switch: can people press the button / go back to it?
  users: new Map(), // id -> user
  pairs: new Map(), // id -> pair
  nextUser: 1,
  nextPair: 1,
  nextMsg: 1,
};
// user = { id, name, major, interests[], status, pairId, bot, lastSeen, history:Set }
// status: "interests" -> "button" -> "waiting" -> "matched"

const rid = () => Math.random().toString(36).slice(2, 10);
const clean = (s, max) => String(s || "").replace(/\s+/g, " ").trim().slice(0, max);

function addMessage(pair, from, text) {
  pair.messages.push({ id: state.nextMsg++, from, text, t: Date.now() });
}

// ---------- demo helpers: fake people ----------
const BOT_NAMES = ["Maya", "Jordan", "Priya", "Eli", "Sofia", "Marcus", "Aiko", "Dev", "Chloe", "Omar", "Lena", "Theo", "Zara", "Noah", "Ines", "Kai"];
const BOT_MAJORS = ["Computer Science", "Biology", "Psychology", "Economics", "English", "Art History", "Nursing", "Physics", "Journalism", "Sociology", "Engineering", "Linguistics"];
const BOT_LINES = [
  "haha yes! so glad we got matched 😄",
  "wait that's so cool, tell me more",
  "ok we should totally hang out at the Prince House or the Roost sometime",
  "same!! what year are you?",
  "i've been wanting to find someone to do that with",
  "lol okay you're officially my first friend on here",
];

function pick(arr, n) {
  const copy = [...arr];
  const out = [];
  while (out.length < n && copy.length) out.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
  return out;
}

function seedBots(n) {
  const used = new Set([...state.users.values()].filter((u) => u.bot).map((u) => u.name));
  let made = 0;
  for (let i = 0; i < n; i++) {
    const free = BOT_NAMES.filter((x) => !used.has(x));
    const name = free.length ? free[Math.floor(Math.random() * free.length)] : "Friend" + state.nextUser;
    used.add(name);
    const u = {
      id: "u" + state.nextUser++ + rid(),
      name,
      major: pick(BOT_MAJORS, 1)[0],
      interests: pick([...INTEREST_IDS], 3 + Math.floor(Math.random() * 4)),
      status: "waiting",
      pairId: null,
      bot: true,
      lastSeen: Date.now(),
      history: new Set(),
    };
    state.users.set(u.id, u);
    made++;
  }
  return made;
}

function botReply(pair, bot) {
  const partnerId = pair.a === bot.id ? pair.b : pair.a;
  const human = state.users.get(partnerId);
  setTimeout(() => {
    if (!state.pairs.has(pair.id) || pair.closed) return;
    // decide what to say at the moment we say it (so a bot never greets twice)
    const first = pair.messages.filter((m) => m.from === bot.id).length === 0;
    const text =
      first && pair.shared.length
        ? `hey ${human ? human.name : ""}! you're into ${labelOf(pair.shared[0]).toLowerCase()} too?? 🎉`
        : first
        ? `hey ${human ? human.name : ""}! so we have nothing in common — this will be fun 😄`
        : BOT_LINES[Math.floor(Math.random() * BOT_LINES.length)];
    addMessage(pair, bot.id, text);
  }, 1200 + Math.random() * 1500);
}

// ---------- matching ----------
function runMatching() {
  const waiting = [...state.users.values()].filter((u) => u.status === "waiting");
  const { matches, leftover } = matchPool(waiting);
  for (const m of matches) {
    const pair = {
      id: "p" + state.nextPair++,
      a: m.a.id,
      b: m.b.id,
      score: m.score,
      shared: m.shared,
      messages: [],
      closed: false,
    };
    const sharedText = m.shared.length ? `You both like: ${m.shared.map(labelOf).join(", ")}.` : "No shared interests this time — a great chance to learn something new!";
    addMessage(pair, "system", `You're matched! ${sharedText} Say hi 👋`);
    state.pairs.set(pair.id, pair);
    for (const u of [m.a, m.b]) {
      u.status = "matched";
      u.pairId = pair.id;
    }
    // bots greet first so the demo chat never feels dead
    for (const u of [m.a, m.b]) if (u.bot && !(u === m.a ? m.b : m.a).bot) botReply(pair, u);
  }
  return { matched: matches.length, leftover: leftover.length };
}

// ---------- leaving ----------
function leavePair(u, reason) {
  const pair = state.pairs.get(u.pairId);
  u.pairId = null;
  if (!pair) return;
  const partner = state.users.get(pair.a === u.id ? pair.b : pair.a);
  u.history.add(partner ? partner.id : "");
  if (partner) partner.history.add(u.id);
  if (!partner || partner.bot || partner.pairId !== pair.id) {
    state.pairs.delete(pair.id);
    // a demo player whose human left goes back to waiting so it can be matched again
    if (partner && partner.bot) {
      partner.pairId = null;
      partner.status = "waiting";
    }
    return;
  }
  pair.closed = true;
  addMessage(pair, "system", `${u.name} ${reason}. You can find someone new when the button is available again.`);
}

function removeUser(u) {
  if (u.pairId) leavePair(u, "left the site");
  state.users.delete(u.id);
}

setInterval(() => {
  const now = Date.now();
  for (const u of [...state.users.values()]) if (!u.bot && now - u.lastSeen > STALE_MS) removeUser(u);
}, 30 * 1000);

// ---------- API ----------
function publicState(u) {
  const pair = u.pairId ? state.pairs.get(u.pairId) : null;
  let partner = null;
  if (pair) {
    const p = state.users.get(pair.a === u.id ? pair.b : pair.a);
    partner = p ? { name: p.name, major: p.major, interests: p.interests } : { name: "Your match", major: "", interests: [] };
  }
  return {
    poolOpen: state.poolOpen,
    me: { id: u.id, name: u.name, major: u.major, interests: u.interests, status: u.status },
    partner,
    shared: pair ? pair.shared : [],
    closed: pair ? pair.closed : false,
    messages: pair ? pair.messages : [],
    waiting: [...state.users.values()].filter((x) => x.status === "waiting").length,
  };
}

const routes = {
  "POST /api/join": (body) => {
    const name = clean(body.name, 20);
    if (!name) return [400, { error: "Please enter a name." }];
    const u = {
      id: "u" + state.nextUser++ + rid(),
      name,
      major: clean(body.major, 40),
      interests: [],
      status: "interests",
      pairId: null,
      bot: false,
      lastSeen: Date.now(),
      history: new Set(),
    };
    state.users.set(u.id, u);
    return [200, { uid: u.id }];
  },

  "POST /api/interests": (body) => {
    const u = state.users.get(body.uid);
    if (!u) return [410, { gone: true }];
    const picks = Array.isArray(body.interests) ? [...new Set(body.interests)].filter((i) => INTEREST_IDS.has(i)) : [];
    if (picks.length < MIN_INTERESTS || picks.length > MAX_INTERESTS) return [400, { error: `Pick ${MIN_INTERESTS}–${MAX_INTERESTS} interests.` }];
    u.interests = picks;
    if (u.status === "interests") u.status = "button";
    return [200, { ok: true }];
  },

  "POST /api/enter-pool": (body) => {
    const u = state.users.get(body.uid);
    if (!u) return [410, { gone: true }];
    if (!state.poolOpen) return [409, { error: "The matching pool isn't open right now." }];
    if (u.status === "button") u.status = "waiting";
    return [200, { ok: true }];
  },

  "POST /api/back-to-button": (body) => {
    const u = state.users.get(body.uid);
    if (!u) return [410, { gone: true }];
    if (!state.poolOpen) return [409, { error: "The button isn't available yet." }];
    if (u.status === "matched") {
      leavePair(u, "left to find someone new");
      u.status = "button";
    }
    return [200, { ok: true }];
  },

  "POST /api/send": (body) => {
    const u = state.users.get(body.uid);
    if (!u) return [410, { gone: true }];
    const pair = u.pairId ? state.pairs.get(u.pairId) : null;
    if (!pair) return [409, { error: "You're not in a chat." }];
    if (pair.closed) return [409, { error: "Your partner has left this chat." }];
    const text = clean(body.text, 300);
    if (!text) return [400, { error: "Empty message." }];
    addMessage(pair, u.id, text);
    const partner = state.users.get(pair.a === u.id ? pair.b : pair.a);
    if (partner && partner.bot) botReply(pair, partner);
    return [200, { ok: true }];
  },

  // ----- admin -----
  "POST /api/admin/pool": (body) => {
    state.poolOpen = !!body.open;
    return [200, { poolOpen: state.poolOpen }];
  },
  "POST /api/admin/match": () => [200, runMatching()],
  "POST /api/admin/seed": (body) => [200, { added: seedBots(Math.max(1, Math.min(20, parseInt(body.n, 10) || 4))) }],
  "POST /api/admin/reset": () => {
    state.users.clear();
    state.pairs.clear();
    state.poolOpen = false;
    return [200, { ok: true }];
  },
};

function adminState() {
  const users = [...state.users.values()].map((u) => ({
    id: u.id,
    name: u.name,
    major: u.major,
    interests: u.interests.map(labelOf),
    status: u.status,
    bot: u.bot,
    partner: u.pairId ? (() => { const p = state.pairs.get(u.pairId); const o = p && state.users.get(p.a === u.id ? p.b : p.a); return o ? o.name : null; })() : null,
  }));
  const pairs = [...state.pairs.values()].map((p) => ({
    id: p.id,
    a: (state.users.get(p.a) || {}).name,
    b: (state.users.get(p.b) || {}).name,
    score: Math.round(p.score * 100),
    shared: p.shared.map(labelOf),
    messages: p.messages.filter((m) => m.from !== "system").length,
    closed: p.closed,
  }));
  return { poolOpen: state.poolOpen, users, pairs };
}

// ---------- HTTP plumbing ----------
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".gif": "image/gif", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".json": "application/json" };

function send(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 10000) req.destroy();
    });
    req.on("end", () => {
      try { resolve(JSON.parse(data || "{}")); } catch { resolve({}); }
    });
    req.on("error", () => resolve({}));
  });
}

function serveStatic(req, res, pathname) {
  if (pathname === "/") pathname = "/index.html";
  if (pathname === "/admin") pathname = "/admin.html";
  const file = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end("Forbidden"); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(buf);
  });
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const key = `${req.method} ${url.pathname}`;

    try {
      if (url.pathname.startsWith("/api/")) {
        if (key === "GET /api/interests") return send(res, 200, { interests: INTERESTS, min: MIN_INTERESTS, max: MAX_INTERESTS });

        if (key === "GET /api/state") {
          const u = state.users.get(url.searchParams.get("uid"));
          if (!u) return send(res, 410, { gone: true });
          u.lastSeen = Date.now();
          return send(res, 200, publicState(u));
        }

        if (url.pathname.startsWith("/api/admin/")) {
          if (req.headers["x-admin-pin"] !== ADMIN_PIN) return send(res, 401, { error: "Wrong PIN" });
          if (key === "GET /api/admin/state") return send(res, 200, adminState());
        }

        const handler = routes[key];
        if (!handler) return send(res, 404, { error: "Unknown route" });
        const [code, out] = handler(await readBody(req));
        return send(res, code, out);
      }
      serveStatic(req, res, decodeURIComponent(url.pathname));
    } catch (e) {
      console.error(e);
      send(res, 500, { error: "Server error" });
    }
  })
  .listen(PORT, "0.0.0.0", () => {
    console.log("\n  Ready? Set, Friend!  demo server running\n");
    console.log(`  Phone site : http://localhost:${PORT}`);
    console.log(`  Admin page : http://localhost:${PORT}/admin   (PIN: ${ADMIN_PIN})`);
    for (const list of Object.values(os.networkInterfaces()))
      for (const n of list || []) if (n.family === "IPv4" && !n.internal) console.log(`  On Wi-Fi   : http://${n.address}:${PORT}   <- have phones open this`);
    console.log("");
  });
