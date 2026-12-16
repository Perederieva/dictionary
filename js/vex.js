import { $, el, today, shuffle, plural } from './util.js';
import { state, setGramAi, activeCards } from './store.js';
import { aiExercise, aiExplain, aiMessage, withRetry } from './ai.js';
import { startReview, renderReview, leaveReview } from './review.js';
import { gramCheck } from './gram.js';
import { isLeech, rateByExercise } from './learn.js';

const PREFIX = 'vx-';
const MAX_WORDS = 12;
const MIN_WORDS = 3;
const KINDS = [
  { id: 'gap', t: 'Текст із пропусками', s: 'Коротка історія, у якій треба вписати твої слова' },
  { id: 'bank', t: 'Текст зі списком слів', s: 'Історія з пропусками, слова з готового списку треба розкласти по тексту' },
  { id: 'match', t: 'Поєднай половинки', s: 'Речення розрізані навпіл, поєднай початок із закінченням' },
  { id: 'mix', t: 'Вибір', s: 'Речення з пропуском і чотирма варіантами' }
];
const KIND_NAME = { gap: 'Текст', bank: 'Список слів', match: 'Пари', mix: 'Вибір' };

let screen = 'list';
let cr = null;
let ctrl = null;
let msg = '';
let playId = '';

const lib = () => Object.keys(state.gramAi || {}).filter((k) => k.indexOf(PREFIX) === 0 && Array.isArray(state.gramAi[k]) && state.gramAi[k][0] && Array.isArray(state.gramAi[k][0].parts)).map((k) => state.gramAi[k][0]).sort((a, b) => String(b.created || '').localeCompare(String(a.created || '')));

const byId = (id) => lib().find((x) => x.id === id);

function newCreate() {
  const tags = {};
  activeCards().forEach((c) => c.tags.forEach((t) => { tags[t] = (tags[t] || 0) + 1; }));
  const list = Object.keys(tags).sort((a, b) => tags[b] - tags[a]);
  cr = { src: list.length ? 'tag' : 'recent', tag: list[0] || '', tags: list, tagCount: tags, sel: new Set(), kind: 'gap', q: '' };
  pick(true);
}

function candidates() {
  const all = activeCards();
  let list;
  if (cr.src === 'tag') list = all.filter((c) => c.tags.indexOf(cr.tag) !== -1);
  else if (cr.src === 'hard') list = all.filter((c) => isLeech(c) || (c.lapses || 0) >= 2).sort((a, b) => (b.lapses || 0) - (a.lapses || 0));
  else if (cr.src === 'recent') list = all.slice().sort((a, b) => String(b.t || '').localeCompare(String(a.t || '')));
  else {
    const q = cr.q.trim().toLowerCase();
    list = all.filter((c) => !q || c.en.toLowerCase().indexOf(q) !== -1 || c.uk.toLowerCase().indexOf(q) !== -1);
  }
  return list.slice(0, 80);
}

function pick(reset) {
  if (reset) {
    cr.sel = new Set();
  }
}

function hasEntry(text, en) {
  const low = String(text).toLowerCase();
  const alts = String(en).toLowerCase().replace(/\([^)]*\)/g, ' ').split('/');
  return alts.some((alt) => {
    const toks = alt.split(/[^a-z']+/).filter((t) => t.length >= 3 && !['sth', 'sb', 'smb', 'swh', 'one', 'doing', 'the', 'and'].includes(t));
    if (!toks.length) return true;
    return toks.every((t) => low.indexOf(t.slice(0, Math.max(3, t.length - 2))) !== -1);
  });
}

function toExercise(kind, data, cards) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const cid = (wi) => (cards[wi] ? cards[wi].id : '');
  let part;
  if (kind === 'gap' || kind === 'bank') {
    part = { k: 'gap', bank: kind === 'bank', title: kind === 'bank' ? 'Встав слова зі списку у відповідні пропуски' : 'Встав пропущені слова. У дужках підказка українською', text: data.text, gaps: data.gaps.map((g) => ({ a: g.a, h: g.h, c: cid(g.wi) })) };
  } else if (kind === 'match') {
    const ok = data.pairs.filter((x) => cards[x.wi] && hasEntry(x.left + ' ' + x.right, cards[x.wi].en));
    if (ok.length < 3) throw Object.assign(new Error('bad_ex'), { code: 'provider' });
    data = Object.assign({}, data, { pairs: ok });
    const right = data.pairs.map((x) => x.right).concat(data.extra || []);
    part = { k: 'match', title: 'Поєднай початок речення із закінченням', left: data.pairs.map((x) => x.left), right: right, ans: data.pairs.map((x, i) => i), cs: data.pairs.map((x) => cid(x.wi)) };
  } else {
    part = { k: 'mix', title: 'Обери правильний варіант', items: data.items.map((x) => ({ s: x.s, o: x.o, w: x.w, c: cid(x.wi) })) };
  }
  const used = Array.from(new Set(cards.map((c) => c.id)));
  return { id: id, kind: kind, title: data.title || KIND_NAME[kind], created: new Date().toISOString(), words: cards.map((c) => c.en), cards: used, parts: [part], n: 0, best: 0, last: 0 };
}

