"use strict";
// ============================================================ данные
const KEY = "coach.v1";
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function load() {
  try { return Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || "{}")); } catch { return blank(); }
}
function blank() { return { profile: {}, workouts: [], active: null, body: [], v: 1 }; }
let S = load();
function save() { localStorage.setItem(KEY, JSON.stringify(S)); }
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

const pad = n => String(n).padStart(2, "0");
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayIso = () => iso(new Date());
const wdIdx = d => (d.getDay() + 6) % 7; // 0 — понедельник
const ddmm = s => `${s.slice(8, 10)}.${s.slice(5, 7)}`;
const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const longDate = s => { const d = new Date(s + "T12:00"); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
const mmss = sec => `${Math.floor(sec / 60)}:${pad(Math.floor(sec % 60))}`;

function trainDays() {
  const p = S.profile;
  return p.train_days && p.train_days.length ? p.train_days : (DEFAULT_DAYS[p.days || 3] || [0, 2, 4]);
}
const isTrainDay = (d = new Date()) => trainDays().includes(wdIdx(d));
function prog() { return program(S.profile.days || 3, S.profile.split || "auto"); }
function nextDay() { const p = prog(); return buildDay(p[(S.profile.rotation || 0) % p.length], S.profile); }
const doneWorkouts = () => S.workouts.filter(w => w.finished);

function lastSets(name, excludeId) {
  for (let i = S.workouts.length - 1; i >= 0; i--) {
    const w = S.workouts[i];
    if (w.id === excludeId) continue;
    const ex = w.exercises.find(e => e.name === name);
    if (ex) { const sets = ex.log.filter(s => s.done); if (sets.length) return sets; }
  }
  return [];
}
function bestWeight(name, excludeId) {
  let m = null;
  for (const w of S.workouts) if (w.id !== excludeId) for (const e of w.exercises) if (e.name === name)
    for (const s of e.log) if (s.done && s.w > 0) m = Math.max(m ?? 0, s.w);
  return m;
}
function volume(w) { let v = 0; for (const e of w.exercises) for (const s of e.log) if (s.done) v += (s.w || 0) * (s.reps || 0); return v; }
function setCount(w) { let n = 0; for (const e of w.exercises) n += e.log.filter(s => s.done).length; return n; }

function weekStats() {
  const plan = trainDays().length;
  const now = new Date(); const monday = new Date(now); monday.setDate(now.getDate() - wdIdx(now));
  const days = new Set(doneWorkouts().map(w => w.date));
  const count = start => { let c = 0; for (let i = 0; i < 7; i++) { const d = new Date(start); d.setDate(start.getDate() + i); if (days.has(iso(d))) c++; } return c; };
  const done = count(monday);
  let streak = 0; const s = new Date(monday); s.setDate(s.getDate() - 7);
  while (count(s) >= plan && streak < 104) { streak++; s.setDate(s.getDate() - 7); }
  if (done >= plan) streak++;
  return { done, plan, streak, monday };
}

// ============================================================ общее UI
let tab = "today";
function toast(msg, ms = 2200) {
  const t = $("#toast"); t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add("hidden"), ms);
}
function sheet(html, onMount) {
  const m = $("#modal");
  m.innerHTML = `<div class="sheet">${html}</div>`; m.classList.remove("hidden");
  m.onclick = e => { if (e.target === m) closeSheet(); };
  onMount && onMount(m.firstElementChild);
}
function closeSheet() { $("#modal").classList.add("hidden"); $("#modal").innerHTML = ""; }
function confirmSheet(text, okText, onOk, danger) {
  sheet(`<h3>${esc(text)}</h3><div class="btns"><button class="btn ${danger ? "danger" : ""}" id="ok">${esc(okText)}</button><button class="btn ghost" id="no">Отмена</button></div>`,
    el => { $("#ok", el).onclick = () => { closeSheet(); onOk(); }; $("#no", el).onclick = closeSheet; });
}

document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); scrollTo(0, 0); });

function render() {
  const app = $("#app");
  const tabs = $("#tabs");
  if (!S.profile.goal) { tabs.classList.add("hidden"); return renderOnboarding(app); }
  if (S.active && S.active.open) { tabs.classList.add("hidden"); return renderWorkout(app); }
  tabs.classList.remove("hidden");
  tabs.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
  ({ today: renderToday, history: renderHistory, progress: renderProgress, profile: renderProfile })[tab](app);
}

