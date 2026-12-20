const renderGram = () => import('./gram.js').then((g) => g.renderGram());
import { $, armDelete, copyText, randomKey, today } from './util.js';
import { api, configured } from './api.js';
import { state, load, seedIfNeeded, flush, hasDirty, setSyncHandler, activeCards, doneCards, clearSnap, persistNow } from './store.js';
import { initBackup, bindBackup } from './backup.js';
import { getPrefs, setPref, clearPrefs } from './prefs.js';
import { mountPush } from './push.js';
import { initLearn, bindLearn, buildQueue, restoreSession, refreshIfWordsChanged, renderLearn, renderControls, renderHeader, setWordsChanged } from './learn.js';
import { initLists, bindLists, renderWords, renderLearned, setAddOpen } from './lists.js';
import { bindAccess, renderAccess, linkFor, bindTheme } from './access.js';
import { initTeacher, bindTeacher, renderTeacher } from './teacher.js';
import { retagOld } from './retag.js';
import { bindVex } from './vex.js';
import { renderStats, bindStats } from './stats.js';

const KEY_STORE = 'slovnychok.k';
const KEY_RE = /^[A-Za-z0-9_-]{32,128}$/;
const TABS = { learn: 'tabLearn', words: 'tabWords', learned: 'tabLearned', stats: 'tabStats', access: 'tabAccess' };
let tab = 'learn';
let sec = 'dict';
let bound = false;
let curKey = null;
let hiddenAt = 0;
let lastDay = today();
let resuming = false;
let pushUi = null;
let swReg = null;
const AWAY_MS = 5 * 60 * 1000;

const views = ['setup', 'hello', 'fatal', 'main'];
function showView(name) {
  views.forEach((v) => { $(v).hidden = v !== name; });
}