function helpers() {
  return {
    el: el,
    shuffle: shuffle,
    gramCheck: gramCheck,
    message: aiMessage,
    groupName: (g) => g,
    explain: (info) => withRetry((sg) => aiExplain({ en: String(info.shown).slice(0, 200), uk: '', ex: '' }, { expected: info.expected, answer: info.answer, shown: info.shown }, sg), null, null)
  };
}

function play(id) {
  const ex = byId(id);
  if (!ex) return;
  playId = id;
  startReview({ id: ex.id, t: ex.title, parts: ex.parts }, helpers());
  screen = 'play';
  paint();
  window.scrollTo(0, 0);
}

function hooks() {
  return {
    exitText: '← Мої вправи',
    backText: 'До вправ',
    exit: () => { leaveReview(); screen = 'list'; paint(); window.scrollTo(0, 0); },
    again: () => play(playId),
    done: (pct, out) => {
      const ex = byId(playId);
      if (ex) {
        ex.n = (ex.n || 0) + 1;
        ex.last = pct;
        ex.best = Math.max(ex.best || 0, pct);
        ex.at = today();
        setGramAi(PREFIX + ex.id, [ex]).catch(() => {});
      }
      rateByExercise(out || []);
    }
  };
}

function headBar() {
  const close = el('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Закрити вправи' }, el('span', { text: '✕' }));
  close.addEventListener('click', closeVex);
  return el('div', { class: 'story-head' }, el('h3', { text: 'Мої вправи' }), close);
}

function listScreen() {
  const items = lib();
  const kids = [];
  const add = el('button', { type: 'button', class: 'btn primary vex-new', text: '+ Створити вправу' });
  add.addEventListener('click', () => { newCreate(); msg = ''; screen = 'create'; paint(); });
  kids.push(add);
  if (!items.length) kids.push(el('p', { class: 'note', text: 'Тут будуть вправи, які ШІ складе з твоїх слів. Обери слова або тему, тип вправи й натисни «Згенерувати». Згенеровані вправи зберігаються, їх можна проходити знову.' }));
  items.forEach((ex) => {
    const go = el('button', { type: 'button', class: 'btn sm soft', text: 'Пройти' });
    go.addEventListener('click', () => play(ex.id));
    const del = el('button', { type: 'button', class: 'act gdrop', text: 'Видалити' });
    let armed = false;
    del.addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        del.textContent = 'Точно видалити?';
        setTimeout(() => { armed = false; del.textContent = 'Видалити'; }, 3500);
        return;
      }
      await setGramAi(PREFIX + ex.id, []).catch(() => {});
      paint();
    });
    kids.push(el('div', { class: 'box vex-item' },
      el('p', { class: 'vex-t', lang: 'en', text: ex.title }),
      el('p', { class: 'gs', text: KIND_NAME[ex.kind] + ' · ' + ex.words.length + ' ' + plural(ex.words.length, 'слово', 'слова', 'слів') + (ex.n ? ' · найкраще ' + ex.best + '%, пройдено ' + ex.n : '') }),
      el('p', { class: 'vex-w', lang: 'en', text: ex.words.join(', ') }),
      el('div', { class: 'vex-acts' }, go, del)
    ));
  });
  return kids;
}