// ============================================================ анкета
const STEPS = [
  { k: "age", q: "Сколько тебе лет?", type: "num", min: 10, max: 100, ph: "28" },
  { k: "sex", q: "Пол", opts: { m: "Мужской", f: "Женский" } },
  { k: "height", q: "Рост, см", type: "num", min: 120, max: 230, ph: "178" },
  { k: "weight", q: "Вес, кг", type: "num", min: 30, max: 300, ph: "80", note: "Можно позже — добавишь в «Профиль», когда взвесишься." },
  { k: "goal", q: "Главная цель", opts: GOALS },
  { k: "experience", q: "Опыт тренировок", opts: LEVELS },
  { k: "equipment", q: "Где тренируешься?", opts: EQUIP },
  { k: "days", q: "Сколько дней в неделю?", opts: { 2: "2 дня", 3: "3 дня", 4: "4 дня", 5: "5 дней", 6: "6 дней" }, note: "При 2–3 днях лучше всего работает схема «всё тело»." },
  { k: "injuries", q: "Есть травмы или что-то болит?", type: "text", ph: "например: колено, поясница", note: "Подберу более щадящие упражнения. Если ничего нет — жми «Нет»." },
];
let obStep = 0, obDraft = {};
function renderOnboarding(app, editKey) {
  const st = STEPS[obStep];
  const val = obDraft[st.k] ?? S.profile[st.k] ?? "";
  let body = "";
  if (st.opts) body = `<div class="opts">${Object.entries(st.opts).map(([k, v]) => `<button class="opt ${String(val) === k ? "on" : ""}" data-v="${k}">${esc(v)}</button>`).join("")}</div>`;
  else body = `<input class="big" id="obin" ${st.type === "num" ? 'type="number" inputmode="decimal"' : 'type="text"'} placeholder="${esc(st.ph || "")}" value="${esc(val)}">`;
  app.innerHTML = `<div class="ob">
    ${obStep === 0 ? `<h1>Привет! 💪</h1><p class="sub">Я твой тренер. Составлю план под тебя, буду вести записи подходов и показывать прогресс. Анкета на минуту.</p>` : ""}
    <div class="progress"><i style="width:${(obStep / STEPS.length) * 100}%"></i></div>
    <div class="q">${esc(st.q)}</div>${body}
    ${st.note ? `<div class="note">${esc(st.note)}</div>` : ""}
    <div class="foot">
      ${st.opts ? "" : `<button class="btn" id="next">Дальше</button>`}
      ${st.k === "injuries" ? `<button class="btn ghost" id="none">Нет</button>` : `<button class="btn ghost" id="skip">${obStep ? "Пропустить" : "Позже"}</button>`}
      ${obStep ? `<button class="btn ghost" id="back">Назад</button>` : ""}
    </div></div>`;
  const next = v => {
    if (v !== undefined) obDraft[st.k] = v;
    if (obStep < STEPS.length - 1) { obStep++; render(); } else finishOnboarding();
  };
  app.querySelectorAll(".opt").forEach(b => b.onclick = () => next(st.k === "days" ? +b.dataset.v : b.dataset.v));
  const inp = $("#obin");
  if (inp) { setTimeout(() => inp.focus(), 50); inp.onkeydown = e => { if (e.key === "Enter") $("#next").click(); }; }
  $("#next") && ($("#next").onclick = () => {
    const raw = inp.value.trim();
    if (st.type === "num") {
      let n = parseFloat(raw.replace(",", "."));
      if (st.k === "height" && n > 1 && n < 2.5) n = Math.round(n * 100);
      if (!(n >= st.min && n <= st.max)) return toast(`Введи число от ${st.min} до ${st.max}`);
      next(n);
    } else next(raw);
  });
  $("#skip") && ($("#skip").onclick = () => next());
  $("#none") && ($("#none").onclick = () => next(""));
  $("#back") && ($("#back").onclick = () => { obStep--; render(); });
}
function finishOnboarding() {
  const p = Object.assign(S.profile, obDraft);
  p.goal = p.goal || "fit"; p.experience = p.experience || "new"; p.equipment = p.equipment || "gym";
  p.days = p.days || 3; p.train_days = DEFAULT_DAYS[p.days]; p.split = p.split || "auto"; p.rotation = p.rotation || 0;
  if (p.weight) addBody({ weight: p.weight });
  obDraft = {}; obStep = 0; save(); tab = "today"; render();
  toast("Готово! План составлен 💪");
}

// ============================================================ сегодня
function renderToday(app) {
  const p = S.profile, day = nextDay(), ws = weekStats();
  const hour = new Date().getHours();
  const hello = hour < 5 ? "Доброй ночи" : hour < 12 ? "Доброе утро" : hour < 18 ? "Добрый день" : "Добрый вечер";
  const doneToday = doneWorkouts().find(w => w.date === todayIso());
  const doneDates = new Set(doneWorkouts().map(w => w.date));
  let week = "";
  for (let i = 0; i < 7; i++) {
    const d = new Date(ws.monday); d.setDate(ws.monday.getDate() + i);
    const cls = ["day", trainDays().includes(i) ? "train" : "", iso(d) === todayIso() ? "today" : "", doneDates.has(iso(d)) ? "done" : ""].join(" ");
    week += `<div class="${cls}">${WD[i]}<b>${d.getDate()}</b></div>`;
  }
  let main;
  if (S.active) {
    main = `<div class="card hero"><div class="tag accent">Идёт тренировка</div><h2 style="margin:10px 0 4px">${esc(S.active.title)}</h2>
      <div class="sub">${setCount(S.active)} подходов сделано</div><div class="btns"><button class="btn" id="resume">Продолжить</button></div></div>`;
  } else if (doneToday) {
    main = `<div class="card hero"><div class="tag accent">Сегодня ✅</div><h2 style="margin:10px 0 4px">${esc(doneToday.title)} — готово</h2>
      <div class="sub">Восстанавливайся: белок, вода, сон 7–9 часов. Следующая: ${esc(day.title)}.</div>
      <div class="btns"><button class="btn ghost" id="start">Ещё одна тренировка</button></div></div>`;
  } else if (!isTrainDay()) {
    main = `<div class="card"><div class="tag">День отдыха 😌</div><h2 style="margin:10px 0 4px">Мышцы растут, пока ты отдыхаешь</h2>
      <div class="sub">Хорошо зайдёт прогулка 30–40 минут или лёгкая растяжка. Следующая тренировка: ${esc(day.title)}.</div>
      <div class="btns"><button class="btn ghost" id="start">Всё равно потренироваться</button></div></div>`;
  } else main = "";
  const plan = `<div class="card ${main ? "" : "hero"}">
    <div class="row between"><div><div class="tag accent">${S.active || doneToday || !isTrainDay() ? "Следующая" : "Сегодня"}</div>
    <h2 style="margin:10px 0 2px">${esc(day.title)}</h2><div class="sub">${day.exercises.length} упражнений · ~${Math.round(day.exercises.reduce((a, e) => a + e.sets * (e.rest / 60 + 1), 0) + 8)} мин</div></div></div>
    <ul class="ex-list">${day.exercises.map((e, i) => {
      const sg = suggestion(e, lastSets(e.name));
      return `<li><div class="num">${i + 1}</div><div class="grow"><div class="t">${esc(e.name)}</div><div class="s">${repsLabel(e)} · ${esc(sg.text)}</div></div></li>`;
    }).join("")}</ul>
    ${day.finisher ? `<div class="sub" style="margin-top:8px">➕ ${esc(day.finisher)}</div>` : ""}
    ${!main ? `<div class="btns"><button class="btn" id="start">Начать тренировку</button></div>` : ""}
  </div>`;
  app.innerHTML = `<div class="sub">${longDate(todayIso())}</div><h1>${hello}${p.name ? ", " + esc(p.name) : ""}</h1>
    <div class="week">${week}</div>
    <div class="sub">На этой неделе ${ws.done} из ${ws.plan}${ws.streak ? ` · серия ${ws.streak} нед. 🔥` : ""}</div>
    ${main}${S.active ? "" : plan}
    <p class="note">Разминка 5–7 минут перед тренировкой. Последние 1–2 повтора — тяжело, но с чистой техникой. Боль в суставах — повод остановиться.</p>`;
  $("#start") && ($("#start").onclick = () => startWorkout());
  $("#resume") && ($("#resume").onclick = () => { S.active.open = true; save(); render(); });
}