function readKey() {
  const m = location.hash.match(/^#k=([A-Za-z0-9_-]{32,128})$/);
  if (m) return m[1];
  try {
    const v = localStorage.getItem(KEY_STORE);
    if (v && KEY_RE.test(v)) return v;
  } catch (e) { }
  return null;
}

function rememberKey(k) {
  try { localStorage.setItem(KEY_STORE, k); } catch (e) { }
  try { history.replaceState(null, '', location.pathname + location.search + '#k=' + k); } catch (e) { }
}

function forgetKey() {
  try { localStorage.removeItem(KEY_STORE); } catch (e) { }
  clearSnap();
  clearPrefs();
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { }
}

async function signOut() {
  try { await flush(); } catch (e) { }
  forgetKey();
  location.reload();
}

function setSync(kind) {
  const student = state.role === 's';
  const t = {
    loading: 'Завантажую…',
    saving: 'Зберігаю…',
    saved: student ? 'Прогрес зберігається.' : 'Слова, які ти додаєш, зберігаються одразу.',
    error: 'Не вдалося зберегти. Спробую ще раз за кілька секунд.',
    offline: student ? 'Офлайн. Прогрес збережеться, щойно з\'явиться інтернет.' : 'Офлайн. Показано останні збережені дані.'
  };
  $('sync').textContent = t[kind] || '';
}

function renderTabs() {
  $('tabWords').setAttribute('aria-label', 'Слова: ' + activeCards().length);
  $('tabLearned').setAttribute('aria-label', 'Вивчені: ' + doneCards().length);
}

function setSec(name) {
  sec = name === 'gram' ? 'gram' : 'dict';
  setPref('sec', sec);
  $('secDict').setAttribute('aria-selected', String(sec === 'dict'));
  $('secGram').setAttribute('aria-selected', String(sec === 'gram'));
  document.querySelector('#studentApp .tabs').hidden = sec === 'gram';
  document.body.classList.toggle('has-nav', sec === 'dict');
  if (sec === 'gram') {
    Object.keys(TABS).forEach((n) => { $(n).hidden = true; });
    $('gram').hidden = false;
    renderGram();
  } else {
    $('gram').hidden = true;
    setTab(tab);
  }
}

function setTab(name) {
  tab = name;
  setPref('tab', name);
  if (sec === 'gram') {
    renderGram();
    return;
  }
  Object.keys(TABS).forEach((n) => {
    $(n).hidden = n !== name;
    $(TABS[n]).setAttribute('aria-selected', String(n === name));
  });
  if (name === 'learn') {
    renderControls();
    refreshIfWordsChanged();
    renderLearn(true);
  } else if (name === 'words') renderWords();
  else if (name === 'learned') renderLearned();
  else if (name === 'stats') renderStats();
  else {
    renderAccess();
    if (pushUi) pushUi.refresh();
  }
}

function bindStudent() {
  if (bound) return;
  bound = true;
  initLearn({ onChange: renderTabs, goWords: () => { setTab('words'); setAddOpen(true); }, showLearn: () => setTab('learn') }, () => tab === 'learn' && state.role === 's');
  initLists({ onChange: renderTabs, setSync: setSync });
  Object.keys(TABS).forEach((n) => $(TABS[n]).addEventListener('click', () => setTab(n)));
  $('secDict').addEventListener('click', () => { if (sec !== 'dict') { setSec('dict'); window.scrollTo(0, 0); } });
  $('secGram').addEventListener('click', () => { if (sec !== 'gram') { setSec('gram'); window.scrollTo(0, 0); } });
  bindLearn();
  bindVex();
  bindLists();
  bindStats();
  bindAccess();
  initBackup({ onDone: () => { setWordsChanged(); renderTabs(); } });
  bindBackup();
  pushUi = mountPush($('pushBox'), 's');
  armDelete($('forget'), 'Вийти на цьому пристрої', signOut);
}

function loadFailed(e) {
  if (e.code === 'invalid_key') {
    showView('fatal');
    return;
  }
  showView('main');
  $('content').hidden = true;
  $('loadErr').hidden = false;
  $('loadErrText').textContent = e.code === 'not_installed'
    ? 'База ще не налаштована: не знайдено функції. Виконай supabase/schema.sql у SQL Editor.'
    : 'Не вдалося завантажити дані. Перевір з\'єднання та спробуй ще раз.';
  setSync('error');
}

async function startApp(key) {
  curKey = key;
  showView('main');
  $('content').hidden = true;
  $('loadErr').hidden = true;
  $('sync').textContent = 'Завантажую…';
  try {
    await load(key);
    await seedIfNeeded();
  } catch (e) {
    loadFailed(e);
    return;
  }
  rememberKey(key);
  $('content').hidden = false;
  const student = state.role === 's';
  $('studentApp').hidden = !student;
  $('teacherApp').hidden = student;
  $('meters').hidden = !student;
  $('subtitle').textContent = student ? '' : 'Режим вчителя';
  document.body.classList.toggle('has-nav', student);
  if (student) {
    bindStudent();
    if (!restoreSession()) buildQueue();
    renderControls();
    renderHeader();
    const saved = getPrefs().tab;
    tab = TABS[saved] ? saved : 'learn';
    setSec(getPrefs().sec);
    setSync(state.offline ? 'offline' : hasDirty() ? 'saving' : 'saved');
    retagOld(() => {
      setWordsChanged();
      renderControls();
      setTab(tab);
    });
  } else {
    if (!$('tRefresh').dataset.bound) {
      $('tRefresh').dataset.bound = '1';
      initTeacher({ setSync: setSync });
      bindTeacher();
      armDelete($('tForget'), 'Вийти на цьому пристрої', signOut);
      mountPush($('tPushBox'), 't');
    }
    renderHeader();
    renderTeacher();
    setSync(state.offline ? 'offline' : 'saved');
  }
}

async function resume(force) {
  if (resuming || !state.key || $('content').hidden) return;
  const newDay = today() !== lastDay;
  const away = hiddenAt > 0 && Date.now() - hiddenAt > AWAY_MS;
  if (!force && !newDay && !away) return;
  if (document.querySelector('form.edit')) return;
  resuming = true;
  const dayChanged = today() !== lastDay;
  const sigBefore = cardsSig();
  lastDay = today();
  try {
    if (hasDirty()) await flush();
    if (!hasDirty()) await load(state.key);
  } catch (e) { }
  resuming = false;
  setSync(state.offline ? 'offline' : hasDirty() ? 'saving' : 'saved');
  if (state.role === 's') {
    if (dayChanged || sigBefore !== cardsSig()) setWordsChanged();
    renderTabs();
    setTab(tab);
  } else {
    renderHeader();
    renderTeacher();
  }
}

function cardsSig() {
  return state.cards.map((c) => [c.id, c.en, c.uk, c.done ? 1 : 0, (c.tags || []).join(',')].join('|')).join('\n');
}

function bindHello() {
  $('helloForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('helloStart');
    const msg = $('helloMsg');
    btn.disabled = true;
    msg.textContent = 'Створюю…';
    try {
      const sk = randomKey();
      const tk = randomKey();
      await api.createSpace(sk, tk, $('helloCode').value, { tkey: tk });
      rememberKey(sk);
      curKey = sk;
      $('helloLink').textContent = linkFor(sk);
      $('helloStartBox').hidden = true;
      $('helloOpenBox').hidden = true;
      $('helloSaved').hidden = false;
    } catch (e) {
      msg.textContent = e.code === 'closed'
        ? 'Невірний код створення, або створення нових словників закрите.'
        : e.code === 'not_installed'
          ? 'База ще не налаштована: виконай supabase/schema.sql у SQL Editor.'
          : 'Не вдалося створити. Перевір з\'єднання та спробуй ще раз.';
      btn.disabled = false;
    }
  });
  $('helloCopy').addEventListener('click', async () => {
    const ok = await copyText(linkFor(curKey), $('helloLink'));
    $('helloCopyMsg').textContent = ok ? 'Скопійовано.' : 'Посилання виділено, скопіюй його вручну.';
  });
  $('helloGo').addEventListener('click', () => startApp(curKey));
  $('helloOpen').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('helloLinkIn').value.trim();
    const m = v.match(/#k=([A-Za-z0-9_-]{32,128})\s*$/) || v.match(/^([A-Za-z0-9_-]{32,128})$/);
    if (!m) {
      $('helloOpenMsg').textContent = 'Не бачу ключа в цьому посиланні. Скопіюй посилання повністю.';
      return;
    }
    startApp(m[1]);
  });
}

