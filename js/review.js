const LET = 'ABCDEFGHIJKLMNOP';
const PARTS = { gap: 'Встав слова в текст', match: 'Поєднай половинки речень', mix: 'Обери правильний варіант', extra: 'Знайди зайве слово', key: 'Перефразуй із заданим словом' };

let rv = null;

export function startReview(set, h) {
  rv = {
    set: set,
    h: h,
    part: 0,
    stage: 'work',
    scores: [],
    data: set.parts.map((p) => prep(p, h))
  };
}

export function reviewOutcomes() {
  const out = [];
  rv.set.parts.forEach((p, i) => {
    const d = rv.data[i];
    if (p.k === 'gap') p.gaps.forEach((g, n) => { if (g.c) out.push({ c: g.c, ok: !!(d.res && d.res[n]) }); });
    else if (p.k === 'match') p.left.forEach((x, n) => { if (p.cs && p.cs[n]) out.push({ c: p.cs[n], ok: !!(d.res && d.res[n]) }); });
    else if (p.k === 'mix') d.items.forEach((x) => { if (x.q.c) out.push({ c: x.q.c, ok: x.given !== null && x.opts.find((o) => o.ok).t === x.given }); });
  });
  return out;
}

export function reviewActive() {
  return !!rv;
}

export function leaveReview() {
  rv = null;
}

function prep(p, h) {
  if (p.k === 'match') {
    const order = h.shuffle(p.right.map((x, i) => i));
    return { order: order, pick: p.left.map(() => ''), res: null, exp: {}, busy: {} };
  }
  if (p.k === 'mix') {
    return { items: p.items.map((q) => ({ q: q, opts: h.shuffle(q.o.map((t, i) => ({ t: t, ok: i === 0 }))), given: null })), exp: {}, busy: {} };
  }
  if (p.k === 'extra') return { pick: p.lines.map(() => -1), res: null, exp: {}, busy: {} };
  if (p.k === 'key') return { vals: p.items.map(() => ''), res: null, exp: {}, busy: {} };
  return { vals: p.gaps.map(() => ''), res: null, exp: {}, busy: {}, bank: !!p.bank, sel: -1, at: p.gaps.map(() => -1), chips: h.shuffle(p.gaps.map((g, i) => i)) };
}

function explainBox(h, d, key, info, rerender) {
  const { el } = h;
  if (d.exp[key]) return el('p', { class: 'rexp', text: d.exp[key] });
  const b = el('button', { type: 'button', class: 'act rexpb', text: d.busy[key] ? 'Пояснюю…' : 'Пояснити помилку' });
  b.disabled = !!d.busy[key];
  b.addEventListener('click', async () => {
    d.busy[key] = true;
    rerender();
    try {
      d.exp[key] = await h.explain(info);
    } catch (e) {
      d.exp[key] = '';
      d.err = h.message(e);
    }
    d.busy[key] = false;
    rerender();
  });
  const box = el('div', { class: 'rexpw' }, b);
  if (d.err && !d.busy[key]) box.append(el('p', { class: 'note', text: d.err }));
  return box;
}

function gapSentence(p, i) {
  const t = p.text.replace(/\{(\d+)\}/g, (m, n) => (Number(n) - 1 === i ? '___' : p.gaps[Number(n) - 1].a[0]));
  const parts = t.split(/(?<=[.!?])\s+/);
  const at = parts.findIndex((x) => x.indexOf('___') !== -1);
  return parts.slice(Math.max(0, at - 1), at + 1).join(' ');
}

function textKids(text, h, gapFn) {
  const kids = [];
  text.split(/\{(\d+)\}/).forEach((s, i) => {
    if (i % 2 === 0) kids.push(s);
    else kids.push(gapFn(Number(s) - 1));
  });
  return kids;
}

