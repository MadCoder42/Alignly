(() => {
  if (window.__alignly) return;
  window.__alignly = true;
  const { api, getSettings, comboFromEvent, effectiveTheme, icon } = Alignly;
  const root = document.documentElement;
  const TXT = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,td,th,dt,dd,figcaption,caption,summary,label,textarea,input:not([type]),input[type=text],input[type=search],input[type=email],input[type=url]';
  const MARK = '[data-alignly-t]';   // blocks that directly contain text (found by the scanner below)
  const BOX = 'body,div,section,article,main,aside,header,footer,nav,span,a';
  const SKIP = 'script,style,noscript,pre,code,kbd,samp,svg,canvas,template,option,alignly-bar';
  let S, barHost, barEl, barTarget, obs, raf, queue = new Set(), dirty = new Set();
  let pageOn = false, pageMarked = false;
  let dirOn = false, fontOn = false, autoOn = false;   // autoOn = a detector is running; fontOn = Vazirmatn is active right now (see computeModes)

  // ---- auto-RTL detection (Persian, Arabic, Hebrew, Syriac, Thaana, N'Ko …) ----
  const RTL_ATTR = 'data-alignly-rtl';   // block is written in an RTL language ("fix" = also force text-align:right)
  const FONT_ATTR = 'data-alignly-ar';   // block contains Arabic-script text -> Vazirmatn
  const FIELD = 'textarea,input:not([type]),input[type=text],input[type=search]';
  const FONT_RANGE = 'U+0600-06FF,U+0750-077F,U+FB50-FDFF,U+FE70-FEFF,U+200C-200F,U+00AB,U+00BB';
  // Script names that an older engine doesn't know would make the RegExp throw, so keep only the ones it accepts.
  const RTL_SCRIPTS = ['Arabic', 'Hebrew', 'Syriac', 'Thaana', 'Nko', 'Samaritan', 'Mandaic', 'Adlam', 'Hanifi_Rohingya']
    .filter(n => { try { new RegExp(`\\p{Script=${n}}`, 'u'); return true; } catch { return false; } })
    .map(n => `\\p{Script=${n}}`).join('');
  const DIGITS = '\\u0660-\\u0669\\u06F0-\\u06F9';        // Arabic-Indic and Persian digits
  const RE = {
    quick: new RegExp(`[${RTL_SCRIPTS}${DIGITS}]`, 'u'),        // does this text node hold anything RTL at all?
    rtlLetter: new RegExp(`(?=\\p{L})[${RTL_SCRIPTS}]`, 'gu'),
    rtlFirst: new RegExp(`^[${RTL_SCRIPTS}]$`, 'u'),
    letter: /\p{L}/gu,
    firstLetter: /\p{L}/u,
    digits: new RegExp(`[${DIGITS}]`),
    arabic: /\p{Script=Arabic}|[\u0660-\u0669]/u
  };
  function analyse(text) {   // rtl: most letters are RTL (ties go to the first letter); ar: any Arabic-script text
    text = text.slice(0, 3000);
    const all = (text.match(RE.letter) || []).length;
    let rtl;
    if (all) {
      const r = (text.match(RE.rtlLetter) || []).length;
      rtl = r * 2 > all || (r * 2 === all && RE.rtlFirst.test(text.match(RE.firstLetter)[0]));
    } else rtl = RE.digits.test(text);
    return { rtl, ar: RE.arabic.test(text) };
  }

  const style = document.createElement('style');
  style.id = 'alignly-css';
  (document.head || root).appendChild(style);

  function css() {
    const out = [], dirs = [['right', 'rtl'], ['left', 'ltr']];
    const rules = v => {
      const d = v === 'right' ? 'rtl' : 'ltr';
      return [`text-align:${v}!important;`, `direction:${d}!important;`];
    };
    for (const [v] of dirs) {   // whole page: text elements only, layout boxes are untouched
      const [ta, di] = rules(v);
      out.push(`html[data-alignly-page="${v}"] :is(${TXT},${MARK}){${ta}${di}}`);
    }
    for (const [v] of dirs) {   // selected section: must beat the page rule (0,2,2) even on the selected element itself
      const [ta, di] = rules(v), o = v === 'right' ? 'left' : 'right';
      const E = `html [data-alignly="${v}"][data-alignly="${v}"]`;
      // Inside a selection, descendants follow their NEAREST selected ancestor: skip elements that carry their own
      // selection (their own rule handles them) and anything under an opposite-side selection nested inside this one.
      const NOT = `:not([data-alignly],[data-alignly="${v}"] [data-alignly="${o}"] *)`;
      out.push(`${E}[data-alignly="${v}"]{${ta}${di}}`,
               `${E} :is(${TXT},pre,${MARK})${NOT}{${ta}${di}}`,
               `${E} :is(${BOX})${NOT}{${ta}}`);
    }
    if (S && S.autoRtl) {   // auto-RTL: loses to a manual selection (and everything inside it), beats the whole-page rule
      const A = 'html[data-alignly-auto]', NOT = ':not([data-alignly],[data-alignly] *)';
      out.push(`${A} [${RTL_ATTR}]${NOT}{direction:rtl!important}`,
               `${A} [${RTL_ATTR}="fix"]${NOT}{text-align:right!important}`);
    }
    if (fontOn) {   // any Arabic-script text on the page, in LTR or RTL blocks alike
      out.push(
        `@font-face{font-family:"Alignly Vazirmatn";src:url("${api.runtime.getURL('fonts/Vazirmatn-Variable.woff2')}") format("woff2");font-weight:100 900;font-style:normal;font-display:swap;unicode-range:${FONT_RANGE}}`,
        `html[data-alignly-font] [${FONT_ATTR}]{font-family:"Alignly Vazirmatn",var(--alignly-ff,system-ui,sans-serif)!important}`);
    }
    style.textContent = out.join('\n');
  }

  function blockOf(node) {
    let el = node.nodeType === 1 ? node : node.parentElement;
    while (el && el !== root) {
      const d = getComputedStyle(el).display;
      if (d !== 'inline' && d !== 'contents') return el;
      el = el.parentElement;
    }
    return document.body;
  }
  function getTarget() {
    const a = document.activeElement;
    if (a && /^(TEXTAREA|INPUT)$/.test(a.tagName) && a.selectionStart !== a.selectionEnd) return a;
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    return blockOf(sel.getRangeAt(0).commonAncestorContainer);
  }
  function sideOf(el) {   // which side the text currently sits on
    const cs = getComputedStyle(el), ta = cs.textAlign, rtl = cs.direction === 'rtl';
    return (ta === 'right' || ta === '-webkit-right' || (ta === 'start' && rtl) || (ta === 'end' && !rtl) || (ta === 'justify' && rtl)) ? 'right' : 'left';
  }

  // ---- text scanner: marks only blocks that hold real text ----
  function blockFor(p) {
    if (!p || p.closest(SKIP)) return null;
    const b = blockOf(p);
    return !b || b === document.body ? p : b;
  }
  function textOf(el) {   // a block's own text: nested blocks are left out, they get judged on their own
    let out = '';
    const w = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: n => {
        if (n.nodeType === 3) return 1;
        if (n.matches(SKIP)) return 2;
        const d = getComputedStyle(n).display;
        return d === 'inline' || d === 'contents' ? 3 : 2;
      }
    });
    for (let t; (t = w.nextNode()) && out.length < 3000;) out += t.nodeValue;
    return out;
  }
  function setFont(el, on) {
    if (on && !el.hasAttribute(FONT_ATTR)) {
      el.style.setProperty('--alignly-ff', getComputedStyle(el).fontFamily);   // keep the page's own font for Latin text
      el.setAttribute(FONT_ATTR, '');
    } else if (!on && el.hasAttribute(FONT_ATTR)) {
      el.removeAttribute(FONT_ATTR);
      el.style.removeProperty('--alignly-ff');
    }
  }
  function applyAuto(el, { rtl, ar }) {
    setFont(el, fontOn && ar);
    if (!dirOn || !rtl) return el.removeAttribute(RTL_ATTR);
    if (el.hasAttribute(RTL_ATTR)) return;   // already decided; our own text-align would skew a second reading
    const ta = getComputedStyle(el).textAlign;   // an explicit "left" doesn't follow direction, so pin it right
    el.setAttribute(RTL_ATTR, ta === 'left' || ta === '-webkit-left' ? 'fix' : '');
  }
  const classify = b => applyAuto(b, analyse(textOf(b)));
  const classifyField = el => applyAuto(el, analyse(el.value || ''));
  function clearAuto() {
    document.querySelectorAll(`[${RTL_ATTR}],[${FONT_ATTR}]`).forEach(e => { e.removeAttribute(RTL_ATTR); setFont(e, false); });
  }

  function visit(t, ctx) {
    const v = t.nodeValue, q = autoOn && RE.quick.test(v);
    if (!pageOn && !q) return;
    const p = t.parentElement;
    if (!p) return;
    let b = ctx.blocks.get(p);
    if (b === undefined) ctx.blocks.set(p, b = blockFor(p));
    if (!b) return;
    if (pageOn) b.setAttribute('data-alignly-t', '');
    if (autoOn && !ctx.done.has(b) && (q || b.hasAttribute(RTL_ATTR) || b.hasAttribute(FONT_ATTR))) { ctx.done.add(b); classify(b); }
  }
  function scan(n) {
    const ctx = { blocks: new Map(), done: new Set() };
    if (n.nodeType === 3) return void (n.nodeValue.trim() && visit(n, ctx));
    if (n.nodeType !== 1) return;
    const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT, { acceptNode: t => t.nodeValue.trim() ? 1 : 2 });
    for (let t; (t = w.nextNode());) visit(t, ctx);
    if (autoOn) {
      if (n.matches(FIELD)) classifyField(n);
      n.querySelectorAll(FIELD).forEach(classifyField);
    }
  }
  function reclassify(el) {   // text inside an already-marked block changed or was removed: it may have stopped being RTL
    const b = el && el.closest && el.closest(`[${RTL_ATTR}],[${FONT_ATTR}]`);
    if (b && !b.matches(FIELD)) classify(b);
  }
  function ensureObs() {
    if (obs) return;
    obs = new MutationObserver(ms => {
      ms.forEach(m => {
        if (m.type === 'characterData') { if (autoOn) { queue.add(m.target); dirty.add(m.target.parentElement); } }
        else {
          m.addedNodes.forEach(n => queue.add(n));
          if (autoOn && m.removedNodes.length) dirty.add(m.target);
        }
      });
      raf = raf || requestAnimationFrame(() => {
        raf = 0;
        queue.forEach(n => n.isConnected && scan(n)); queue.clear();
        dirty.forEach(el => el && el.isConnected && reclassify(el)); dirty.clear();
      });
    });
    obs.observe(root, { childList: true, subtree: true, characterData: true });
  }
  function releaseObs() {
    if (obs) obs.disconnect();
    obs = null; queue.clear(); dirty.clear();
  }
  function stopMark() {   // page alignment is off: drop its marks; the observer stays only if auto-RTL still needs it
    pageMarked = false;
    document.querySelectorAll(MARK).forEach(e => e.removeAttribute('data-alignly-t'));
    if (!autoOn) releaseObs();
  }
  // Which detectors should run right now?
  //   direction: the auto-RTL toggle.
  //   font:      the Vazirmatn setting AND (auto-RTL is on OR the page / a section is right-aligned).
  // Returns true when something changed (flags, root attributes and stylesheet are already updated then).
  function computeModes() {
    const d = !!(S && S.autoRtl);
    const rightUsed = root.getAttribute('data-alignly-page') === 'right' || !!document.querySelector('[data-alignly="right"]');
    const f = !!(S && S.vazirmatn) && (d || rightUsed);
    if (d === dirOn && f === fontOn) return false;
    dirOn = d; fontOn = f; autoOn = d || f;
    root.toggleAttribute('data-alignly-auto', d);
    root.toggleAttribute('data-alignly-font', f);
    css();
    return true;
  }
  function syncModes() {   // for callers that only need the detectors brought in line with the current state
    if (!computeModes()) return;
    clearAuto();
    if (autoOn) { ensureObs(); scan(root); }
    else if (!pageOn) releaseObs();
  }
  // typing in <textarea> / <input>: their text is a value, not a text node, so the observer can't see it
  addEventListener('input', e => { if (autoOn && e.target instanceof Element && e.target.matches(FIELD)) classifyField(e.target); }, true);

  // ---- actions ----
  async function saveSite(dir) {
    if (window !== top || !S.rememberSites) return;
    const { sites = {} } = await api.storage.local.get('sites');
    dir === 'reset' ? delete sites[location.hostname] : (sites[location.hostname] = dir);
    await api.storage.local.set({ sites });
  }
  function setPage(dir) {
    if (dir === 'toggle') dir = (root.getAttribute('data-alignly-page') || sideOf(document.body || root)) === 'right' ? 'left' : 'right';
    usePage(dir);
    saveSite(dir);
  }
  function usePage(dir) {
    root.setAttribute('data-alignly-page', dir);
    pageOn = true;
    const changed = computeModes();   // right-aligning the page switches Vazirmatn on, left-aligning it can switch it off
    if (changed || autoOn) clearAuto();   // alignment changed, so "does it need pinning right?" has to be re-read
    ensureObs();
    if (!pageMarked || autoOn) { pageMarked = true; scan(root); }
  }
  function setSel(dir, el = getTarget()) {
    if (!el) return false;
    if (dir === 'toggle') dir = sideOf(el) === 'right' ? 'left' : 'right';
    dir === 'reset' ? el.removeAttribute('data-alignly') : el.setAttribute('data-alignly', dir);
    syncModes();   // a right-aligned section turns Vazirmatn on for the page; removing the last one turns it off
    return true;
  }
  function resetAll() {
    root.removeAttribute('data-alignly-page');
    document.querySelectorAll('[data-alignly]').forEach(e => e.removeAttribute('data-alignly'));
    pageOn = false;
    const changed = computeModes();
    stopMark();   // drops the page marks; keeps the observer only if a detector still needs it
    if (changed || autoOn) clearAuto();
    if (autoOn) scan(root);
    saveSite('reset');
    hideBar();
  }

  // ---- floating mini toolbar (shadow DOM so page CSS can't touch it) ----
  function ensureBar() {
    if (barHost) return;
    barHost = document.createElement('alignly-bar');
    barHost.style.cssText = 'all:initial;position:fixed;top:0;left:0;z-index:2147483647;display:none';
    const sh = barHost.attachShadow({ mode: 'closed' });
    const names = { left: 'Align left', right: 'Align right', reset: 'Reset' };
    sh.innerHTML = `<style>
      .bar{display:flex;gap:2px;padding:4px;border-radius:12px;background:#fff;color:#1b1e2b;border:1px solid #e3e5ee;box-shadow:0 6px 24px rgba(20,24,50,.18);font:13px system-ui}
      .bar.dark{background:#1b1e2a;color:#eceefa;border-color:#2c3044;box-shadow:0 6px 24px rgba(0,0,0,.5)}
      button{all:unset;box-sizing:border-box;width:30px;height:30px;display:grid;place-items:center;border-radius:8px;cursor:pointer}
      button:hover{background:rgba(99,102,241,.16);color:#6366f1}.dark button:hover{color:#a5acff}
      button:focus-visible{outline:2px solid #6366f1}
      svg{width:18px;height:18px}</style>
      <div class="bar">${Object.keys(names).map(d => `<button data-d="${d}" title="${names[d]}" aria-label="${names[d]}">${icon(d)}</button>`).join('')}</div>`;
    barEl = sh.querySelector('.bar');
    barEl.addEventListener('mousedown', e => e.preventDefault());
    barEl.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) setSel(b.dataset.d, barTarget);
    });
    root.appendChild(barHost);
  }
  const hideBar = () => { if (barHost) barHost.style.display = 'none'; };
  function showBar() {
    const t = S && S.showFloating && getTarget();
    if (!t) return hideBar();
    ensureBar();
    barTarget = t;
    barEl.classList.toggle('dark', effectiveTheme(S) === 'dark');
    barHost.style.display = 'block';
    const sel = getSelection();
    let r = sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : t.getBoundingClientRect();
    if (!r.width && !r.height) r = t.getBoundingClientRect();
    const w = barEl.offsetWidth || 112;
    let y = r.top - 46;
    if (y < 8) y = r.bottom + 8;
    const x = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    barHost.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }
  addEventListener('mouseup', e => { if (e.target !== barHost) setTimeout(showBar, 10); }, true);
  addEventListener('keyup', e => { if (e.shiftKey || e.key === 'Shift') setTimeout(showBar, 10); }, true);
  addEventListener('mousedown', e => { if (e.target !== barHost) hideBar(); }, true);
  addEventListener('scroll', hideBar, true);

  // ---- keyboard shortcuts ----
  addEventListener('keydown', e => {
    if (!S) return;
    const c = comboFromEvent(e);
    if (!c) return;
    const k = S.shortcuts, map = {
      [k.selToggle]: () => setSel('toggle'),
      [k.pageToggle]: () => setPage('toggle'),
      [k.resetAll]: resetAll
    };
    if (map[c]) { e.preventDefault(); e.stopPropagation(); map[c](); }
  }, true);

  // ---- messages from the popup ----
  api.runtime.onMessage.addListener((m, _s, reply) => {
    if (m.type === 'page') { setPage(m.dir); reply({ ok: true, page: root.getAttribute('data-alignly-page') }); }
    else if (m.type === 'sel') reply({ ok: setSel(m.dir) });
    else if (m.type === 'resetAll') { resetAll(); reply({ ok: true }); }
    else if (m.type === 'state') reply({ page: root.getAttribute('data-alignly-page') || 'none', hasSelection: !!getTarget() });
  });

  api.storage.onChanged.addListener(async () => { S = await getSettings(); syncModes(); css(); });
  (async () => {
    S = await getSettings();
    syncModes();
    css();
    if (window === top && S.rememberSites) {
      const { sites = {} } = await api.storage.local.get('sites');
      const v = sites[location.hostname];
      if (v === 'left' || v === 'right') usePage(v);
    }
  })();
})();