// ============================================================ тренировка
function startWorkout() {
  const day = nextDay();
  S.active = {
    id: Date.now(), date: todayIso(), started: Date.now(), key: day.key, title: day.title, finisher: day.finisher, open: true,
    exercises: day.exercises.map(e => {
      const sg = suggestion(e, lastSets(e.name));
      return Object.assign({}, e, { log: Array.from({ length: e.sets }, () => ({ w: null, reps: null, done: false, pw: sg.w, pr: sg.r })) });
    }),
  };
  save(); render(); scrollTo(0, 0);
}

let woTick = null;
function renderWorkout(app) {
  const w = S.active;
  app.innerHTML = `<div class="wo-head"><div class="row between">
      <button class="btn sm ghost" id="min">Свернуть</button>
      <div style="text-align:center"><div style="font-weight:700">${esc(w.title)}</div><div class="wo-time" id="wotime"></div></div>
      <button class="btn sm" id="finish">Готово</button></div></div>
    <div id="exs"></div>
    ${w.finisher ? `<div class="card sub">➕ ${esc(w.finisher)}</div>` : ""}
    <div class="btns"><button class="btn ghost" id="addex">+ Добавить упражнение</button><button class="btn danger" id="cancel">Отменить тренировку</button></div>
    <div style="height:90px"></div>`;
  const exs = $("#exs");
  w.exercises.forEach((e, i) => exs.appendChild(exCard(e, i)));
  const tick = () => { const t = $("#wotime"); if (t) t.textContent = mmss((Date.now() - w.started) / 1000); };
  tick(); clearInterval(woTick); woTick = setInterval(tick, 1000);
  $("#min").onclick = () => { w.open = false; save(); render(); };
  $("#finish").onclick = finishWorkout;
  $("#cancel").onclick = () => confirmSheet("Отменить тренировку? Записи не сохранятся.", "Отменить тренировку", () => { S.active = null; stopRest(); save(); render(); }, true);
  $("#addex").onclick = addExerciseSheet;
}

