// ===============================================================
// Ready? Set, Friend!  —  the phone side of the site
//
// How it works in plain English:
//   * The server remembers everything (who's waiting, who's matched, chats).
//   * This file asks the server "what's my state?" once a second and shows
//     the right screen:   join -> interests -> button -> pool -> chat
//   * The button screen plays your art frames: count0..count9 (10 s),
//     then unlocked.png, then unlocked_open.png, then press0..press2.
// ===============================================================
(() => {
  "use strict";

  // ---------- tweak these ----------
  const COUNT_FRAME_MS = 1000; // each countdown frame (matches Button_Countdown_GIF: 10 x 1 s)
  const PRESS_FRAME_MS = 1000; // each Press.gif frame (matches the GIF: 3 x 1 s) — lower = snappier press
  const POLL_MS = 1000;        // how often phones check in with the server
  // ---------------------------------

  const COUNT_IMGS = Array.from({ length: 10 }, (_, i) => `/img/count${i}.png`);
  const PRESS_IMGS = Array.from({ length: 3 }, (_, i) => `/img/press${i}.png`);
  const UNLOCKED_IMG = "/img/unlocked.png";
  const OPEN_IMG = "/img/unlocked_open.png";
  [...COUNT_IMGS, ...PRESS_IMGS, UNLOCKED_IMG, OPEN_IMG].forEach((src) => (new Image().src = src)); // preload

  const $ = (sel) => document.querySelector(sel);
  const SCREENS = ["join", "interests", "button", "pool", "chat"];

  let uid = sessionStorage.getItem("rsf_uid"); // sessionStorage = forgotten when the tab closes (like Kahoot)
  let cfg = { interests: [], min: 3, max: 8 };
  let last = null;      // last state from the server
  let current = null;   // which screen is showing
  let viewingButton = false; // true when the button screen is open as a temporary page ON TOP of a chat
  let chatKey = 0;      // id of the first message of the current chat (changes when you get a new match)
  const KICK_MSG = "Your partner left to find someone new. Press the button to rejoin the pool!";

  // ---------- tiny helpers ----------
  function show(name) {
    if (current === name) return;
    current = name;
    SCREENS.forEach((s) => ($("#screen-" + s).hidden = s !== name));
    document.body.style.overflow = name === "chat" ? "hidden" : "";
    window.scrollTo(0, 0);
    if (name === "chat") {
      const list = $("#msgs");
      list.scrollTop = list.scrollHeight; // always land on the newest message
    }
  }

  let toastTimer;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 3000);
  }

  async function api(path, body) {
    const opts = body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {};
    const res = await fetch(path, opts);
    let data = {};
    try { data = await res.json(); } catch {}
    if (res.status === 410) {
      sessionEnded();
      throw new Error("gone");
    }
    return { ok: res.ok, data };
  }

  function sessionEnded() {
    sessionStorage.removeItem("rsf_uid");
    uid = null;
    last = null;
    clearTimeout(btn.timer);
    $("#msgs").textContent = "";
    lastMsgId = 0;
    chatKey = 0;
    viewingButton = false;
    show("join");
    toast("Your session ended — jump back in!");
  }

  const interestById = (id) => cfg.interests.find((i) => i.id === id) || { label: id, icon: "⭐" };

  function chip(text, hot) {
    const c = document.createElement("span");
    c.className = "chip" + (hot ? " hot" : "");
    c.textContent = text;
    return c;
  }

  function iconNode(icon) {
    if (icon.startsWith("/")) {
      const img = document.createElement("img");
      img.src = icon;
      img.alt = "";
      return img;
    }
    return document.createTextNode(icon);
  }

  // ---------- 1. join ----------
  $("#join-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#join-error");
    err.hidden = true;
    try {
      const r = await api("/api/join", { name: $("#name").value, major: $("#major").value });
      if (!r.ok) { err.textContent = r.data.error || "Something went wrong."; err.hidden = false; return; }
      uid = r.data.uid;
      sessionStorage.setItem("rsf_uid", uid);
      poll();
    } catch {}
  });

  // ---------- 2. interests ----------
  const selected = new Set();

  function buildTiles() {
    const wrap = $("#tiles");
    wrap.textContent = "";
    $("#int-rule").textContent = `Pick ${cfg.min}–${cfg.max}.`;
    cfg.interests.forEach((it) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tile";
      b.setAttribute("aria-pressed", "false");
      const ico = document.createElement("span");
      ico.className = "ico";
      ico.appendChild(iconNode(it.icon));
      const lab = document.createElement("span");
      lab.textContent = it.label;
      b.append(ico, lab);
      b.addEventListener("click", () => {
        if (selected.has(it.id)) selected.delete(it.id);
        else if (selected.size >= cfg.max) return toast(`That's the max — ${cfg.max} interests!`);
        else selected.add(it.id);
        b.setAttribute("aria-pressed", String(selected.has(it.id)));
        updateCounter();
      });
      wrap.appendChild(b);
    });
    updateCounter();
  }

  function updateCounter() {
    $("#int-count").textContent = `${selected.size} / ${cfg.max} picked`;
    $("#int-done").disabled = selected.size < cfg.min;
  }

  $("#int-done").addEventListener("click", async () => {
    try {
      const r = await api("/api/interests", { uid, interests: [...selected] });
      if (!r.ok) return toast(r.data.error || "Try again");
      poll();
    } catch {}
  });

  // ---------- 3. the button ----------
  // stage: closed -> counting -> unlocked -> open -> pressing -> done
  const btn = { stage: "closed", timer: null };
  const stageEl = $("#stage");
  const imgEl = $("#stage-img");
  const hitEl = $("#press-hit");

  const COPY = {
    closed:   ["LOCKED",     "🔒 The pool isn't open yet. Stay on this page — the host will open it soon!"],
    counting: ["GET READY",  "⏳ Unlocking… watch the timer!"],
    unlocked: ["UNLOCKED!",  "🔓 Tap the glass case to open it!"],
    open:     ["PRESS IT!",  "🔴 Now hit the BIG RED BUTTON!"],
    pressing: ["ENTERING…",  "✨ Pressed! Joining the pool…"],
    done:     ["IN!",        "✨ You're in!"],
  };

  function setStage(stage) {
    btn.stage = stage;
    stageEl.classList.toggle("tappable", stage === "closed" || stage === "unlocked");
    hitEl.hidden = stage !== "open";
    $("#stage-title").textContent = COPY[stage][0];
    $("#stage-msg").textContent = COPY[stage][1];
    updatePeek();
  }

  // The "Back to chat" bar only shows when the button was opened from inside a chat
  function updatePeek() {
    $("#peek-bar").hidden = !(viewingButton && btn.stage !== "pressing" && btn.stage !== "done");
  }

  function resetClosed() {
    clearTimeout(btn.timer);
    imgEl.src = COUNT_IMGS[0]; // "keep the user on the first frame"
    setStage("closed");
  }

  function startCountdown() {
    clearTimeout(btn.timer);
    setStage("counting");
    let i = 0;
    (function tick() {
      imgEl.src = COUNT_IMGS[i];
      btn.timer = setTimeout(() => {
        i++;
        if (i < COUNT_IMGS.length) return tick();
        imgEl.src = UNLOCKED_IMG; // GIF has played once -> unlock
        setStage("unlocked");
      }, COUNT_FRAME_MS);
    })();
  }

  function enterButtonScreen() {
    show("button");
    if (last && last.poolOpen) startCountdown();
    else resetClosed();
  }

  function updateButtonScreen(s) {
    if (btn.stage === "pressing" || btn.stage === "done") return;
    if (!s.poolOpen) {
      if (btn.stage !== "closed") {
        resetClosed();
        toast("The pool just closed — hang tight!");
      }
    } else if (btn.stage === "closed") {
      startCountdown();
    }
  }

  stageEl.addEventListener("click", () => {
    if (btn.stage === "closed") {
      toast("You can't open the case until the pool is open!");
      stageEl.classList.remove("nudge");
      void stageEl.offsetWidth;
      stageEl.classList.add("nudge");
    } else if (btn.stage === "unlocked") {
      imgEl.src = OPEN_IMG;
      setStage("open");
    }
  });

  hitEl.addEventListener("click", async () => {
    if (btn.stage !== "open") return;
    setStage("pressing");
    let r;
    try {
      r = await api("/api/enter-pool", { uid });
    } catch {
      if (uid) { toast("Connection hiccup — try again!"); setStage("open"); }
      return;
    }
    if (!r.ok) {
      toast(r.data.error || "Couldn't join — try again!");
      resetClosed();
      return poll();
    }
    let i = 0;
    (function tick() {
      imgEl.src = PRESS_IMGS[i];
      btn.timer = setTimeout(() => {
        i++;
        if (i < PRESS_IMGS.length) return tick();
        setStage("done");
        poll();
      }, PRESS_FRAME_MS);
    })();
  });

  // ---------- 4. pool ----------
  function renderPool(s) {
    viewingButton = false;
    $("#peek-bar").hidden = true;
    show("pool");
    $("#pool-count").textContent = s.waiting;
    $("#pool-word").textContent = s.waiting === 1 ? "player" : "players";
    const chips = $("#pool-chips");
    const key = s.me.interests.join(",");
    if (chips.dataset.key !== key) {
      chips.dataset.key = key;
      chips.textContent = "";
      s.me.interests.forEach((id) => chips.appendChild(chip(interestById(id).label)));
    }
  }

  // ---------- 5. chat ----------
  let lastMsgId = 0;
  const msgsEl = $("#msgs");

  // visible=false updates the chat quietly in the background (while the button page is open on top of it)
  function renderChat(s, visible = true) {
    const matchKey = s.messages.length ? s.messages[0].id : 0; // first message id = this particular match
    if (matchKey !== chatKey) {
      chatKey = matchKey;
      msgsEl.textContent = "";
      lastMsgId = 0;
      $("#chat-input").value = "";
    }
    if (visible) show("chat");
    $("#chat-title").textContent = ("💬 " + s.partner.name).toUpperCase();
    $("#chat-sub").textContent = s.partner.major || "Your new friend";

    const chips = $("#chat-chips");
    const key = s.shared.join(",");
    if (chips.dataset.key !== key) {
      chips.dataset.key = key;
      chips.textContent = "";
      if (s.shared.length) {
        chips.appendChild(chip("You both like:", false));
        s.shared.forEach((id) => chips.appendChild(chip(interestById(id).icon + " " + interestById(id).label, true)));
      } else {
        chips.appendChild(chip("No overlap — go find out something new!", false));
      }
    }

    const nearBottom = msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 90 || lastMsgId === 0;
    let added = false;
    s.messages.forEach((m) => {
      if (m.id <= lastMsgId) return;
      const d = document.createElement("div");
      d.className = "bubble " + (m.from === "system" ? "sys" : m.from === s.me.id ? "me" : "them");
      d.textContent = m.text;
      msgsEl.appendChild(d);
      lastMsgId = m.id;
      added = true;
    });
    if (added && nearBottom) msgsEl.scrollTop = msgsEl.scrollHeight;

    $("#chat-input").disabled = s.closed;
    $("#chat-send").disabled = s.closed;
    $("#chat-input").placeholder = s.closed ? "Your partner left the chat" : "Say something…";

    const back = $("#back-btn");
    back.disabled = !s.poolOpen;
    back.classList.toggle("ready", s.poolOpen);
    back.textContent = s.poolOpen ? "🔓 Back to the button" : "🔒 Button opens when the host says so";
  }

  $("#chat-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("#chat-input");
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    input.focus();
    try {
      const r = await api("/api/send", { uid, text });
      if (!r.ok) toast(r.data.error || "Couldn't send");
      else poll();
    } catch {}
  });

  // "Back to the button" does NOT leave the chat. It opens the button as a temporary page on top of it.
  // You only leave the chat (and your partner is sent back to the button) if you actually press the red button.
  $("#back-btn").addEventListener("click", () => {
    if (!last || !last.poolOpen) return toast("The button isn't available yet.");
    viewingButton = true;
    enterButtonScreen();
  });

  $("#back-to-chat").addEventListener("click", () => {
    viewingButton = false;
    clearTimeout(btn.timer);
    btn.stage = "closed";
    $("#peek-bar").hidden = true;
    if (last && last.me.status === "matched") renderChat(last, true);
    else poll();
  });

  // ---------- the polling loop ----------
  function applyState(s) {
    last = s;
    switch (s.me.status) {
      case "interests":
        if (current !== "interests") { selected.clear(); buildTiles(); show("interests"); }
        break;
      case "button":
        if (viewingButton) {
          // we were peeking at the button from a chat, and our partner pressed it first:
          // the chat is over, so this is now simply our button screen
          viewingButton = false;
          toast(KICK_MSG);
          updatePeek();
          updateButtonScreen(s);
        } else if (current !== "button") {
          if (current === "chat") toast(KICK_MSG); // partner pressed the button and left us
          enterButtonScreen();
        } else {
          updateButtonScreen(s);
        }
        break;
      case "waiting":
        if (btn.stage === "pressing") return; // let the press animation finish first
        renderPool(s);
        break;
      case "matched":
        renderChat(s, !viewingButton);
        if (viewingButton) updateButtonScreen(s); // keep the temporary button page in sync with the pool
        break;
    }
  }

  let polling = false;
  async function poll() {
    if (!uid || polling) return;
    polling = true;
    try {
      const r = await api("/api/state?uid=" + encodeURIComponent(uid));
      if (r.ok) applyState(r.data);
    } catch {} finally {
      polling = false;
    }
  }

  setInterval(poll, POLL_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });

  // ---------- start ----------
  (async function init() {
    try {
      cfg = await (await fetch("/api/interests")).json();
    } catch {}
    if (uid) {
      $("#screen-join").hidden = true; // avoid a flash of the join form on refresh
      poll();                          // if the server forgot us, poll() sends us back to join
    } else {
      show("join");
    }
  })();
})();