function boot() {
  if (!configured) {
    showView('setup');
    return;
  }
  setSyncHandler(setSync);
  bindTheme();
  bindHello();
  $('loadRetry').addEventListener('click', () => startApp(curKey));
  $('fatalForget').addEventListener('click', () => { forgetKey(); location.reload(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      if (hasDirty()) flush();
    } else {
      if (swReg) swReg.update().catch(() => { });
      resume();
      hiddenAt = 0;
    }
  });
  window.addEventListener('pagehide', () => {
    persistNow();
    if (hasDirty()) flush();
  });
  window.addEventListener('online', async () => {
    if (hasDirty()) await flush();
    if (state.offline) resume(true);
  });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    let had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').then((r) => { swReg = r; }).catch(() => { });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (had) $('updateBar').hidden = false;
      had = true;
    });
    $('updateBar').addEventListener('click', () => location.reload());
  }
  const key = readKey();
  if (key) startApp(key);
  else showView('hello');
}

function bindStickyBars() {
  let queued = false;
  const update = () => {
    queued = false;
    document.querySelectorAll('.gqhead, .gback').forEach((n) => {
      if (n.parentElement && n.parentElement.classList.contains('gqhead')) return;
      const top = parseFloat(getComputedStyle(n).top) || 0;
      n.classList.toggle('stuck', window.scrollY > 0 && n.getBoundingClientRect().top <= top + 0.5);
    });
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  window.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('resize', queue);
  new MutationObserver(queue).observe(document.body, { childList: true, subtree: true });
}

bindStickyBars();

function fitCards() {
  document.querySelectorAll('#stage .wrap').forEach((w) => {
    w.style.setProperty('--fit', '1');
    let f = 1;
    while (w.scrollHeight > w.clientHeight + 1 && f > 0.6) {
      f -= 0.05;
      w.style.setProperty('--fit', f.toFixed(2));
    }
  });
}

function bindFit() {
  const stage = document.getElementById('stage');
  if (!stage) return;
  let raf = 0;
  const run = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(fitCards);
  };
  new MutationObserver(run).observe(stage, { childList: true, subtree: true, characterData: true });
  window.addEventListener('resize', run);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(run);
  run();
}

bindFit();
boot();