function exCard(e, i) {
  const w = S.active;
  const el = document.createElement("div");
  const prev = lastSets(e.name, w.id);
  const sg = suggestion(e, prev);
  const complete = e.log.length && e.log.every(s => s.done);
  el.className = "ex-card" + (complete ? " complete" : "");
  const doneCount = e.log.filter(s => s.done).length;
  let warmTxt = "";
  if (e.kind === "m" && e.unit === "kg" && doneCount === 0) {
    const work = sg.w || Math.max(0, ...prev.map(s => s.w || 0));
    const wu = work >= 30 ? warmup(work, e.name) : [];
    warmTxt = wu.length ? `🔸 Разминка: ${wu.map(([a, b]) => `${fmtW(a)}×${b}`).join(", ")}` : "🔸 Разминка: 1–2 лёгких подхода по 8–10 повторов";
  }
  const best = bestWeight(e.name, w.id);
  const unitLbl = e.unit === "time" ? "сек" : "повт";
  el.innerHTML = `<div class="row between" style="align-items:flex-start">
      <div class="grow"><div class="ex-title">${esc(e.name)}</div><div class="ex-meta">${esc(e.muscle || "")} · ${repsLabel(e)} · отдых ${mmss(e.rest)}</div></div>
      <button class="icon-btn" data-a="tips" title="Техника">?</button><button class="icon-btn" data-a="swap" title="Заменить">⇄</button></div>
    <div class="hint">${esc(sg.text)}</div>${warmTxt ? `<div class="warm">${warmTxt}</div>` : ""}
    <table class="sets"><thead><tr><th>#</th><th>Прошлый</th>${e.unit === "kg" ? "<th>кг</th>" : ""}<th>${unitLbl}</th><th></th></tr></thead><tbody>
    ${e.log.map((s, j) => {
      const p = prev[j] || prev[prev.length - 1];
      const prevTxt = p ? (e.unit === "kg" ? `${fmtW(p.w)}×${p.reps}` : `${p.reps}`) : "—";
      const isPr = s.done && e.unit === "kg" && best !== null && s.w > best;
      return `<tr class="${s.done ? "done" : ""}" data-j="${j}">
        <td class="setno">${j + 1}${isPr ? '<div class="pr">PR</div>' : ""}</td><td class="prev">${prevTxt}</td>
        ${e.unit === "kg" ? `<td><input type="number" inputmode="decimal" data-f="w" value="${s.w ?? ""}" placeholder="${s.pw ? fmtW(s.pw) : (p ? fmtW(p.w) : "кг")}"></td>` : ""}
        <td><input type="number" inputmode="numeric" data-f="reps" value="${s.reps ?? ""}" placeholder="${s.pr || (p ? p.reps : e.lo)}"></td>
        <td><button class="check" data-a="done">✓</button></td></tr>`;
    }).join("")}</tbody></table>
    <div class="add-set"><button data-a="add">+ Подход</button><button data-a="del">− Подход</button></div>`;
  el.querySelectorAll("input").forEach(inp => inp.onchange = () => {
    const j = +inp.closest("tr").dataset.j; const v = inp.value === "" ? null : parseFloat(inp.value.replace(",", "."));
    e.log[j][inp.dataset.f] = v; save();
  });
  el.querySelectorAll("[data-a=done]").forEach(b => b.onclick = () => toggleSet(e, +b.closest("tr").dataset.j, el));
  el.querySelector("[data-a=add]").onclick = () => { const l = e.log[e.log.length - 1] || {}; e.log.push({ w: null, reps: null, done: false, pw: l.w ?? l.pw, pr: l.reps ?? l.pr }); save(); el.replaceWith(exCard(e, i)); };
  el.querySelector("[data-a=del]").onclick = () => { const j = e.log.map(s => s.done).lastIndexOf(false); if (j >= 0) e.log.splice(j, 1); else if (e.log.length) e.log.pop(); save(); el.replaceWith(exCard(e, i)); };
  el.querySelector("[data-a=tips]").onclick = () => tipsSheet(e);
  el.querySelector("[data-a=swap]").onclick = () => swapSheet(e, i, el);
  return el;
}