function gapPart(p, d, h, rerender) {
  const { el } = h;
  const inputs = [];
  const done = !!d.res;
  const body = el('p', { class: 'gtext rtext', lang: 'en' }, textKids(p.text, h, (i) => {
    const g = p.gaps[i];
    const wrap = el('span', { class: 'rgap' });
    const num = el('sup', { class: 'rnum', text: String(i + 1) });
    if (done) {
      const ok = d.res[i];
      wrap.append(num, el('span', { class: ok ? 'rok' : 'rbad', text: d.vals[i] || '—' }));
      if (!ok) wrap.append(' ', el('b', { class: 'gfill', text: g.a[0] }));
    } else if (d.bank) {
      const filled = d.at[i] !== -1;
      const gb = el('button', { type: 'button', class: 'rgapb' + (filled ? ' on' : ''), 'aria-label': 'Пропуск ' + (i + 1), text: filled ? d.vals[i] : '' });
      gb.addEventListener('click', () => {
        if (filled) {
          d.at[i] = -1;
          d.vals[i] = '';
        } else if (d.sel !== -1) {
          d.at[i] = d.sel;
          d.vals[i] = p.gaps[d.sel].a[0];
          d.sel = -1;
        }
        rerender();
      });
      wrap.append(num, gb);
    } else {
      const inp = el('input', { type: 'text', class: 'rin', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'Пропуск ' + (i + 1), value: d.vals[i] });
      inp.style.width = Math.max(5, Math.min(14, (g.w || g.a[0].length) + 2)) + 'ch';
      inp.addEventListener('input', () => { d.vals[i] = inp.value; });
      inputs.push(inp);
      wrap.append(num, inp);
    }
    if (g.h && !d.bank) wrap.append(el('span', { class: 'rhint', text: ' (' + g.h + ')' }));
    return wrap;
  }));
  if (done) return [body];
  const toggle = el('label', { class: 'rbanktog' });
  const cb = el('input', { type: 'checkbox' });
  cb.checked = d.bank;
  cb.addEventListener('change', () => {
    d.bank = cb.checked;
    d.sel = -1;
    d.at = p.gaps.map(() => -1);
    d.vals = p.gaps.map(() => '');
    rerender();
  });
  toggle.append(cb, ' Список слів замість підказок');
  const out = [toggle];
  if (d.bank) {
    out.push(el('div', { class: 'rbank', role: 'group', 'aria-label': 'Слова для пропусків' }, d.chips.map((ci) => {
      const used = d.at.indexOf(ci) !== -1;
      const chip = el('button', { type: 'button', class: 'rchip' + (used ? ' used' : '') + (d.sel === ci ? ' sel' : ''), lang: 'en', text: p.gaps[ci].a[0], disabled: used });
      chip.addEventListener('click', () => {
        d.sel = d.sel === ci ? -1 : ci;
        rerender();
      });
      return chip;
    })));
  }
  out.push(body);
  return out;
}

function checkGap(p, d, h) {
  d.res = p.gaps.map((g, i) => h.gramCheck(d.vals[i], g.a) === true);
  return d.res.filter(Boolean).length;
}

function matchPart(p, d, h) {
  const { el } = h;
  const kids = [];
  const done = !!d.res;
  const list = el('ol', { class: 'rmatch' }, p.left.map((s, i) => {
    const li = el('li', { class: 'rmrow' });
    li.append(el('span', { class: 'rms', lang: 'en', text: s }));
    if (done) {
      const ok = d.res[i];
      li.append(el('span', { class: ok ? 'rok rmv' : 'rbad rmv', text: d.pick[i] ? LET[d.order.indexOf(Number(d.pick[i]))] : '—' }));
      if (!ok) li.append(el('b', { class: 'gfill rmv', text: LET[d.order.indexOf(p.ans[i])] }));
    } else {
      const sel = el('select', { class: 'rsel', 'aria-label': 'Закінчення для ' + (i + 1) });
      sel.append(el('option', { value: '', text: '—' }));
      d.order.forEach((ri, pos) => sel.append(el('option', { value: String(ri), text: LET[pos] })));
      sel.value = d.pick[i];
      sel.addEventListener('change', () => { d.pick[i] = sel.value; });
      li.append(sel);
    }
    return li;
  }));
  kids.push(list);
  kids.push(el('ul', { class: 'rends', lang: 'en' }, d.order.map((ri, pos) => el('li', null, el('b', { text: LET[pos] }), ' ' + p.right[ri]))));
  return kids;
}

function checkMatch(p, d) {
  d.res = p.left.map((s, i) => d.pick[i] !== '' && Number(d.pick[i]) === p.ans[i]);
  return d.res.filter(Boolean).length;
}

