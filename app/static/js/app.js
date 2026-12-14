/* Diarrhea Dash 2. Score coefficients must match app/course.py. */
(() => {
  "use strict";

  const METER_POINTS = 10;
  const TOILET_POINTS = 750;
  const MED_POINTS = 40;
  const TP_POINTS = 25;
  const HAZARD_POINTS = 30;

  const TUNING = {
    startGut: 20,
    toiletGut: 26,
    baseRate: 3.9,
    indexRate: 0.09,
    timeRate: 0.022,
    baseSpeed: 7.2,
    accel: 0.04,
    indexSpeed: 0.1,
    maxSpeed: 10.4,
    burrito: 14,
    door: 7,
    spill: 9,
    miss: 12,
    pepto: 16,
    clenchFor: 0.85,
    clenchCd: 5,
    view: 26,
    playerD: 0.9,
  };

  const THEMES = {
    apartment: { ceiling: "#2a1238", sky: "#4a2460", wall: "#6a3c86", floor: "#7a5342", floorAlt: "#5e3d30", light: "#ffd7a8", poster: "#fff6ea", glow: "255, 214, 170" },
    office: { ceiling: "#121a28", sky: "#1d2c40", wall: "#31445c", floor: "#4d5c6c", floorAlt: "#3c4a58", light: "#e7f2ff", poster: "#d7ecff", glow: "180, 220, 255" },
    foodcourt: { ceiling: "#2a1018", sky: "#5a1c32", wall: "#7a2848", floor: "#4a3028", floorAlt: "#3a241c", light: "#ffd23f", poster: "#ffe1a8", glow: "255, 120, 160" },
    airplane: { ceiling: "#d5dee8", sky: "#eef3f8", wall: "#f4f7fb", floor: "#8aa0b4", floorAlt: "#738ba0", light: "#ffffff", poster: "#d9f6ff", glow: "120, 210, 255" },
    wedding: { ceiling: "#4a2838", sky: "#f3d5df", wall: "#fff0f4", floor: "#c9a0b0", floorAlt: "#b8889c", light: "#fff4e4", poster: "#ffe4ee", glow: "255, 210, 220" },
    subway: { ceiling: "#07080d", sky: "#12151c", wall: "#232a34", floor: "#3a414a", floorAlt: "#2a3038", light: "#ffe66d", poster: "#d6ff6b", glow: "198, 249, 31" },
  };

  const ORDER = Object.keys(THEMES);
  const ATTRACT = [
    { id: "a", kind: "door", lane: 0, at_m: 10 },
    { id: "b", kind: "pepto", lane: 2, at_m: 10 },
    { id: "c", kind: "burrito", lane: 1, at_m: 20 },
    { id: "d", kind: "spill", lane: 2, at_m: 30 },
    { id: "e", kind: "tp", lane: 0, at_m: 30 },
    { id: "f", kind: "toilet", lane: 1, at_m: 42 },
  ];
  const ATTRACT_LOOP = 48;
  const SOLIDS = new Set(["door", "spill", "burrito"]);
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const canvas = document.getElementById("game");
  const ui = document.getElementById("ui");
  const ctx = canvas.getContext("2d");
  const view = { w: 1, h: 1 };
  const refs = {};

  const state = {
    screen: "boot",
    players: [],
    playerId: null,
    home: null,
    admin: null,
    toast: "",
    naming: "add",
    confirmRemove: false,
    starting: false,
    attract: 0,
    sound: true,
    runId: null,
    modeName: "free",
    chunks: [],
    meters: 0,
    gut: TUNING.startGut,
    lane: 1,
    laneVisual: 1,
    elapsed: 0,
    toilets: 0,
    meds: 0,
    tp: 0,
    hazards: 0,
    resolved: new Set(),
    clench: 0,
    clenchCd: 0,
    stumble: 0,
    shake: 0,
    hit: 0,
    step: 0,
    hop: 0,
    particles: [],
    shout: "",
    shoutT: 0,
    seenBiome: 0,
    countdown: 3,
    go: 0,
    failT: 0,
    result: null,
    finishing: false,
    chunkFlight: false,
    requested: -1,
    chunkWait: 0,
    intro: null,
    anchor: { x: 0, y: 0 },
    pointer: null,
  };

  const audio = { ctx: null, gurgle: null };

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([key, value]) => {
      if (value == null || value === false) return;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = String(value);
      else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
      else node.setAttribute(key, value === true ? "" : String(value));
    });
    (children || []).forEach((child) => {
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    });
    return node;
  }

  function storageGet(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function storageSet(key, value) {
    try { localStorage.setItem(key, value); } catch { /* private mode */ }
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      method: opts.method || "GET",
      headers: opts.body ? { "Content-Type": "application/json" } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) {
      let detail = data && data.detail;
      if (Array.isArray(detail)) detail = detail.map((item) => item.msg).join(" ");
      throw new Error(detail || "The hallway didn't answer.");
    }
    return data;
  }

  function formatHeld(ms) {
    const total = Math.max(0, ms) / 1000;
    const minutes = Math.floor(total / 60);
    const seconds = (total - minutes * 60).toFixed(1).padStart(4, "0");
    return `${minutes}:${seconds}`;
  }

  function liveScore() {
    const points = Math.round(state.meters * METER_POINTS)
      + state.toilets * TOILET_POINTS
      + state.meds * MED_POINTS
      + state.tp * TP_POINTS
      - state.hazards * HAZARD_POINTS;
    return Math.max(0, points);
  }

  function themeFor(id) {
    return THEMES[id] || THEMES.apartment;
  }

  function biomeChunk() {
    let current = state.chunks[0] || null;
    state.chunks.forEach((chunk) => {
      if (state.meters >= chunk.start_m) current = chunk;
    });
    return current;
  }

  function allEntities() {
    const list = [];
    state.chunks.forEach((chunk) => list.push(...chunk.entities));
    return list;
  }

  function unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !state.sound) return;
    if (!audio.ctx) audio.ctx = new AC();
    if (audio.ctx.state === "suspended") audio.ctx.resume();
  }

  function tone(freq, dur, type, peak, endFreq) {
    if (!audio.ctx || !state.sound) return;
    const t = audio.ctx.currentTime;
    const osc = audio.ctx.createOscillator();
    const gain = audio.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + dur);
    gain.gain.setValueAtTime(peak, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(audio.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function startGurgle() {
    stopGurgle();
    if (!audio.ctx || !state.sound) return;
    const osc = audio.ctx.createOscillator();
    const gain = audio.ctx.createGain();
    const lfo = audio.ctx.createOscillator();
    const lfoGain = audio.ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 58;
    lfo.frequency.value = 4.2;
    lfoGain.gain.value = 16;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);
    gain.gain.value = 0;
    osc.connect(gain);
    gain.connect(audio.ctx.destination);
    osc.start();
    lfo.start();
    audio.gurgle = { osc, amp: gain, lfo };
  }

  function updateGurgle() {
    if (!audio.gurgle || !audio.ctx) return;
    const loud = state.screen === "play" && state.sound ? (state.gut / 100) * 0.04 : 0;
    try {
      audio.gurgle.amp.gain.setTargetAtTime(loud, audio.ctx.currentTime, 0.08);
      audio.gurgle.osc.frequency.setTargetAtTime(46 + state.gut * 0.5, audio.ctx.currentTime, 0.12);
    } catch { /* a bad audio graph must not freeze the sprint */ }
  }

  function stopGurgle() {
    const gurgle = audio.gurgle;
    audio.gurgle = null;
    if (!gurgle) return;
    try { gurgle.osc.stop(); gurgle.lfo.stop(); } catch { /* already stopped */ }
  }

  function toggleSound() {
    state.sound = !state.sound;
    storageSet("ddash.sound", state.sound ? "on" : "off");
    if (!state.sound) stopGurgle();
    else if (state.screen === "play" || state.screen === "countdown") {
      unlock();
      startGurgle();
    }
    if (refs.sound) {
      refs.sound.textContent = state.sound ? "ON" : "OFF";
      refs.sound.setAttribute("aria-label", state.sound ? "Sound on" : "Sound off");
    }
  }

  function vibrate(pattern) {
    if (navigator.vibrate) navigator.vibrate(pattern);
  }

  function shout(text) {
    state.shout = text;
    state.shoutT = 1.15;
  }

  function burst(x, y, color) {
    for (let i = 0; i < 10; i += 1) {
      state.particles.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 240,
        vy: -30 - Math.random() * 200,
        life: 0.4 + Math.random() * 0.25,
        age: 0,
        color,
        size: 3 + Math.random() * 4,
      });
    }
    if (state.particles.length > 70) state.particles.splice(0, state.particles.length - 70);
  }

  function burstAtPlayer(color) {
    burst(state.anchor.x || view.w / 2, (state.anchor.y || view.h * 0.72) - 50, color);
  }

  function setScreen(screen) {
    state.screen = screen;
    document.body.className = `is-${screen}`;
    Object.keys(refs).forEach((key) => { delete refs[key]; });
    if (screen === "boot") renderBoot();
    else if (screen === "home") renderHome();
    else if (screen === "how") renderHow();
    else if (screen === "admin") renderAdmin();
    else if (screen === "countdown" || screen === "play" || screen === "pause" || screen === "failanim") renderPlay();
    else if (screen === "fail") renderFail();
  }

  function renderBoot() {
    const node = el("div", { class: "sheet" }, [
      el("p", { class: "perfs" }),
      el("p", { class: "eyebrow", text: "VOLUME II" }),
      el("h1", {}, [el("span", { text: "Diarrhea" }), el("span", { class: "dash", text: "Dash 2" })]),
      el("p", { class: "tag", text: state.toast || "Warming the seat…" }),
    ]);
    if (state.toast) {
      node.append(el("button", { class: "play-today", type: "button", onclick: () => boot(), text: "TRY AGAIN" }));
    }
    ui.replaceChildren(node);
  }

  function renderHome() {
    const home = state.home;
    const sheet = el("div", { class: `sheet${state.confirmRemove ? " shake" : ""}` });
    sheet.append(
      el("p", { class: "perfs" }),
      el("p", { class: "eyebrow", text: "VOLUME II" }),
      el("h1", {}, [el("span", { text: "Diarrhea" }), el("span", { class: "dash", text: "Dash 2" })]),
      el("p", { class: "tag", text: "Reach a toilet before the bar fills." }),
    );

    const rules = el("ol", { class: "rules" });
    [
      "Swipe, or tap LEFT and RIGHT. You are in the middle of three lanes.",
      "Dodge doors, puddles, and burritos. The pink bottle brings the bar down.",
      "The glowing stall is the toilet. Be in its lane. CLENCH freezes the bar.",
    ].forEach((line, index) => {
      rules.append(el("li", {}, [
        el("b", { text: String(index + 1) }),
        el("span", { text: line }),
      ]));
    });
    sheet.append(rules);

    const plays = el("div", { class: "plays" });
    plays.append(
      el("button", { class: "play-today", type: "button", onclick: () => begin("free") }, [
        "PLAY",
        el("small", { text: "A new hallway. The arrows move you." }),
      ]),
      el("button", { class: "play-free", type: "button", onclick: () => begin("daily") }, [
        "TODAY'S COURSE",
        el("small", { text: "Same hallway for the whole house until midnight." }),
      ]),
    );
    sheet.append(plays);

    const people = el("section", { class: "block" });
    people.append(el("h2", { text: "Runners" }));
    const chips = el("div", { class: "chips" });
    state.players.forEach((player) => {
      chips.append(el("button", {
        class: player.id === state.playerId ? "chip on" : "chip",
        type: "button",
        onclick: () => selectPlayer(player.id),
        text: player.name,
      }));
    });
    people.append(chips);
    const form = el("form", {
      class: "name-form",
      onsubmit: (event) => {
        event.preventDefault();
        saveName(event.target.elements.name.value);
      },
    });
    form.append(
      el("input", {
        name: "name",
        maxlength: "16",
        placeholder: state.naming === "rename" ? "New name" : "Your name",
        value: state.naming === "rename" ? currentName() : "",
        "aria-label": "Runner name",
        autocomplete: "off",
      }),
      el("button", { class: "add", type: "submit", text: state.naming === "rename" ? "SAVE" : "ADD" }),
    );
    people.append(form);
    if (state.playerId) {
      const actions = el("div", { class: "row-actions" });
      actions.append(el("button", {
        class: "linkish",
        type: "button",
        onclick: () => {
          state.naming = state.naming === "rename" ? "add" : "rename";
          state.confirmRemove = false;
          setScreen("home");
        },
        text: state.naming === "rename" ? "Cancel rename" : "Rename",
      }));
      actions.append(el("button", {
        class: "linkish danger",
        type: "button",
        onclick: () => removePlayer(),
        text: state.confirmRemove ? "Erase scores?" : "Remove",
      }));
      people.append(actions);
    }
    sheet.append(people);

    if (home) {
      const records = el("section", { class: "block" });
      records.append(el("h2", { text: "Your record" }));
      const stats = el("div", { class: "stats" });
      [
        [home.best_score.toLocaleString(), "Best score"],
        [home.runs ? formatHeld(home.best_elapsed_ms) : "—", "Longest hold"],
        [String(home.best_toilets), "Most toilets"],
      ].forEach(([value, label]) => {
        stats.append(el("div", { class: "stat" }, [
          el("b", { text: value }),
          el("span", { text: label }),
        ]));
      });
      records.append(stats);
      sheet.append(records);

      const today = el("section", { class: "block" });
      today.append(el("h2", { text: home.today_label }));
      today.append(boardList(home.today, "Nobody has run today's hallway."));
      sheet.append(today);

      const house = el("section", { class: "block" });
      house.append(el("h2", { text: "The house" }));
      house.append(boardList(home.house, "No scores yet. The meter is undefeated."));
      sheet.append(house);
    }

    if (state.toast) sheet.append(el("p", { class: "toast", text: state.toast }));
    const links = el("div", { class: "foot-links" });
    links.append(
      el("button", { class: "linkish", type: "button", onclick: () => setScreen("how"), text: "How to play" }),
      el("a", { href: "/admin", text: "Backup" }),
    );
    sheet.append(links);
    ui.replaceChildren(sheet);
  }

  function boardList(rows, empty) {
    if (!rows || !rows.length) return el("p", { class: "empty", text: empty });
    const list = el("ol", { class: "board" });
    rows.forEach((row, index) => {
      const toilets = `${row.toilets} toilet${row.toilets === 1 ? "" : "s"}`;
      list.append(el("li", {}, [
        el("span", { class: "place", text: String(index + 1) }),
        el("span", { class: "who", text: row.name }),
        el("span", { class: "pts", text: row.score.toLocaleString() }),
        el("span", { class: "meta", text: `${formatHeld(row.elapsed_ms)} · ${toilets}` }),
      ]));
    });
    return list;
  }

  function currentName() {
    const player = state.players.find((item) => item.id === state.playerId);
    return player ? player.name : "";
  }

  function renderHow() {
    const steps = [
      "You run in three lanes. Swipe the screen, or tap LEFT and RIGHT.",
      "Doors, yellow puddles, and burritos are in the way. If one is in your lane, move.",
      "The pink bottle lowers the bar. Toilet paper is just points.",
      "A glowing stall is a toilet. Move into its lane before you pass it.",
      "CLENCH freezes the bar for a moment, then it needs to recharge.",
      "If the bar fills, the run is over. Score is how far you got, plus every toilet you reached.",
    ];
    const list = el("ol", { class: "how-steps" });
    steps.forEach((step, index) => {
      list.append(el("li", {}, [
        el("b", { text: String(index + 1) }),
        el("p", { text: step }),
      ]));
    });
    ui.replaceChildren(el("div", { class: "sheet how" }, [
      el("p", { class: "perfs" }),
      el("p", { class: "eyebrow", text: "VOLUME II" }),
      el("h2", { text: "How to play" }),
      el("p", { class: "tag", text: "During a run, the line under the bar tells you the next move." }),
      list,
      el("p", { class: "keys", text: "Keyboard: arrow keys move you, space freezes the bar, esc pauses." }),
      el("button", { class: "ghost", type: "button", onclick: () => setScreen("home"), text: "BACK" }),
    ]));
  }

  function renderAdmin() {
    const counts = state.admin || { players: 0, runs: 0 };
    const file = el("label", { class: "file" }, [
      "Replace from a backup",
      el("input", {
        type: "file",
        accept: "application/json",
        onchange: (event) => importBackup(event.target.files && event.target.files[0]),
      }),
    ]);
    const sheet = el("div", { class: "sheet admin-sheet" }, [
      el("p", { class: "perfs" }),
      el("p", { class: "eyebrow", text: "HOUSE ONLY" }),
      el("h2", { text: "Backup" }),
      el("p", { class: "tag", text: `${counts.players} runners · ${counts.runs} dashes. Anyone on the Wi-Fi can replace every score from this page.` }),
      el("button", { class: "play-today", type: "button", onclick: () => downloadBackup(), text: "DOWNLOAD" }),
      file,
      el("a", { class: "text-link", href: "/", text: "Back to the game" }),
    ]);
    if (state.toast) sheet.append(el("p", { class: "toast", text: state.toast }));
    ui.replaceChildren(sheet);
  }

  function renderPlay() {
    const hud = el("div", { class: "hud" });
    const top = el("div", { class: "hud-top" });
    top.append(
      el("button", { class: "pause-btn", type: "button", id: "pause-btn", onclick: () => togglePause(), text: "II", "aria-label": "Pause" }),
      el("div", { class: "meter-block" }, [
        el("b", { id: "score", text: "0" }),
        el("small", { text: "SCORE" }),
      ]),
      el("div", { class: "time-block" }, [
        el("b", { id: "held", text: "0:00.0" }),
        el("small", { text: "TIME" }),
      ]),
      el("button", {
        class: "sound-btn",
        type: "button",
        id: "sound-btn",
        onclick: () => toggleSound(),
        text: state.sound ? "ON" : "OFF",
        "aria-label": state.sound ? "Sound on" : "Sound off",
      }),
    );
    const gut = el("div", { class: "gut", id: "gut" });
    gut.append(
      el("div", { class: "gut-label" }, [
        el("span", { text: "BAR" }),
        el("span", { id: "gut-pct", text: "20%" }),
      ]),
      el("div", { class: "gut-track" }, [el("div", { class: "gut-cover", id: "gut-cover" })]),
    );
    const controls = el("div", { class: "controls" });
    controls.append(
      el("button", { class: "lane-btn", id: "left", type: "button", onclick: () => nudge(-1), "aria-label": "Move left" }, [
        el("span", { class: "chev", text: "‹" }),
        el("small", { text: "LEFT" }),
      ]),
      el("button", { class: "clench ready", type: "button", id: "clench", onclick: () => doClench(), "aria-label": "Freeze the bar" }, [
        el("span", { class: "cool", id: "cool" }),
        el("span", { id: "clench-label", text: "CLENCH" }),
        el("small", { id: "clench-hint", text: "freezes the bar" }),
      ]),
      el("button", { class: "lane-btn", id: "right", type: "button", onclick: () => nudge(1), "aria-label": "Move right" }, [
        el("span", { class: "chev", text: "›" }),
        el("small", { text: "RIGHT" }),
      ]),
    );
    const pause = el("div", { class: "pause-card", id: "pause-card", hidden: state.screen !== "pause" });
    pause.append(
      el("h2", { text: "Paused" }),
      el("p", { text: "The bar stays where it is until you resume." }),
      el("button", { class: "resume", type: "button", onclick: () => togglePause(), text: "RESUME" }),
      el("button", { class: "linkish", type: "button", onclick: () => goHome(), text: "Quit — this run won't count" }),
    );
    hud.append(
      top,
      gut,
      el("div", { class: "biome-pill" }, [el("span", { id: "biome", text: "" })]),
      el("p", { class: "coach", id: "coach" }),
      el("p", { class: "shout", id: "shout" }),
      el("p", { class: "count", id: "count" }, [
        el("span", { id: "count-num", text: "3" }),
        el("small", { id: "count-quip", text: state.intro ? `${state.intro.name}. ${state.intro.quip}` : "" }),
      ]),
      el("div", { class: "lanes", id: "lanes" }, [el("i"), el("i"), el("i")]),
      controls,
      pause,
    );
    ui.replaceChildren(hud);
    refs.score = hud.querySelector("#score");
    refs.held = hud.querySelector("#held");
    refs.sound = hud.querySelector("#sound-btn");
    refs.gut = hud.querySelector("#gut");
    refs.gutPct = hud.querySelector("#gut-pct");
    refs.gutCover = hud.querySelector("#gut-cover");
    refs.biome = hud.querySelector("#biome");
    refs.coach = hud.querySelector("#coach");
    refs.left = hud.querySelector("#left");
    refs.right = hud.querySelector("#right");
    refs.clenchHint = hud.querySelector("#clench-hint");
    refs.shout = hud.querySelector("#shout");
    refs.count = hud.querySelector("#count");
    refs.countNum = hud.querySelector("#count-num");
    refs.countQuip = hud.querySelector("#count-quip");
    refs.lanes = hud.querySelectorAll(".lanes i");
    refs.clench = hud.querySelector("#clench");
    refs.clenchLabel = hud.querySelector("#clench-label");
    refs.cool = hud.querySelector("#cool");
    refs.pause = hud.querySelector("#pause-card");
  }

  function renderFail() {
    const card = el("div", { class: "fail-card", role: "alert", "aria-live": "assertive" });
    card.append(
      el("h2", { class: "stamp", text: "You shat yourself" }),
      el("p", { class: "where", id: "fail-where" }),
      el("p", { class: "final-score", id: "fail-score" }, [el("small", { text: "SCORE" })]),
      el("p", { class: "final-meta", id: "fail-meta" }),
      el("p", { class: "note", id: "fail-note" }),
      el("button", { class: "again", type: "button", onclick: () => begin(state.modeName || "free"), text: "AGAIN" }),
      el("button", { class: "home-btn", type: "button", onclick: () => goHome(), text: "HOME" }),
    );
    ui.replaceChildren(el("div", { class: "fail-wrap" }, [card]));
    refs.failWhere = card.querySelector("#fail-where");
    refs.failScore = card.querySelector("#fail-score");
    refs.failMeta = card.querySelector("#fail-meta");
    refs.failNote = card.querySelector("#fail-note");
    paintFail();
  }

  function viewResult() {
    if (state.result) return state.result;
    return {
      phrase: "You shat yourself",
      score: liveScore(),
      meters: Math.round(state.meters * 10) / 10,
      toilets: state.toilets,
      hazards: state.hazards,
      elapsed_ms: Math.round(state.elapsed * 1000),
      biome_name: (biomeChunk() && biomeChunk().biome.name) || "The hallway",
      personal_best: false,
      house_rank: null,
      today_rank: null,
      saved: null,
    };
  }

  function jab(result) {
    if (result.toilets <= 0) return "You did not even see porcelain.";
    if (result.toilets === 1) return "One flush. A noble, doomed effort.";
    if (result.toilets < 4) return "A few stalls. The meter still won.";
    return "That many bathrooms. Legend, briefly.";
  }

  function noteFor(result) {
    if (result.saved === null) return "Saving the evidence…";
    if (result.saved === false) return result.error || "Couldn't save. It still happened.";
    const bits = [];
    if (result.personal_best && result.score === 0) bits.push("A historic zero.");
    else if (result.personal_best) bits.push("New personal best.");
    if (result.today_rank) bits.push(`Today #${result.today_rank}.`);
    else if (result.house_rank) bits.push(`House rank #${result.house_rank}.`);
    if (!bits.length || result.toilets >= 3) bits.push(jab(result));
    return bits.join(" ");
  }

  function paintFail() {
    if (!refs.failScore) return;
    const result = viewResult();
    refs.failWhere.textContent = `${result.biome_name} · held ${formatHeld(result.elapsed_ms)}`;
    let num = refs.failScore.querySelector("strong");
    if (!num) {
      num = document.createElement("strong");
      refs.failScore.insertBefore(num, refs.failScore.firstChild);
    }
    num.textContent = result.score.toLocaleString();
    const toilets = `${result.toilets} ${result.toilets === 1 ? "toilet" : "toilets"}`;
    const hits = `${result.hazards} ${result.hazards === 1 ? "hit" : "hits"}`;
    refs.failMeta.textContent = `${Math.round(result.meters)} m · ${toilets} · ${hits}`;
    refs.failNote.textContent = noteFor(result);
  }

  async function selectPlayer(id) {
    state.playerId = id;
    state.naming = "add";
    state.confirmRemove = false;
    storageSet("ddash.playerId", String(id));
    state.toast = "";
    try {
      await loadHome();
    } catch (err) {
      state.toast = err.message;
    }
    setScreen("home");
  }

  async function saveName(raw) {
    const name = raw.trim();
    if (!name) return;
    try {
      if (state.naming === "rename" && state.playerId) {
        const player = await api(`/api/players/${state.playerId}`, { method: "PATCH", body: { name } });
        state.players = state.players.map((item) => (item.id === player.id ? player : item));
      } else {
        const player = await api("/api/players", { method: "POST", body: { name } });
        state.players.push(player);
        state.players.sort((a, b) => a.name.localeCompare(b.name));
        state.playerId = player.id;
        storageSet("ddash.playerId", String(player.id));
      }
      state.naming = "add";
      state.toast = "";
      await loadHome();
    } catch (err) {
      state.toast = err.message;
    }
    setScreen("home");
  }

  async function removePlayer() {
    if (!state.confirmRemove) {
      state.confirmRemove = true;
      setScreen("home");
      return;
    }
    try {
      await api(`/api/players/${state.playerId}`, { method: "DELETE" });
      state.players = state.players.filter((player) => player.id !== state.playerId);
      state.playerId = state.players[0] ? state.players[0].id : null;
      if (state.playerId) storageSet("ddash.playerId", String(state.playerId));
      else storageSet("ddash.playerId", "");
      state.confirmRemove = false;
      state.home = null;
      if (state.playerId) await loadHome();
      state.toast = "";
    } catch (err) {
      state.toast = err.message;
    }
    setScreen("home");
  }

  async function loadHome() {
    state.home = await api(`/api/home?player_id=${state.playerId}`);
  }

  async function begin(mode) {
    if (!state.playerId) {
      state.toast = "Add your name first.";
      setScreen("home");
      const input = ui.querySelector("input[name=name]");
      if (input) input.focus();
      return;
    }
    if (state.starting) return;
    state.starting = true;
    unlock();
    try {
      const payload = await api("/api/runs", {
        method: "POST",
        body: { player_id: state.playerId, mode },
      });
      resetPlay(payload);
      setScreen("countdown");
      startGurgle();
      state.toast = "";
    } catch (err) {
      state.toast = err.message;
      const back = state.screen === "fail" ? "fail" : "home";
      setScreen(back);
    } finally {
      state.starting = false;
    }
  }

  function resetPlay(payload) {
    state.runId = payload.id;
    state.modeName = payload.mode;
    state.chunks = [payload.chunk];
    state.meters = 0;
    state.gut = TUNING.startGut;
    state.lane = 1;
    state.laneVisual = 1;
    state.elapsed = 0;
    state.toilets = 0;
    state.meds = 0;
    state.tp = 0;
    state.hazards = 0;
    state.resolved = new Set();
    state.clench = 0;
    state.clenchCd = 0;
    state.stumble = 0;
    state.shake = 0;
    state.hit = 0;
    state.step = 0;
    state.hop = 0;
    state.particles = [];
    state.shout = "";
    state.shoutT = 0;
    state.seenBiome = 0;
    state.countdown = 3;
    state.go = 0;
    state.failT = 0;
    state.result = null;
    state.finishing = false;
    state.chunkFlight = false;
    state.requested = -1;
    state.chunkWait = 0;
    state.intro = payload.chunk.biome;
  }

  function nudge(dir) {
    if (state.screen !== "play" && state.screen !== "countdown") return;
    const next = Math.max(0, Math.min(2, state.lane + dir));
    if (next === state.lane) return;
    state.lane = next;
    tone(540, 0.04, "square", 0.012);
    vibrate(8);
  }

  function doClench() {
    if (state.screen !== "play") return;
    if (state.clench > 0 || state.clenchCd > 0) return;
    state.clench = TUNING.clenchFor;
    state.clenchCd = TUNING.clenchCd;
    tone(210, 0.14, "triangle", 0.04, 80);
    vibrate(14);
    shout("FROZEN");
  }

  function togglePause() {
    if (state.screen === "play" || state.screen === "countdown") {
      state.screen = "pause";
      document.body.className = "is-pause";
      if (refs.pause) refs.pause.hidden = false;
      if (refs.count) refs.count.hidden = true;
    } else if (state.screen === "pause") {
      state.screen = state.countdown > 0 ? "countdown" : "play";
      document.body.className = `is-${state.screen}`;
      if (refs.pause) refs.pause.hidden = true;
      if (refs.count) refs.count.hidden = false;
    }
  }

  async function goHome() {
    stopGurgle();
    state.toast = "";
    state.naming = "add";
    state.confirmRemove = false;
    try {
      state.players = await api("/api/players");
      if (!state.players.some((player) => player.id === state.playerId)) {
        state.playerId = state.players[0] ? state.players[0].id : null;
      }
      state.home = null;
      if (state.playerId) await loadHome();
    } catch (err) {
      state.toast = err.message;
    }
    setScreen("home");
  }

  function maybeFetchChunk() {
    if (state.chunkFlight || state.chunkWait > 0 || !state.runId) return;
    const last = state.chunks[state.chunks.length - 1];
    if (!last) return;
    if (state.chunks.length >= 2 && state.meters < last.end_m - 80) return;
    const index = last.index + 1;
    if (index > 400 || state.requested === index) return;
    state.requested = index;
    state.chunkFlight = true;
    api(`/api/runs/${state.runId}/chunks`, {
      method: "POST",
      body: { player_id: state.playerId, index },
    }).then((chunk) => {
      if (!state.chunks.some((item) => item.index === chunk.index)) {
        chunk.entities.forEach((ent) => {
          if (ent.at_m - TUNING.playerD < state.meters - 0.5) state.resolved.add(ent.id);
        });
        state.chunks.push(chunk);
      }
      state.chunkFlight = false;
    }).catch(() => {
      state.chunkFlight = false;
      state.requested = -1;
      state.chunkWait = 0.6;
    });
  }

  function applyHit(ent, same) {
    if (ent.kind === "toilet") {
      if (same) {
        state.toilets += 1;
        state.gut = TUNING.toiletGut;
        state.hop = 0.42;
        shout("MADE IT");
        burstAtPlayer("#7ee8ea");
        tone(523, 0.1, "square", 0.03);
        window.setTimeout(() => tone(659, 0.1, "square", 0.028), 90);
        window.setTimeout(() => tone(784, 0.16, "square", 0.028), 170);
        vibrate(18);
      } else {
        state.gut = Math.min(100, state.gut + TUNING.miss);
        shout("WRONG LANE");
        vibrate(12);
      }
      return;
    }
    if (ent.kind === "pepto" && same) {
      state.meds += 1;
      state.gut = Math.max(8, state.gut - TUNING.pepto);
      shout("BAR DOWN");
      burstAtPlayer("#ff4d8d");
      tone(680, 0.1, "sine", 0.035, 920);
      return;
    }
    if (ent.kind === "tp" && same) {
      state.tp += 1;
      shout("BONUS");
      burstAtPlayer("#fff6ea");
      tone(520, 0.08, "triangle", 0.03, 780);
      return;
    }
    if (!same || !SOLIDS.has(ent.kind)) return;
    state.hazards += 1;
    state.shake = reduceMotion ? 0 : 8;
    state.hit = 0.2;
    if (ent.kind === "door") {
      state.gut = Math.min(100, state.gut + TUNING.door);
      state.stumble = Math.max(state.stumble, 0.48);
      shout("HIT");
    } else if (ent.kind === "spill") {
      state.gut = Math.min(100, state.gut + TUNING.spill);
      state.stumble = Math.max(state.stumble, 0.42);
      shout("SLIPPED");
    } else {
      state.gut = Math.min(100, state.gut + TUNING.burrito);
      state.stumble = Math.max(state.stumble, 0.3);
      shout("BURRITO");
    }
    tone(150, 0.12, "square", 0.03, 70);
    vibrate(16);
    burstAtPlayer("#ffb703");
  }

  function resolveCrossings(prev) {
    const next = state.meters;
    const pending = allEntities().filter((ent) => !state.resolved.has(ent.id));
    pending.sort((a, b) => a.at_m - b.at_m);
    pending.forEach((ent) => {
      const mark = ent.at_m - TUNING.playerD;
      if (mark > next + 0.2) return;
      if (mark < prev - 0.35) {
        state.resolved.add(ent.id);
        return;
      }
      state.resolved.add(ent.id);
      applyHit(ent, Math.round(state.laneVisual) === ent.lane);
    });
  }

  function noticeBiome() {
    const chunk = biomeChunk();
    if (!chunk || chunk.index === state.seenBiome) return;
    state.seenBiome = chunk.index;
    if (chunk.index > 0) shout(chunk.biome.quip);
  }

  function gutRate() {
    const index = biomeChunk() ? biomeChunk().index : 0;
    return TUNING.baseRate + index * TUNING.indexRate + state.elapsed * TUNING.timeRate;
  }

  function cruiseSpeed() {
    const index = biomeChunk() ? biomeChunk().index : 0;
    return Math.min(TUNING.maxSpeed, TUNING.baseSpeed + state.elapsed * TUNING.accel + index * TUNING.indexSpeed);
  }

  function doom() {
    if (state.finishing || state.screen === "failanim" || state.screen === "fail") return;
    state.screen = "failanim";
    document.body.className = "is-failanim";
    state.failT = reduceMotion ? 0.08 : 0.72;
    state.gut = 100;
    state.shake = reduceMotion ? 0 : 12;
    vibrate([20, 30, 50]);
    tone(200, 0.35, "sawtooth", 0.035, 55);
    tone(90, 0.45, "triangle", 0.04, 40);
    stopGurgle();
    burstAtPlayer("#ffb703");
    burstAtPlayer("#ff3b4e");
    submitFinish();
  }

  async function submitFinish() {
    state.finishing = true;
    try {
      state.result = await api(`/api/runs/${state.runId}/finish`, {
        method: "POST",
        body: {
          player_id: state.playerId,
          meters: Math.round(state.meters * 100) / 100,
          toilets: state.toilets,
          meds: state.meds,
          rolls: state.tp,
          hazards: state.hazards,
          elapsed_ms: Math.round(state.elapsed * 1000),
        },
      });
    } catch (err) {
      state.result = {
        ...viewResult(),
        saved: false,
        error: err.message,
      };
    }
    if (state.screen === "fail") paintFail();
  }

  function tick(dt) {
    if (state.screen === "home" || state.screen === "how" || state.screen === "boot" || state.screen === "admin") {
      state.attract += dt * 5.4;
      return;
    }
    if (state.screen === "pause") {
      state.step += dt * 4;
      return;
    }
    if (state.screen === "fail") return;
    if (state.screen === "failanim") {
      state.failT -= dt;
      state.shake = Math.max(0, state.shake - dt * 10);
      state.particles.forEach((particle) => {
        particle.age += dt;
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;
        particle.vy += 320 * dt;
      });
      state.particles = state.particles.filter((particle) => particle.age < particle.life);
      if (state.failT <= 0) setScreen("fail");
      return;
    }

    state.chunkWait = Math.max(0, state.chunkWait - dt);
    state.step += dt * (state.stumble > 0 ? 7 : 13);
    state.laneVisual += (state.lane - state.laneVisual) * Math.min(1, dt * 14);
    state.shoutT = Math.max(0, state.shoutT - dt);
    state.hit = Math.max(0, state.hit - dt);
    state.hop = Math.max(0, state.hop - dt);
    state.shake = Math.max(0, state.shake - dt * 16);
    state.particles.forEach((particle) => {
      particle.age += dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 320 * dt;
    });
    state.particles = state.particles.filter((particle) => particle.age < particle.life);

    if (state.screen === "countdown") {
      state.countdown -= dt;
      if (state.countdown <= 0) {
        state.screen = "play";
        document.body.className = "is-play";
        state.go = 0.45;
      }
      maybeFetchChunk();
      return;
    }

    state.elapsed += dt;
    state.go = Math.max(0, state.go - dt);
    state.clench = Math.max(0, state.clench - dt);
    state.clenchCd = Math.max(0, state.clenchCd - dt);
    state.stumble = Math.max(0, state.stumble - dt);
    const prev = state.meters;
    let speed = cruiseSpeed();
    if (state.stumble > 0) speed *= 0.45;
    state.meters += speed * dt;
    resolveCrossings(prev);
    noticeBiome();
    if (state.clench <= 0) state.gut = Math.min(100, state.gut + gutRate() * dt);
    updateGurgle();
    maybeFetchChunk();
    if (state.gut >= 100) doom();
  }

  function playerLane() {
    return Math.max(0, Math.min(2, Math.round(state.laneVisual)));
  }

  function nextCue() {
    const lane = playerLane();
    const ahead = allEntities()
      .map((ent) => ({ ent, dist: ent.at_m - state.meters - TUNING.playerD }))
      .filter((item) => item.dist > -0.4 && item.dist < 18);

    const toilet = ahead
      .filter((item) => item.ent.kind === "toilet" && item.dist < 16)
      .sort((a, b) => a.dist - b.dist)[0];
    if (toilet) {
      if (toilet.ent.lane === lane) {
        return { text: "Stay in this lane. That glow is the toilet.", calm: true, dir: 0 };
      }
      const dir = toilet.ent.lane < lane ? -1 : 1;
      return {
        text: dir < 0 ? "Move left into the glowing lane" : "Move right into the glowing lane",
        dir,
      };
    }

    const threat = ahead
      .filter((item) => SOLIDS.has(item.ent.kind) && item.ent.lane === lane && item.dist < 11)
      .sort((a, b) => a.dist - b.dist)[0];
    if (threat) {
      const blocked = new Set(
        ahead
          .filter((item) => SOLIDS.has(item.ent.kind) && Math.abs(item.dist - threat.dist) < 2.5)
          .map((item) => item.ent.lane),
      );
      let dir = 0;
      if (lane > 0 && !blocked.has(lane - 1)) dir = -1;
      else if (lane < 2 && !blocked.has(lane + 1)) dir = 1;
      else if (lane > 0) dir = -1;
      else if (lane < 2) dir = 1;
      const word = threat.ent.kind === "spill" ? "puddle" : threat.ent.kind === "burrito" ? "burrito" : "door";
      const way = dir < 0 ? "left" : "right";
      return { text: `Move ${way}. A ${word} is in your lane.`, dir };
    }

    const bottle = ahead
      .filter((item) => item.ent.kind === "pepto" && item.dist < 12)
      .sort((a, b) => a.dist - b.dist)[0];
    if (bottle && bottle.ent.lane !== lane && state.gut > 40) {
      const dir = bottle.ent.lane < lane ? -1 : 1;
      return {
        text: dir < 0 ? "Move left. The pink bottle lowers the bar." : "Move right. The pink bottle lowers the bar.",
        dir,
        calm: true,
      };
    }

    if (state.screen === "play" && state.gut >= 78 && state.clench <= 0 && state.clenchCd <= 0) {
      return { text: "Tap CLENCH. It freezes the bar.", clench: true };
    }

    if (state.elapsed < 8 || state.screen === "countdown") {
      return { text: "Swipe, or tap LEFT and RIGHT.", calm: true, both: true };
    }
    return null;
  }

  function updateHud() {
    if (!refs.score) return;
    refs.score.textContent = liveScore().toLocaleString();
    refs.held.textContent = formatHeld(state.elapsed * 1000);
    refs.gutPct.textContent = `${Math.round(state.gut)}%`;
    refs.gutCover.style.width = `${Math.max(0, 100 - state.gut)}%`;
    refs.gut.classList.toggle("danger", state.gut >= 82 && !reduceMotion);
    const chunk = biomeChunk();
    refs.biome.textContent = chunk ? chunk.biome.name : "";
    refs.shout.textContent = state.shoutT > 0 ? state.shout : "";
    refs.lanes.forEach((pip, index) => pip.classList.toggle("on", index === state.lane));
    const cooling = state.clenchCd > 0;
    refs.clench.classList.toggle("ready", !cooling && state.screen === "play");
    refs.cool.style.transform = `scaleX(${cooling ? state.clenchCd / TUNING.clenchCd : 0})`;
    if (state.clench > 0) refs.clenchLabel.textContent = "FROZEN";
    else if (cooling) refs.clenchLabel.textContent = state.clenchCd.toFixed(1);
    else refs.clenchLabel.textContent = "CLENCH";
    if (refs.clenchHint) refs.clenchHint.hidden = state.clench > 0 || cooling;
    const cue = (state.screen === "play" || state.screen === "countdown" || state.screen === "pause") ? nextCue() : null;
    const showCoach = !!(cue && state.screen === "play" && state.go <= 0);
    if (refs.coach) {
      refs.coach.hidden = !showCoach;
      refs.coach.textContent = showCoach ? cue.text : "";
      refs.coach.classList.toggle("calm", !!(cue && cue.calm));
    }
    if (refs.left) refs.left.classList.toggle("aim", !!(cue && state.screen !== "pause" && (cue.dir < 0 || cue.both)));
    if (refs.right) refs.right.classList.toggle("aim", !!(cue && state.screen !== "pause" && (cue.dir > 0 || cue.both)));
    if (refs.clench) refs.clench.classList.toggle("aim", !!(cue && cue.clench && state.screen === "play"));
    const showCount = state.screen === "countdown" || state.go > 0;
    refs.count.hidden = !showCount;
    if (state.screen === "countdown") {
      refs.countNum.textContent = String(Math.max(1, Math.ceil(state.countdown)));
      refs.countQuip.textContent = "Swipe or tap the arrows. Don't let the bar fill.";
    } else if (state.go > 0) {
      refs.countNum.textContent = "GO";
      refs.countQuip.textContent = "Dodge what's in your lane";
    }
    if (state.screen === "play") {
      const left = (100 - state.gut) / Math.max(0.2, gutRate());
      if (state.clench > 0) refs.biome.textContent = `${refs.biome.textContent} · frozen`;
      else if (left < 12) refs.biome.textContent = `${refs.biome.textContent} · ${Math.max(0, left).toFixed(0)}s left`;
    }
  }

  function roundRect(context, x, y, w, h, r) {
    const radius = Math.max(0, Math.min(r, w / 2, h / 2));
    context.beginPath();
    context.moveTo(x + radius, y);
    context.arcTo(x + w, y, x + w, y + h, radius);
    context.arcTo(x + w, y + h, x, y + h, radius);
    context.arcTo(x, y + h, x, y, radius);
    context.arcTo(x, y, x + w, y, radius);
    context.closePath();
  }

  function drawRunner(pose, gut, step) {
    const belly = 1 + (gut / 100) ** 1.1 * 0.8;
    const swing = pose === "doom" ? 0 : Math.sin(step);
    const bob = pose === "clench" ? 3 : Math.abs(Math.sin(step)) * -4;
    ctx.save();
    ctx.translate(0, bob);
    if (pose === "doom") ctx.transform(1.12, 0, 0, 0.78, 0, -6);
    ctx.lineCap = "round";
    ctx.strokeStyle = "#2a1214";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-8, -32);
    ctx.lineTo(-8 - swing * 12, -2);
    ctx.moveTo(8, -32);
    ctx.lineTo(8 + swing * 12, -2);
    ctx.stroke();
    ctx.fillStyle = "#ffb703";
    ctx.beginPath();
    ctx.ellipse(-8 - swing * 12, -1, 8, 3.4, 0, 0, Math.PI * 2);
    ctx.ellipse(8 + swing * 12, -1, 8, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();

    const width = 17 * belly;
    ctx.fillStyle = "#241018";
    roundRect(ctx, -width * 0.72, -36, width * 1.44, 14, 5);
    ctx.fill();
    ctx.fillStyle = "#14c8bc";
    roundRect(ctx, -width, -78, width * 2, 48, 16);
    ctx.fill();
    ctx.fillStyle = "#7ef0e2";
    ctx.beginPath();
    ctx.ellipse(0, -50, 9 * belly, 11 * belly, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#f0b89a";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-width + 2, -70);
    ctx.lineTo(-width - 10, -46 + swing * 14);
    ctx.moveTo(width - 2, -70);
    ctx.lineTo(width + 10, -46 - swing * 14);
    ctx.stroke();

    ctx.fillStyle = "#f3c2a4";
    ctx.beginPath();
    ctx.arc(0, -96, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#241018";
    ctx.beginPath();
    ctx.arc(0, -102, 15, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(-15, -104, 30, 8);

    ctx.strokeStyle = "#241018";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-11, -108);
    ctx.lineTo(-3, -104);
    ctx.moveTo(11, -108);
    ctx.lineTo(3, -104);
    ctx.stroke();

    if (pose === "clench" || pose === "doom") {
      ctx.beginPath();
      ctx.arc(-6, -94, 3.2, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.arc(6, -94, 3.2, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    } else {
      ctx.fillStyle = "#fff6ea";
      ctx.beginPath();
      ctx.ellipse(-6, -96, 4.2, 5, 0, 0, Math.PI * 2);
      ctx.ellipse(6, -96, 4.2, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#241018";
      ctx.beginPath();
      ctx.arc(-6, -95, 2, 0, Math.PI * 2);
      ctx.arc(6, -95, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    if (gut > 72 || pose === "doom") ctx.arc(0, -86, 5, 0.1 * Math.PI, 0.9 * Math.PI);
    else ctx.arc(0, -88, 3.5, 0.2 * Math.PI, 0.8 * Math.PI, true);
    ctx.stroke();
    if (gut > 48) {
      ctx.fillStyle = `rgba(255, 90, 120, ${((gut - 48) / 52) * 0.75})`;
      ctx.beginPath();
      ctx.ellipse(-12, -92, 3.4, 2.1, 0, 0, Math.PI * 2);
      ctx.ellipse(12, -92, 3.4, 2.1, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawDoor() {
    ctx.fillStyle = "#fff6ea";
    roundRect(ctx, -20, -92, 40, 92, 4);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#9a2e2e";
    roundRect(ctx, -15, -84, 30, 74, 3);
    ctx.fill();
    ctx.fillStyle = "#ffb703";
    ctx.beginPath();
    ctx.arc(8, -46, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBurrito() {
    ctx.rotate(-0.45);
    ctx.fillStyle = "#f3ddb0";
    roundRect(ctx, -30, -18, 60, 30, 12);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#6f9a32";
    ctx.fillRect(-30, -6, 12, 14);
    ctx.fillRect(18, -6, 12, 14);
    ctx.fillStyle = "#e36a24";
    roundRect(ctx, -16, -14, 32, 16, 6);
    ctx.fill();
  }

  function drawSpill() {
    ctx.fillStyle = "#ffd23f";
    ctx.beginPath();
    ctx.ellipse(0, 0, 28, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(255,255,255,.75)";
    ctx.beginPath();
    ctx.ellipse(-6, -3, 8, 3.5, -0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawPepto() {
    ctx.fillStyle = "#ff4d8d";
    roundRect(ctx, -13, -62, 26, 50, 8);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#fff6ea";
    roundRect(ctx, -8, -74, 16, 14, 3);
    ctx.fill();
    ctx.fillRect(-2, -48, 4, 16);
    ctx.fillRect(-7, -42, 14, 4);
  }

  function drawTp() {
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(0, -18, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ddd2c6";
    ctx.beginPath();
    ctx.arc(0, -18, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(12, -10);
    ctx.quadraticCurveTo(26, 6, 8, 12);
    ctx.stroke();
  }

  function drawToilet(now) {
    ctx.fillStyle = `rgba(46, 230, 214, ${0.25 + 0.15 * Math.sin(now * 6)})`;
    ctx.beginPath();
    ctx.arc(0, -40, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff6ea";
    ctx.shadowBlur = 10;
    roundRect(ctx, -18, -86, 36, 26, 4);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, -30, 26, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#7ee8ea";
    ctx.beginPath();
    ctx.ellipse(0, -32, 14, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#12302c";
    ctx.font = "18px 'Lilita One', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("GO", 0, -92);
  }

  function drawProp(kind, scale, now) {
    ctx.save();
    if (kind === "spill") ctx.scale(scale, scale * 0.62);
    else ctx.scale(scale, scale);
    ctx.shadowColor = "rgba(0,0,0,.45)";
    ctx.shadowBlur = 12;
    if (kind === "door") drawDoor();
    else if (kind === "burrito") drawBurrito();
    else if (kind === "spill") drawSpill();
    else if (kind === "pepto") drawPepto();
    else if (kind === "tp") drawTp();
    else drawToilet(now);
    ctx.restore();
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    view.w = rect.width;
    view.h = rect.height;
  }

  function sceneSpec() {
    const playing = ["countdown", "play", "pause", "failanim", "fail"].includes(state.screen);
    if (!playing) {
      const meters = state.attract % ATTRACT_LOOP;
      const theme = themeFor(ORDER[Math.floor(state.attract / ATTRACT_LOOP) % ORDER.length]);
      const origin = Math.floor(state.attract / ATTRACT_LOOP) * ATTRACT_LOOP;
      const entities = [];
      for (let lap = 0; lap < 2; lap += 1) {
        const shift = origin + lap * ATTRACT_LOOP;
        ATTRACT.forEach((ent) => {
          entities.push({ ...ent, id: `${shift}-${ent.id}`, at_m: ent.at_m + shift });
        });
      }
      return {
        meters: state.attract,
        gut: 34 + Math.sin(state.attract * 0.8) * 16,
        lane: 1 + Math.sin(state.attract * 0.32) * 0.8,
        entities,
        theme,
        pose: "run",
        playing: false,
        elapsed: state.attract,
      };
    }
    const chunk = biomeChunk();
    let pose = "run";
    if (state.screen === "fail" || state.screen === "failanim") pose = "doom";
    else if (state.clench > 0) pose = "clench";
    return {
      meters: state.meters,
      gut: state.gut,
      lane: state.laneVisual,
      entities: allEntities(),
      theme: themeFor(chunk ? chunk.biome.id : "apartment"),
      pose,
      playing: true,
      elapsed: state.elapsed + state.step,
    };
  }

  function drawScene(spec) {
    const { w, h } = view;
    const theme = spec.theme;
    const horizon = Math.max(78, h * 0.22);
    const floorY = spec.playing ? h - 124 : h * 0.92;
    const viewM = TUNING.view;

    function project(dist, lane) {
      const d = Math.max(0, Math.min(viewM, dist));
      const near = 1 - d / viewM;
      const y = horizon + near ** 0.8 * (floorY - horizon);
      const half = w * (0.014 + near ** 0.78 * 0.64);
      const x = w / 2 + (lane - 1) * half * 0.40;
      const scale = 0.15 + near ** 0.92 * 0.85;
      return { x, y, half, scale, near };
    }

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    let ox = 0;
    let oy = 0;
    if (!reduceMotion && spec.playing) {
      if (state.shake > 0.3) {
        ox += Math.sin(spec.elapsed * 46) * state.shake;
        oy += Math.cos(spec.elapsed * 38) * state.shake * 0.55;
      }
      if (spec.gut > 80) {
        const wob = (spec.gut - 80) / 20;
        ox += Math.sin(spec.elapsed * 17) * 5 * wob;
        oy += Math.cos(spec.elapsed * 23) * 2.5 * wob;
      }
    }
    ctx.translate(ox, oy);

    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, theme.ceiling);
    sky.addColorStop(1, theme.sky);
    ctx.fillStyle = sky;
    ctx.fillRect(-20, -20, w + 40, horizon + 30);

    const glow = ctx.createRadialGradient(w / 2, horizon, 4, w / 2, horizon, w * 0.34);
    const pulse = 0.35 + 0.25 * Math.sin(spec.elapsed * (2 + spec.gut / 50));
    glow.addColorStop(0, `rgba(${theme.glow}, ${pulse})`);
    glow.addColorStop(1, `rgba(${theme.glow}, 0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, horizon - w * 0.3, w, w * 0.5);

    const far = project(viewM, 1);
    const near = project(0.05, 1);
    ctx.fillStyle = theme.wall;
    ctx.beginPath();
    ctx.moveTo(-10, horizon * 0.42);
    ctx.lineTo(w / 2 - far.half, horizon);
    ctx.lineTo(w / 2 - near.half, floorY);
    ctx.lineTo(-10, floorY);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(w + 10, horizon * 0.42);
    ctx.lineTo(w / 2 + far.half, horizon);
    ctx.lineTo(w / 2 + near.half, floorY);
    ctx.lineTo(w + 10, floorY);
    ctx.closePath();
    ctx.fill();

    const stripe = 1.8;
    const phase = spec.meters % stripe;
    for (let i = 0; i < 20; i += 1) {
      const farD = Math.min(viewM, i * stripe + (stripe - phase));
      const nearD = Math.max(0, farD - stripe);
      if (farD <= 0) continue;
      const a = project(farD, 1);
      const b = project(nearD, 1);
      const alt = Math.floor((spec.meters + nearD) / stripe) % 2 === 0;
      ctx.fillStyle = alt ? theme.floor : theme.floorAlt;
      ctx.beginPath();
      ctx.moveTo(w / 2 - a.half, a.y);
      ctx.lineTo(w / 2 + a.half, a.y);
      ctx.lineTo(w / 2 + b.half, b.y);
      ctx.lineTo(w / 2 - b.half, b.y);
      ctx.closePath();
      ctx.fill();
    }

    ctx.strokeStyle = "rgba(255,246,234,.28)";
    ctx.lineWidth = 2;
    [0.5, 1.5].forEach((boundary) => {
      const a = project(viewM * 0.92, boundary);
      const b = project(0.1, boundary);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    });

    const foot = project(0.15, spec.lane);
    ctx.fillStyle = "rgba(255, 183, 3, 0.2)";
    ctx.beginPath();
    ctx.ellipse(foot.x, foot.y + 6, Math.max(18, foot.half * 0.18), 10, 0, 0, Math.PI * 2);
    ctx.fill();

    for (let n = 1; n < 8; n += 1) {
      const mark = Math.floor(spec.meters / 5) * 5 + n * 5;
      const dist = mark - spec.meters;
      if (dist < 0.8 || dist > viewM) continue;
      const side = Math.floor(mark / 5) % 2 === 0 ? -1 : 1;
      const edge = project(dist, 1);
      const dw = 22 * edge.scale;
      const dh = 30 * edge.scale;
      const x = w / 2 + side * (edge.half + dw * 0.15);
      if (x < dw || x > w - dw) continue;
      ctx.fillStyle = theme.poster;
      roundRect(ctx, x - dw / 2, edge.y - dh * 1.8, dw, dh, 2);
      ctx.fill();
    }

    for (let n = 0; n < 6; n += 1) {
      const mark = Math.floor(spec.meters / 4) * 4 + n * 4;
      const dist = mark - spec.meters;
      if (dist < 0 || dist > viewM) continue;
      const p = project(dist, 1);
      ctx.fillStyle = theme.light;
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.ellipse(w / 2, horizon * 0.48, 16 * p.scale + 6, 5 * p.scale + 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    const props = spec.entities
      .map((ent) => ({ ent, dist: ent.at_m - spec.meters }))
      .filter((item) => item.dist > -1.2 && item.dist < viewM)
      .sort((a, b) => b.dist - a.dist);

    function drawOne(item) {
      const p = project(item.dist, item.ent.lane);
      if (item.ent.kind === "toilet" && item.dist < 16 && item.dist > 0) {
        const back = project(Math.max(0.2, item.dist - 7), item.ent.lane);
        ctx.strokeStyle = "rgba(126, 232, 234, 0.9)";
        ctx.lineWidth = 8 * p.scale + 3;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(back.x, back.y);
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      drawProp(item.ent.kind, Math.max(0.12, p.scale), spec.elapsed);
      ctx.restore();
      const tag = item.ent.kind === "pepto" ? "GRAB"
        : item.ent.kind === "toilet" ? "TOILET"
          : SOLIDS.has(item.ent.kind) ? "DODGE"
            : "";
      if (tag && item.dist < 13 && item.dist > 1.1) {
        const size = Math.max(12, 16 * p.scale);
        const y = p.y - (tag === "TOILET" ? 118 : 74) * p.scale;
        ctx.font = `${size}px 'Lilita One', sans-serif`;
        ctx.textAlign = "center";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#140c12";
        ctx.strokeText(tag, p.x, y);
        ctx.fillStyle = tag === "GRAB" ? "#ff4d8d" : tag === "TOILET" ? "#7ee8ea" : "#ffb703";
        ctx.fillText(tag, p.x, y);
      }
    }

    props.filter((item) => item.dist > 1.05).forEach(drawOne);

    const hop = state.hop > 0 ? Math.sin((state.hop / 0.42) * Math.PI) * 24 : 0;
    state.anchor = { x: foot.x, y: foot.y };
    ctx.save();
    ctx.translate(foot.x, foot.y - hop);
    ctx.scale(1.18, 1.18);
    drawRunner(spec.pose, spec.gut, spec.playing ? state.step : spec.elapsed);
    ctx.restore();

    props.filter((item) => item.dist <= 1.05).forEach(drawOne);

    const vignette = ctx.createRadialGradient(w / 2, h * 0.55, w * 0.2, w / 2, h * 0.5, w * 0.85);
    const danger = Math.max(0, (spec.gut - 58) / 42);
    vignette.addColorStop(0, "rgba(0,0,0,0)");
    vignette.addColorStop(1, `rgba(${40 + danger * 150}, 8, 16, ${0.28 + danger * 0.42})`);
    ctx.fillStyle = vignette;
    ctx.fillRect(-30, -30, w + 60, h + 60);
    if (state.hit > 0) {
      ctx.fillStyle = `rgba(255, 59, 78, ${state.hit})`;
      ctx.fillRect(-30, -30, w + 60, h + 60);
    }
    ctx.restore();
  }

  function drawParticles() {
    state.particles.forEach((particle) => {
      const fade = 1 - particle.age / particle.life;
      ctx.globalAlpha = Math.max(0, fade);
      ctx.fillStyle = particle.color;
      ctx.fillRect(particle.x, particle.y, particle.size, particle.size);
    });
    ctx.globalAlpha = 1;
  }

  function draw() {
    resize();
    if (view.w < 2 || view.h < 2) return;
    drawScene(sceneSpec());
    drawParticles();
    if (["countdown", "play", "pause", "failanim"].includes(state.screen)) updateHud();
  }

  function frame(now) {
    if (!state.then) state.then = now;
    const dt = Math.min(0.05, (now - state.then) / 1000);
    state.then = now;
    try {
      if (!document.hidden) tick(dt);
    } catch (err) {
      console.error(err);
    }
    try {
      draw();
    } catch (err) {
      console.error(err);
    }
    window.requestAnimationFrame(frame);
  }

  ui.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button, a, input, label")) return;
    state.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });

  ui.addEventListener("pointerup", (event) => {
    if (!state.pointer || event.pointerId !== state.pointer.id) return;
    const dx = event.clientX - state.pointer.x;
    const dy = event.clientY - state.pointer.y;
    state.pointer = null;
    if (Math.abs(dx) < 36 || Math.abs(dx) < Math.abs(dy)) return;
    nudge(dx < 0 ? -1 : 1);
  });

  ui.addEventListener("touchmove", (event) => {
    if (["play", "countdown", "pause", "failanim"].includes(state.screen)) event.preventDefault();
  }, { passive: false });

  window.addEventListener("keydown", (event) => {
    if (event.target.matches && event.target.matches("input, textarea")) return;
    if (event.key === "ArrowLeft" || event.key === "a" || event.key === "A") {
      nudge(-1);
      event.preventDefault();
    } else if (event.key === "ArrowRight" || event.key === "d" || event.key === "D") {
      nudge(1);
      event.preventDefault();
    } else if (event.key === " " || event.key === "Shift") {
      doClench();
      event.preventDefault();
    } else if (event.key === "Escape") {
      togglePause();
    } else if (event.key === "Enter" && state.screen === "fail") {
      begin(state.modeName || "free");
    }
  });

  async function downloadBackup() {
    try {
      const data = await api("/api/admin/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = el("a", { href: url, download: "ddash-backup.json" });
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      state.toast = err.message;
      setScreen("admin");
    }
  }

  async function importBackup(file) {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      state.admin = await api("/api/admin/import", { method: "POST", body: data });
      state.toast = "Backup restored.";
    } catch (err) {
      state.toast = err.message || "That backup could not be read.";
    }
    setScreen("admin");
  }

  async function boot() {
    state.sound = storageGet("ddash.sound") !== "off";
    state.toast = "";
    setScreen("boot");
    try {
      state.players = await api("/api/players");
      const saved = Number(storageGet("ddash.playerId"));
      state.playerId = state.players.some((player) => player.id === saved)
        ? saved
        : (state.players[0] ? state.players[0].id : null);
      if (location.pathname.startsWith("/admin")) {
        state.admin = await api("/api/admin/summary");
        setScreen("admin");
        return;
      }
      if (state.playerId) await loadHome();
      setScreen("home");
    } catch (err) {
      state.toast = err.message;
      setScreen("boot");
    }
  }

  window.addEventListener("resize", resize);
  resize();
  window.requestAnimationFrame(frame);
  boot();
})();