function toggleSet(e, j, el) {
  const s = e.log[j];
  const row = el.querySelector(`tr[data-j="${j}"]`);
  if (s.done) { s.done = false; save(); el.replaceWith(exCard(e, S.active.exercises.indexOf(e))); return; }
  const wInp = row.querySelector("[data-f=w]"), rInp = row.querySelector("[data-f=reps]");
  const wv = wInp ? (wInp.value !== "" ? parseFloat(wInp.value.replace(",", ".")) : parseFloat(wInp.placeholder)) : 0;
  const rv = rInp.value !== "" ? parseInt(rInp.value) : parseInt(rInp.placeholder);
  if (e.unit === "kg" && !(wv >= 0)) return toast("Введи вес");
  if (!(rv > 0)) return toast(e.unit === "time" ? "Введи секунды" : "Введи повторы");
  const best = bestWeight(e.name, S.active.id);
  s.w = e.unit === "kg" ? wv : 0; s.reps = rv; s.done = true;
  // следующий подход подставляем таким же
  if (e.log[j + 1] && !e.log[j + 1].done) { e.log[j + 1].pw = s.w; e.log[j + 1].pr = s.reps; }
  save();
  if (navigator.vibrate) navigator.vibrate(30);
  if (e.unit === "kg" && best !== null && s.w > best) toast(`🏆 Новый рекорд: ${fmtW(s.w)} кг (было ${fmtW(best)})`, 3000);
  const nextEl = el.nextElementSibling;
  el.replaceWith(exCard(e, S.active.exercises.indexOf(e)));
  const allDone = S.active.exercises.every(x => x.log.every(z => z.done));
  if (allDone) { stopRest(); toast("Все упражнения сделаны! 🔥 Жми «Готово»", 3000); return; }
  const left = e.log.some(z => !z.done);
  startRest(e.rest, left ? e.name : (S.active.exercises.find(x => x.log.some(z => !z.done)) || {}).name);
  if (!left && nextEl && nextEl.classList.contains("ex-card")) setTimeout(() => nextEl.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
}

function tipsSheet(e) {
  const tips = TIPS[e.pattern] || ["Ровная спина, контролируемое движение без рывков", "Опускание 2–3 секунды, полная комфортная амплитуда", "Выдох на усилии"];
  sheet(`<h3>${esc(e.name)}</h3><div class="tag">${esc(e.muscle || "")}</div>
    <ul style="padding-left:20px;line-height:1.55">${tips.map(t => `<li>${esc(t)}</li>`).join("")}</ul>
    ${S.profile.injuries ? `<p class="sub">У тебя отмечено: «${esc(S.profile.injuries)}». Работай в комфортной амплитуде, при боли — прекрати упражнение.</p>` : ""}
    <p class="note">Общие рекомендации, не медицинский совет.</p>
    <div class="btns"><button class="btn ghost" id="c">Понятно</button></div>`, el => $("#c", el).onclick = closeSheet);
}

function swapSheet(e, i, el) {
  const alts = alternatives(e.pattern, e.name, S.profile.equipment);
  if (!alts.length) return toast("Готовых замен нет");
  sheet(`<h3>Заменить «${esc(e.name)}»</h3><div class="sub">Только для этой тренировки</div>
    <div class="btns">${alts.map((a, k) => `<button class="btn ghost" data-k="${k}">${esc(a[0])}</button>`).join("")}</div>`,
    sh => sh.querySelectorAll("[data-k]").forEach(b => b.onclick = () => {
      const [name, unit] = alts[+b.dataset.k];
      if (unit !== e.unit) {
        if (unit === "time") { e.lo = 30; e.hi = 45; } else if (unit === "bw") { e.lo = Math.max(e.lo, 8); e.hi = Math.max(e.hi, 15); } else { e.lo = 8; e.hi = 12; }
      }
      e.name = name; e.unit = unit;
      const sg = suggestion(e, lastSets(name, S.active.id));
      e.log = e.log.map(s => s.done ? s : { w: null, reps: null, done: false, pw: sg.w, pr: sg.r });
      save(); closeSheet(); el.replaceWith(exCard(e, i)); toast("Заменил 🔄");
    }));
}

function addExerciseSheet() {
  const opts = [];
  for (const pat in EX) { const [n, u] = EX[pat][eqIndex(S.profile.equipment)]; if (!opts.some(o => o[0] === n)) opts.push([n, u, pat]); }
  sheet(`<h3>Добавить упражнение</h3><div class="btns">${opts.map((o, k) => `<button class="btn ghost" data-k="${k}">${esc(o[0])} <span class="muted small">· ${esc(MUSCLE[o[2]])}</span></button>`).join("")}</div>`,
    sh => sh.querySelectorAll("[data-k]").forEach(b => b.onclick = () => {
      const [name, unit, pattern] = opts[+b.dataset.k];
      const [sets, lo, hi] = scheme(S.profile.goal, S.profile.experience, "a", unit);
      const e = { name, unit, kind: "a", sets, lo, hi, pattern, muscle: MUSCLE[pattern], rest: 75 };
      const sg = suggestion(e, lastSets(name));
      e.log = Array.from({ length: sets }, () => ({ w: null, reps: null, done: false, pw: sg.w, pr: sg.r }));
      S.active.exercises.push(e); save(); closeSheet(); render();
      setTimeout(() => document.querySelector("#exs").lastElementChild.scrollIntoView({ behavior: "smooth" }), 100);
    }));
}

function finishWorkout() {
  const w = S.active;
  const n = setCount(w);
  if (!n) return confirmSheet("Ни одного подхода не отмечено. Закрыть тренировку без сохранения?", "Закрыть", () => { S.active = null; stopRest(); save(); render(); }, true);
  const undone = w.exercises.reduce((a, e) => a + e.log.filter(s => !s.done).length, 0);
  const go = () => {
    stopRest(); clearInterval(woTick);
    w.finished = Date.now(); delete w.open;
    w.exercises = w.exercises.map(e => Object.assign({}, e, { log: e.log.filter(s => s.done).map(s => ({ w: s.w, reps: s.reps, done: true })) })).filter(e => e.log.length);
    const prs = [];
    for (const e of w.exercises) {
      const top = Math.max(...e.log.map(s => s.w || 0)); const b = bestWeight(e.name, w.id);
      if (top > 0 && b !== null && top > b) prs.push(`${e.name}: ${fmtW(top)} кг (было ${fmtW(b)})`);
    }
    const prevSame = [...doneWorkouts()].reverse().find(x => x.key === w.key);
    S.workouts.push(w); S.active = null; S.profile.rotation = (S.profile.rotation || 0) + 1; save();
    const vol = volume(w), mins = Math.round((w.finished - w.started) / 60000);
    let cmp = "";
    if (prevSame && volume(prevSame) > 0) { const d = (vol - volume(prevSame)) / volume(prevSame) * 100; cmp = `${d >= 0 ? "+" : ""}${d.toFixed(0)}% объёма к прошлой такой же тренировке`; }
    const ws = weekStats();
    tab = "today"; render();
    sheet(`<div style="text-align:center;font-size:48px">💪</div><h3 style="text-align:center">Тренировка завершена!</h3>
      <div class="stats"><div class="stat"><b>${mins}</b><span>минут</span></div><div class="stat"><b>${n}</b><span>подходов</span></div>
      <div class="stat"><b>${fmtW(Math.round(vol))}</b><span>кг объём</span></div><div class="stat"><b>${ws.done}/${ws.plan}</b><span>на этой неделе</span></div></div>
      ${cmp ? `<p class="sub" style="text-align:center">${cmp}</p>` : ""}
      ${prs.length ? `<div class="card"><b>🏆 Новые рекорды</b><br>${prs.map(esc).join("<br>")}</div>` : ""}
      <p class="sub" style="text-align:center">Следующая: ${esc(nextDay().title)}. Теперь восстановление: белок, вода, сон.</p>
      <div class="btns"><button class="btn" id="c">Отлично</button></div>`, el => $("#c", el).onclick = closeSheet);
  };
  if (undone) confirmSheet(`Не отмечено подходов: ${undone}. Завершить тренировку?`, "Завершить", go);
  else go();
}

// ============================================================ таймер отдыха
let rest = null, restTick = null, audioCtx = null;
function beep() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25, 0.5].forEach(t => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(audioCtx.destination);
      g.gain.setValueAtTime(0.25, audioCtx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + t + 0.2);
      o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.21);
    });
  } catch {}
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}
function startRest(sec, nextName) {
  // разблокируем звук на iOS: AudioContext создаётся по нажатию
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch {}
  rest = { end: Date.now() + sec * 1000, total: sec, next: nextName, beeped: false };
  drawRest(); clearInterval(restTick); restTick = setInterval(drawRest, 250);
}
function stopRest() { rest = null; clearInterval(restTick); $("#rest").classList.add("hidden"); }
function drawRest() {
  const el = $("#rest");
  if (!rest) return el.classList.add("hidden");
  const left = Math.round((rest.end - Date.now()) / 1000);
  const over = left <= 0;
  if (over && !rest.beeped) { rest.beeped = true; beep(); }
  if (left < -60) return stopRest();
  el.classList.remove("hidden"); el.classList.toggle("over", over);
  if (!el.dataset.built) {
    el.innerHTML = `<div class="row between"><div><div class="small" id="rl"></div><div class="time" id="rt"></div></div>
      <div class="row"><button class="btn sm ghost" id="rm">−15</button><button class="btn sm ghost" id="rp">+15</button><button class="btn sm ghost" id="rs">✕</button></div></div>
      <div class="bar"><i id="rb"></i></div>`;
    el.dataset.built = 1;
    $("#rm").onclick = () => { rest.end -= 15000; rest.total = Math.max(15, rest.total - 15); drawRest(); };
    $("#rp").onclick = () => { rest.end += 15000; rest.total += 15; drawRest(); };
    $("#rs").onclick = stopRest;
  }
  $("#rl").textContent = over ? `Отдых закончился — ${rest.next || "следующий подход"}` : `Отдых · дальше: ${rest.next || ""}`;
  $("#rt").textContent = over ? "Пора! 💪" : mmss(left);
  $("#rb").style.width = `${Math.max(0, Math.min(100, (1 - left / rest.total) * 100))}%`;
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) drawRest(); });