function mixPart(p, d, h, rerender) {
  const { el } = h;
  return d.items.map((it, n) => {
    const card = el('div', { class: 'box gcard rmix' });
    card.append(el('p', { class: 'gq', lang: 'en' }, it.q.s.split('___').reduce((acc, part, i, arr) => {
      acc.push(part);
      if (i < arr.length - 1) acc.push(it.given === null ? el('span', { class: 'ggap', text: '_____' }) : el('b', { class: 'gfill', text: it.opts.find((o) => o.ok).t }));
      return acc;
    }, [])));
    const box = el('div', { class: 'choices gopts' }, it.opts.map((o, i) => {
      const b = el('button', { type: 'button', class: 'choice', lang: 'en' }, el('span', { class: 'n', text: LET[i] }), el('span', { text: o.t }));
      if (it.given !== null) {
        b.setAttribute('aria-disabled', 'true');
        if (o.ok) b.classList.add('ok');
        else if (it.given === o.t) b.classList.add('bad');
      } else {
        b.addEventListener('click', () => {
          it.given = o.t;
          rerender();
        });
      }
      return b;
    }));
    card.append(box);
    if (it.given !== null) {
      card.append(el('p', { class: 'note', text: it.q.w }));
      const right = it.opts.find((o) => o.ok).t;
      if (it.given !== right) card.append(explainBox(h, d, 'x' + n, { shown: it.q.s, expected: it.q.s.replace('___', right), answer: it.q.s.replace('___', it.given) }, rerender));
    }
    return card;
  });
}

function extraIdx(l) {
  const w = l.s.split(/\s+/);
  return l.i !== undefined ? l.i : w.indexOf(l.x);
}

function extraPart(p, d, h, rerender, kids) {
  const { el } = h;
  p.lines.forEach((l, n) => {
    const words = l.s.split(/\s+/);
    const right = extraIdx(l);
    const row = el('div', { class: 'box gcard rextra' }, el('span', { class: 'rnum2', text: String(n + 1) }));
    const toks = el('div', { class: 'gtoks', lang: 'en' }, words.map((w, i) => {
      const b = el('button', { type: 'button', class: 'bw', text: w });
      if (d.res) {
        b.disabled = true;
        if (i === right) b.classList.add('ok');
        else if (d.pick[n] === i) b.classList.add('bad');
      } else {
        if (d.pick[n] === i) b.classList.add('pick');
        b.addEventListener('click', () => { d.pick[n] = d.pick[n] === i ? -1 : i; rerender(); });
      }
      return b;
    }));
    row.append(toks);
    if (d.res && !d.res[n]) row.append(explainBox(h, d, 'e' + n, { shown: l.s, expected: 'Зайве слово: ' + words[right], answer: d.pick[n] >= 0 ? 'Зайве слово: ' + words[d.pick[n]] : '' }, rerender));
    kids.push(row);
  });
}

function checkExtra(p, d) {
  d.res = p.lines.map((l, n) => d.pick[n] === extraIdx(l));
  return d.res.filter(Boolean).length;
}

function keyPart(p, d, h, rerender, kids) {
  const { el } = h;
  p.items.forEach((q, n) => {
    const card = el('div', { class: 'box gcard rkey' });
    card.append(el('p', { class: 'gq', lang: 'en', text: q.s1 }), el('p', { class: 'rkw', text: q.key }));
    const parts = q.s2.split('___');
    const gapEl = d.res
      ? el('span', { class: 'rgap' }, el('span', { class: d.res[n] ? 'rok' : 'rbad', text: d.vals[n] || '—' }), d.res[n] ? null : [' ', el('b', { class: 'gfill', text: q.a[0] })])
      : (() => {
        const inp = el('input', { type: 'text', class: 'rin rinw', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'Відповідь ' + (n + 1), value: d.vals[n] });
        inp.addEventListener('input', () => { d.vals[n] = inp.value; });
        return inp;
      })();
    card.append(el('p', { class: 'gq', lang: 'en' }, parts[0], gapEl, parts[1] || ''));
    if (d.res && !d.res[n]) card.append(explainBox(h, d, 'k' + n, { shown: q.s1 + ' → ' + q.s2 + ' (' + q.key + ')', expected: q.a[0], answer: d.vals[n] || '' }, rerender));
    kids.push(card);
  });
}

function checkKey(p, d, h) {
  d.res = p.items.map((q, n) => h.gramCheck(d.vals[n], q.a) === true);
  return d.res.filter(Boolean).length;
}