function createScreen() {
  const kids = [];
  const back = el('button', { type: 'button', class: 'act gback', text: '← Мої вправи' });
  back.addEventListener('click', () => { if (ctrl) ctrl.abort(); screen = 'list'; paint(); });
  kids.push(back);

  kids.push(el('h4', { class: 'vex-h', text: '1. Які слова' }));
  const src = el('select', { class: 'vex-sel', 'aria-label': 'Звідки взяти слова' },
    cr.tags.length ? el('option', { value: 'tag', text: 'За темою' }) : null,
    el('option', { value: 'recent', text: 'Останні додані' }),
    el('option', { value: 'hard', text: 'Складні слова' }),
    el('option', { value: 'manual', text: 'Вибрати вручну' })
  );
  src.value = cr.src;
  src.addEventListener('change', () => { cr.src = src.value; pick(true); paint(); });
  kids.push(src);
  if (cr.src === 'tag') {
    const tag = el('select', { class: 'vex-sel', 'aria-label': 'Тема' }, cr.tags.map((t) => el('option', { value: t, text: t + ' (' + cr.tagCount[t] + ')' })));
    tag.value = cr.tag;
    tag.addEventListener('change', () => { cr.tag = tag.value; pick(true); paint(); });
    kids.push(tag);
  }
  if (cr.src === 'manual') {
    const q = el('input', { type: 'search', class: 'vex-q', placeholder: 'Пошук слова', value: cr.q, autocapitalize: 'off', autocomplete: 'off' });
    q.addEventListener('input', () => { cr.q = q.value; fillList(); });
    kids.push(q);
  }
  const listBox = el('div', { class: 'vex-list', role: 'group', 'aria-label': 'Слова' });
  const count = el('p', { class: 'note vex-count' });
  const fillList = () => {
    const cs = candidates();
    listBox.replaceChildren(...(cs.length ? cs.map((c) => {
      const cb = el('input', { type: 'checkbox' });
      cb.checked = cr.sel.has(c.id);
      cb.disabled = !cb.checked && cr.sel.size >= MAX_WORDS;
      cb.addEventListener('change', () => {
        if (cb.checked) cr.sel.add(c.id);
        else cr.sel.delete(c.id);
        fillList();
        refresh();
      });
      return el('label', { class: 'vex-row' }, cb, el('span', { class: 'vex-en', lang: 'en', text: c.en }), el('span', { class: 'vex-uk', text: c.uk }));
    }) : [el('p', { class: 'note', text: 'Немає слів за цим вибором.' })]));
    refresh();
  };
  kids.push(listBox, count);

  kids.push(el('h4', { class: 'vex-h', text: '2. Тип вправи' }));
  kids.push(el('div', { class: 'vex-kinds', role: 'radiogroup', 'aria-label': 'Тип вправи' }, KINDS.map((k) => {
    const r = el('input', { type: 'radio', name: 'vexKind', value: k.id });
    r.checked = cr.kind === k.id;
    r.addEventListener('change', () => { cr.kind = k.id; });
    return el('label', { class: 'vex-kind' }, r, el('span', null, el('b', { text: k.t }), el('small', { text: k.s })));
  })));

  const go = el('button', { type: 'button', class: 'btn primary vex-go', text: 'Згенерувати' });
  const status = el('div', { class: 'aistatus', 'aria-live': 'polite', hidden: true });
  const note = el('p', { class: 'note vex-msg', text: msg });
  const refresh = () => {
    const n = cr.sel.size;
    count.textContent = 'Обрано: ' + n + ' з ' + MAX_WORDS + (n < MIN_WORDS ? ' · потрібно щонайменше ' + MIN_WORDS : '');
    go.disabled = n < MIN_WORDS || !!ctrl;
  };
  go.addEventListener('click', async () => {
    if (ctrl || cr.sel.size < MIN_WORDS) return;
    const cards = activeCards().filter((c) => cr.sel.has(c.id)).slice(0, MAX_WORDS);
    ctrl = new AbortController();
    const mine = ctrl;
    const cancel = el('button', { type: 'button', class: 'mini', text: 'Скасувати' });
    cancel.addEventListener('click', () => mine.abort());
    const text = el('span', { class: 'aitext', text: 'ШІ складає вправу…' });
    status.hidden = false;
    status.classList.add('busy');
    status.replaceChildren(el('span', { class: 'spin', 'aria-hidden': 'true' }), text, cancel);
    go.disabled = true;
    note.textContent = '';
    const t0 = Date.now();
    const tick = setInterval(() => { text.textContent = 'ШІ складає вправу… ' + Math.round((Date.now() - t0) / 1000) + ' с'; }, 1000);
    try {
      const data = await withRetry((sg) => aiExercise(cr.kind === 'bank' ? 'gap' : cr.kind, cards, sg), mine.signal, (sec) => { text.textContent = 'ШІ зайнятий, повторю за ' + sec + ' с'; });
      const ex = toExercise(cr.kind, data, cards);
      await setGramAi(PREFIX + ex.id, [ex]);
      clearInterval(tick);
      ctrl = null;
      play(ex.id);
      return;
    } catch (e) {
      clearInterval(tick);
      status.classList.remove('busy');
      status.hidden = true;
      msg = e && e.name === 'AbortError' ? 'Скасовано.' : e && e.code === 'bad_request' ? 'Сервер ще не вміє складати вправи: онови функцію ai у Supabase (файл з нею я надсилала разом із цим оновленням).' : e && e.code === 'provider' ? 'ШІ не зміг скласти коректну вправу. Спробуй ще раз або зміни слова чи тип.' : aiMessage(e);
      note.textContent = msg;
    }
    ctrl = null;
    refresh();
  });
  kids.push(go, status, note);
  fillList();
  return kids;
}

function paint() {
  const body = $('vexBody');
  if (!body) return;
  let kids;
  if (screen === 'play') kids = renderReview(paint, hooks());
  else if (screen === 'create' && cr) kids = createScreen();
  else kids = listScreen();
  body.replaceChildren(...kids.filter((k) => k != null));
}

export function openVex() {
  screen = 'list';
  $('learn').classList.add('vex-open');
  $('vexBox').hidden = false;
  paint();
  $('vexBox').scrollIntoView({ block: 'start' });
}

export function closeVex() {
  if (ctrl) ctrl.abort();
  leaveReview();
  $('learn').classList.remove('vex-open');
  $('vexBox').hidden = true;
}

export function bindVex() {
  const head = $('vexHead');
  head.replaceChildren(...headBar().children);
  $('vexOpen').addEventListener('click', () => {
    document.querySelectorAll('.pop').forEach((p) => { p.hidden = true; });
    $('modeMore').setAttribute('aria-expanded', 'false');
    openVex();
  });
  document.querySelectorAll('#modeSeg [data-mode], #modeMenu [data-mode]').forEach((b) => b.addEventListener('click', closeVex));
}