// ============================================================ история
function renderHistory(app) {
  const ws = [...doneWorkouts()].reverse();
  const pl = n => n % 10 === 1 && n % 100 !== 11 ? "тренировка" : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? "тренировки" : "тренировок";
  app.innerHTML = `<h1>История</h1><div class="sub">${ws.length} ${pl(ws.length)}</div>` + (ws.length ? ws.map(w => `
    <div class="card" data-id="${w.id}"><div class="row between"><div><b>${esc(w.title)}</b><div class="sub">${longDate(w.date)} · ${Math.round((w.finished - w.started) / 60000)} мин</div></div>
    <div style="text-align:right"><b>${fmtW(Math.round(volume(w)))}</b> <span class="sub">кг</span><div class="sub">${setCount(w)} подх.</div></div></div>
    <div class="sub" style="margin-top:8px">${w.exercises.map(e => esc(e.name)).join(" · ")}</div></div>`).join("")
    : `<div class="card sub">Пока пусто. Первая тренировка появится здесь после «Готово».</div>`);
  app.querySelectorAll("[data-id]").forEach(c => c.onclick = () => workoutSheet(S.workouts.find(w => w.id === +c.dataset.id)));
}
function workoutSheet(w) {
  sheet(`<h3>${esc(w.title)}</h3><div class="sub">${longDate(w.date)} · ${Math.round((w.finished - w.started) / 60000)} мин · ${fmtW(Math.round(volume(w)))} кг</div>
    ${w.exercises.map(e => `<div class="card" style="background:var(--card2)"><b>${esc(e.name)}</b><div class="sub">${e.log.map(s => e.unit === "kg" ? `${fmtW(s.w)}×${s.reps}` : s.reps + (e.unit === "time" ? " сек" : "")).join(", ")}</div></div>`).join("")}
    <div class="btns"><button class="btn ghost" id="c">Закрыть</button><button class="btn danger" id="d">Удалить тренировку</button></div>`, el => {
    $("#c", el).onclick = closeSheet;
    $("#d", el).onclick = () => confirmSheet("Удалить эту тренировку из истории?", "Удалить", () => { S.workouts = S.workouts.filter(x => x.id !== w.id); save(); render(); }, true);
  });
}