function tally(set) {
  const by = {};
  const add = (g, ok) => {
    if (!g) return;
    const x = by[g] || (by[g] = { r: 0, n: 0 });
    x.n++;
    if (ok) x.r++;
  };
  set.parts.forEach((p, i) => {
    const d = rv.data[i];
    if (p.k === 'gap') p.gaps.forEach((g, n) => add(g.g, d.res && d.res[n]));
    else if (p.k === 'key') p.items.forEach((q, n) => add(q.g, d.res && d.res[n]));
    else if (p.k === 'mix') d.items.forEach((x) => add(x.q.g, x.given !== null && x.opts.find((o) => o.ok).t === x.given));
  });
  return by;
}

function partScore(i) {
  const p = rv.set.parts[i];
  const d = rv.data[i];
  if (p.k === 'gap' || p.k === 'match' || p.k === 'extra' || p.k === 'key') return { r: d.res ? d.res.filter(Boolean).length : 0, n: d.res ? d.res.length : (p.k === 'gap' ? p.gaps.length : p.k === 'match' ? p.left.length : p.k === 'extra' ? p.lines.length : p.items.length) };
  return { r: d.items.filter((x) => x.given !== null && x.opts.find((o) => o.ok).t === x.given).length, n: d.items.length };
}

export function renderReview(rerender, hooks) {
  const h = rv.h;
  const { el } = h;
  const kids = [];
  const set = rv.set;
  const stop = el('button', { type: 'button', class: 'act gback', text: hooks.exitText || '← Усі теми' });
  stop.addEventListener('click', hooks.exit);
  kids.push(el('div', { class: 'gqhead' }, stop, el('span', { class: 'gcount', text: rv.stage === 'result' ? 'Підсумок' : 'Частина ' + (rv.part + 1) + ' / ' + set.parts.length })));
  const fill = el('i');
  fill.style.width = ((rv.stage === 'result' ? set.parts.length : rv.part + (rv.stage === 'checked' ? 1 : 0)) / set.parts.length) * 100 + '%';
  kids.push(el('div', { class: 'gprog' }, fill));

  if (rv.stage === 'result') {
    let r = 0;
    let n = 0;
    const rows = set.parts.map((p, i) => {
      const s = partScore(i);
      r += s.r;
      n += s.n;
      return el('li', null, el('span', { text: p.name || PARTS[p.k] }), el('span', { class: 'gst', 'data-s': s.r / s.n >= 0.8 ? 'done' : s.r / s.n >= 0.5 ? 'learn' : 'due', text: s.r + ' з ' + s.n }));
    });
    const pct = Math.round((r / Math.max(n, 1)) * 100);
    kids.push(el('div', { class: 'box gres' },
      el('h2', { text: pct >= 80 ? 'Чудово!' : pct >= 50 ? 'Непогано' : 'Варто повторити' }),
      el('p', { class: 'gs', text: set.t }),
      el('p', { class: 'gscore' }, el('b', { text: r + ' з ' + n }), ' правильно · ' + pct + '%'),
      el('ul', { class: 'gafter' }, rows)
    ));
    const by = tally(set);
    const weak = Object.keys(by).map((g) => ({ g: g, x: by[g] })).sort((a, b) => a.x.r / a.x.n - b.x.r / b.x.n);
    if (weak.length) {
      kids.push(el('section', { class: 'group' }, el('h3', { text: 'За групами тем' }), el('ul', { class: 'box gerr gteach' }, weak.map((w) => el('li', null, el('span', { text: h.groupName(w.g) }), el('span', { class: 'gs' }, el('span', { class: 'gst', 'data-s': w.x.r / w.x.n >= 0.8 ? 'done' : w.x.r / w.x.n >= 0.5 ? 'learn' : 'due', text: w.x.r + ' з ' + w.x.n }))))))); 
    }
    const again = el('button', { type: 'button', class: 'btn', text: 'Ще раз' });
    again.addEventListener('click', hooks.again);
    const back = el('button', { type: 'button', class: 'btn primary', text: hooks.backText || 'До тем' });
    back.addEventListener('click', hooks.exit);
    kids.push(el('div', { class: 'gacts' }, back, again));
    return kids;
  }

  const p = set.parts[rv.part];
  const d = rv.data[rv.part];
  const card = el('div', { class: 'box gcard' }, el('p', { class: 'glabel', text: set.t }), el('p', { class: 'gkind', text: p.title || PARTS[p.k] }));
  if (p.k === 'gap') {
    kids.push(card);
    gapPart(p, d, h, rerender).forEach((x) => card.append(x));
    if (d.res) {
      const wrong = d.res.map((ok, i) => (ok ? null : i)).filter((i) => i !== null);
      if (wrong.length) {
        kids.push(el('ul', { class: 'box gerr gmiss rexplist' }, wrong.map((i) => el('li', null,
          el('p', { class: 'gq', lang: 'en', text: gapSentence(p, i).replace('___', '(' + (i + 1) + ') ______') }),
          el('span', { class: 'gmine', lang: 'en' }, 'Ти: ', el('s', { text: d.vals[i] || '—' })),
          el('span', { class: 'gok', lang: 'en', text: '✓ ' + p.gaps[i].a[0] }),
          explainBox(h, d, 'g' + i, { shown: gapSentence(p, i), expected: p.gaps[i].a[0], answer: d.vals[i] || '' }, rerender)
        ))));
      }
    }
  } else if (p.k === 'match') {
    kids.push(card);
    matchPart(p, d, h).forEach((x) => card.append(x));
    if (d.res) {
      const wrong = d.res.map((ok, i) => (ok ? null : i)).filter((i) => i !== null);
      if (wrong.length) {
        kids.push(el('ul', { class: 'box gerr gmiss rexplist' }, wrong.map((i) => {
          const mine = d.pick[i] !== '' ? p.right[Number(d.pick[i])] : '';
          return el('li', null,
            el('p', { class: 'gq', lang: 'en', text: p.left[i] + ' …' }),
            el('span', { class: 'gmine', lang: 'en' }, 'Ти: ', el('s', { text: mine || '—' })),
            el('span', { class: 'gok', lang: 'en', text: '✓ ' + p.right[p.ans[i]] }),
            explainBox(h, d, 'm' + i, { shown: p.left[i] + ' …', expected: p.left[i] + ' ' + p.right[p.ans[i]], answer: mine ? p.left[i] + ' ' + mine : '' }, rerender)
          );
        })));
      }
    }
  } else if (p.k === 'extra' || p.k === 'key') {
    kids.push(el('p', { class: 'gkind rmixh', text: p.title || PARTS[p.k] }));
    if (p.k === 'extra') extraPart(p, d, h, rerender, kids);
    else keyPart(p, d, h, rerender, kids);
  } else {
    kids.push(el('p', { class: 'gkind rmixh', text: p.title || PARTS.mix }));
    mixPart(p, d, h, rerender).forEach((x) => kids.push(x));
  }

  const go = el('button', { type: 'button', class: 'btn primary rgo' });
  if (p.k === 'mix') {
    const left = d.items.filter((x) => x.given === null).length;
    go.textContent = rv.part === set.parts.length - 1 ? 'Результат' : 'Далі';
    go.disabled = left > 0;
    if (left) kids.push(el('p', { class: 'note', text: 'Залишилось відповісти: ' + left }));
    go.addEventListener('click', () => advance(hooks, rerender));
  } else if (rv.stage === 'work') {
    go.textContent = 'Перевірити';
    go.addEventListener('click', () => {
      if (p.k === 'gap') checkGap(p, d, h);
      else if (p.k === 'match') checkMatch(p, d);
      else if (p.k === 'extra') checkExtra(p, d);
      else checkKey(p, d, h);
      rv.stage = 'checked';
      rerender();
    });
  } else {
    const s = partScore(rv.part);
    kids.push(el('p', { class: 'gscore rscore' }, el('b', { text: s.r + ' з ' + s.n }), ' правильно'));
    if (p.w) kids.push(el('p', { class: 'note', text: p.w }));
    go.textContent = rv.part === set.parts.length - 1 ? 'Результат' : 'Далі';
    go.addEventListener('click', () => advance(hooks, rerender));
  }
  kids.push(go);
  return kids;
}

function advance(hooks, rerender) {
  if (rv.part >= rv.set.parts.length - 1) {
    rv.stage = 'result';
    let r = 0;
    let n = 0;
    rv.set.parts.forEach((p, i) => {
      const s = partScore(i);
      r += s.r;
      n += s.n;
    });
    hooks.done(Math.round((r / Math.max(n, 1)) * 100), reviewOutcomes());
  } else {
    rv.part++;
    rv.stage = 'work';
  }
  rerender();
  window.scrollTo(0, 0);
}