// ============================================================ прогресс
function lineChart(pts, unit) {
  if (pts.length < 2) return `<div class="sub" style="padding:20px 0;text-align:center">Нужно хотя бы 2 записи для графика</div>`;
  const W = 340, H = 170, L = 34, R = 10, T = 12, B = 22;
  const ys = pts.map(p => p.y); let lo = Math.min(...ys), hi = Math.max(...ys);
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad_ = (hi - lo) * 0.15; lo -= pad_; hi += pad_;
  const x = i => L + (W - L - R) * i / (pts.length - 1), y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const path = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join("");
  const area = `${path}L${x(pts.length - 1)},${H - B}L${x(0)},${H - B}Z`;
  const grid = [lo + pad_, (lo + hi) / 2, hi - pad_].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#2a2f37"/><text x="${L - 4}" y="${y(v) + 3}" text-anchor="end">${fmtW(Math.round(v * 10) / 10)}</text>`).join("");
  const lbls = [0, pts.length - 1].map(i => `<text x="${x(i)}" y="${H - 6}" text-anchor="${i ? "end" : "start"}">${pts[i].x}</text>`).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${grid}
    <path d="${area}" fill="rgba(198,255,61,.12)"/><path d="${path}" fill="none" stroke="#c6ff3d" stroke-width="2.5" stroke-linejoin="round"/>
    ${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.y)}" r="3" fill="#c6ff3d"/>`).join("")}${lbls}</svg>`;
}
let progEx = null;
function renderProgress(app) {
  const ws = weekStats(), dw = doneWorkouts();
  const since = Date.now() - 30 * 864e5;
  const m30 = dw.filter(w => w.finished > since);
  const names = {};
  for (const w of dw) for (const e of w.exercises) if (e.unit === "kg") names[e.name] = (names[e.name] || 0) + 1;
  const exNames = Object.keys(names).sort((a, b) => names[b] - names[a]);
  if (!progEx || !names[progEx]) progEx = exNames[0];
  let exChart = "", prs = "";
  if (progEx) {
    const pts = [];
    for (const w of dw) { const e = w.exercises.find(x => x.name === progEx); if (e) pts.push({ x: ddmm(w.date), y: Math.max(...e.log.map(s => e1rm(s.w, s.reps))) }); }
    exChart = `<select class="pick" id="exsel">${exNames.map(n => `<option ${n === progEx ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
      <div class="sub" style="margin:8px 0">Расчётный максимум на 1 раз, кг (только для сравнения)</div>${lineChart(pts.slice(-20))}`;
    prs = exNames.slice(0, 8).map(n => `<div class="list-item"><span>${esc(n)}</span><span class="v"><b style="color:var(--text)">${fmtW(bestWeight(n))} кг</b></span></div>`).join("");
  }
  const bodyPts = S.body.filter(b => b.weight).map(b => ({ x: ddmm(b.date), y: b.weight }));
  const lastBody = S.body[S.body.length - 1];
  app.innerHTML = `<h1>Прогресс</h1>
    <div class="stats" style="margin-top:14px">
      <div class="stat"><b>${ws.done}/${ws.plan}</b><span>эта неделя</span></div><div class="stat"><b>${ws.streak} 🔥</b><span>недель подряд</span></div>
      <div class="stat"><b>${m30.length}</b><span>тренировок за 30 дней</span></div><div class="stat"><b>${fmtW(Math.round(m30.reduce((a, w) => a + volume(w), 0) / 1000 * 10) / 10)} т</b><span>объём за 30 дней</span></div></div>
    <h2>Силовые</h2><div class="card">${exChart || '<div class="sub">Появится после первой тренировки с весами</div>'}</div>
    ${prs ? `<h2>Рекорды веса</h2><div class="card">${prs}</div>` : ""}
    <h2>Тело</h2><div class="card"><div class="row between"><div><b>${lastBody && lastBody.weight ? fmtW(lastBody.weight) + " кг" : "—"}</b>
      <div class="sub">${lastBody ? "замер " + longDate(lastBody.date) : "нет замеров"}${lastBody && lastBody.body_fat ? ` · жир ${fmtW(lastBody.body_fat)}%` : ""}${lastBody && lastBody.muscle ? ` · мышцы ${fmtW(lastBody.muscle)} кг` : ""}</div></div>
      <button class="btn sm" id="addb">+ Замер</button></div>${lineChart(bodyPts.slice(-30))}</div>`;
  $("#exsel") && ($("#exsel").onchange = e => { progEx = e.target.value; render(); });
  $("#addb").onclick = bodySheet;
}

function addBody(rec) {
  const date = rec.date || todayIso();
  const old = S.body.find(b => b.date === date);
  if (old) Object.assign(old, rec); else S.body.push(Object.assign({ date }, rec));
  S.body.sort((a, b) => a.date.localeCompare(b.date));
}
function bodySheet() {
  const f = [["weight", "Вес, кг"], ["body_fat", "Жир, %"], ["muscle", "Мышечная масса, кг"], ["waist", "Талия, см"], ["visceral", "Висцеральный жир"], ["bmr", "Базовый обмен, ккал"]];
  sheet(`<h3>Замер тела</h3><div class="sub">Заполни что знаешь, можно с анализа InBody или умных весов</div>
    ${f.map(([k, l]) => `<div class="field"><label>${l}</label><input type="number" inputmode="decimal" id="b_${k}"></div>`).join("")}
    <div class="btns"><button class="btn" id="s">Сохранить</button><button class="btn ghost" id="c">Отмена</button></div>`, el => {
    $("#c", el).onclick = closeSheet;
    $("#s", el).onclick = () => {
      const rec = {};
      for (const [k] of f) { const v = parseFloat(($("#b_" + k, el).value || "").replace(",", ".")); if (v > 0) rec[k] = v; }
      if (!Object.keys(rec).length) return toast("Заполни хотя бы одно поле");
      addBody(rec);
      if (rec.weight) S.profile.weight = rec.weight;
      if (rec.body_fat) S.profile.body_fat = rec.body_fat;
      save(); closeSheet(); render(); toast("Замер сохранён ✅");
    };
  });
}

// ============================================================ профиль
function renderProfile(app) {
  const p = S.profile;
  const v = (x, s = "") => x || x === 0 ? esc(x) + s : "—";
  const rows = [
    ["name", "Имя", v(p.name)], ["age", "Возраст", v(p.age)], ["sex", "Пол", p.sex === "m" ? "Мужской" : p.sex === "f" ? "Женский" : "—"],
    ["height", "Рост", v(p.height, " см")], ["weight", "Вес", v(p.weight && fmtW(p.weight), " кг")], ["body_fat", "Жир", v(p.body_fat && fmtW(p.body_fat), "%")],
    ["goal", "Цель", esc(GOALS[p.goal] || "—")], ["experience", "Опыт", esc(LEVELS[p.experience] || "—")], ["equipment", "Где", esc(EQUIP[p.equipment] || "—")],
    ["injuries", "Травмы", v(p.injuries) === "—" ? "нет" : v(p.injuries)],
  ];
  const td = trainDays();
  app.innerHTML = `<h1>Профиль</h1>
    <div class="card">${rows.map(([k, l, val]) => `<div class="list-item" data-k="${k}"><span>${l}</span><span class="v">${val} ›</span></div>`).join("")}</div>
    <h2>График</h2><div class="card"><div class="sub" style="margin-bottom:10px">Дни тренировок</div>
      <div class="chips">${WD.map((d, i) => `<button class="chip ${td.includes(i) ? "on" : ""}" data-d="${i}">${d}</button>`).join("")}</div>
      <div class="sub" style="margin:16px 0 10px">Схема</div>
      <div class="chips">${Object.entries(SPLITS).map(([k, l]) => `<button class="chip ${(p.split || "auto") === k ? "on" : ""}" data-s="${k}">${l}</button>`).join("")}</div>
      <div class="sub" style="margin-top:12px">По кругу: ${prog().map(k => DAYS[k][0]).join(" → ")}. Следующая: <b style="color:var(--text)">${esc(nextDay().title)}</b></div>
      <div class="sub" style="margin-top:6px">При 2–3 днях лучше «всё тело»: каждая мышца работает 2–3 раза в неделю.</div></div>
    <h2>Данные</h2><div class="card">
      <div class="list-item" id="exp"><span>Сохранить резервную копию</span><span class="v">›</span></div>
      <div class="list-item" id="imp"><span>Восстановить из копии</span><span class="v">›</span></div>
      <div class="list-item" id="rst"><span style="color:var(--danger)">Стереть все данные</span><span class="v">›</span></div></div>
    <p class="note">Данные хранятся только на этом телефоне. Время от времени сохраняй резервную копию.<br><br>
    ℹ️ Приложение даёт общие рекомендации по тренировкам, это не медицинский совет. Если что-то болит или есть проблемы со здоровьем — посоветуйся с врачом.</p>
    <input type="file" id="impf" accept="application/json,.json" class="hidden">`;
  app.querySelectorAll("[data-k]").forEach(r => r.onclick = () => editField(r.dataset.k));
  app.querySelectorAll("[data-d]").forEach(b => b.onclick = () => {
    const d = +b.dataset.d; let s = new Set(trainDays()); s.has(d) ? s.delete(d) : s.add(d);
    if (!s.size) return toast("Нужен хотя бы один день");
    p.train_days = [...s].sort(); p.days = s.size; save(); render();
  });
  app.querySelectorAll("[data-s]").forEach(b => b.onclick = () => { p.split = b.dataset.s; p.rotation = 0; save(); render(); toast("Схема изменена"); });
  $("#exp").onclick = exportData;
  $("#imp").onclick = () => $("#impf").click();
  $("#impf").onchange = importData;
  $("#rst").onclick = () => confirmSheet("Стереть профиль, тренировки и замеры? Это нельзя отменить.", "Стереть всё", () => { S = blank(); save(); render(); }, true);
}

function editField(k) {
  const p = S.profile;
  const st = STEPS.find(s => s.k === k) || { k, q: "Имя", type: "text", ph: "Как к тебе обращаться" };
  if (st.opts) {
    return sheet(`<h3>${esc(st.q)}</h3><div class="btns">${Object.entries(st.opts).map(([kk, l]) => `<button class="btn ${String(p[k]) === kk ? "" : "ghost"}" data-v="${kk}">${esc(l)}</button>`).join("")}</div>`,
      el => el.querySelectorAll("[data-v]").forEach(b => b.onclick = () => { p[k] = b.dataset.v; save(); closeSheet(); render(); }));
  }
  sheet(`<h3>${esc(st.q)}</h3><div class="field"><input id="fv" ${st.type === "num" ? 'type="number" inputmode="decimal"' : 'type="text"'} value="${esc(p[k] ?? "")}" placeholder="${esc(st.ph || "")}"></div>
    <div class="btns"><button class="btn" id="s">Сохранить</button><button class="btn ghost" id="c">Отмена</button></div>`, el => {
    const inp = $("#fv", el); setTimeout(() => inp.focus(), 50);
    $("#c", el).onclick = closeSheet;
    $("#s", el).onclick = () => {
      let val = inp.value.trim();
      if (st.type === "num" && val !== "") {
        val = parseFloat(val.replace(",", "."));
        if (!(val >= st.min && val <= st.max)) return toast(`Число от ${st.min} до ${st.max}`);
      }
      p[k] = val === "" ? (st.type === "num" ? null : "") : val;
      if (k === "weight" && val) addBody({ weight: val });
      if (k === "body_fat" && val) addBody({ body_fat: val });
      save(); closeSheet(); render();
    };
  });
}

function exportData() {
  const blob = new Blob([JSON.stringify(S, null, 1)], { type: "application/json" });
  const file = new File([blob], `trener-${todayIso()}.json`, { type: "application/json" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file], title: "Резервная копия Тренера" }).catch(() => {});
  } else {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  }
}
function importData(ev) {
  const f = ev.target.files[0]; if (!f) return;
  f.text().then(t => {
    const d = JSON.parse(t);
    if (!d || !Array.isArray(d.workouts)) throw new Error("bad");
    confirmSheet(`Восстановить копию? Тренировок в ней: ${d.workouts.length}. Текущие данные заменятся.`, "Восстановить", () => {
      S = Object.assign(blank(), d); save(); render(); toast("Восстановлено ✅");
    });
  }).catch(() => toast("Это не похоже на копию Тренера"));
}

// ============================================================ старт
render();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
