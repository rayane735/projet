// ===== مخطط المنزل: رسم ثنائي الأبعاد بالمتر الحقيقي (يُحفظ على الهاتف فقط) =====
const PL = { items: [], vb: null };
try { PL.items = JSON.parse(localStorage.getItem('cc_plan') || '[]'); } catch (e) { PL.items = []; }

let plSel = null, plDrag = null, plMode = null, plSelEdges = [], plSelTpls = [];
let plPtrs = new Map(), plPan = null, plPinch = null, plExporting = false;
const $pl = id => document.getElementById(id);
const plNum = v => Math.round(parseFloat(v) * 100) / 100;
const TPL_LABEL = { get rect() { return tr('x_rect'); }, get L() { return tr('x_tplL'); }, get U() { return tr('x_tplU'); }, get wall() { return tr('x_wall'); } };
const EL_LABEL = { get win() { return tr('x_window'); }, get door() { return tr('x_door'); }, get cut() { return tr('x_cut'); } };
const SNAP_M = 0.8, TAP_M = 0.4, THICK = 0.15, ROT_OFF = 1.4;
const SVGNS = 'http://www.w3.org/2000/svg';
const cv = $pl('plCanvas');
let svg = null;

let plLast = null;
const plHistory = [];
function plSave() {
  const cur = JSON.stringify(PL.items);
  if (plLast !== null && plLast !== cur) { plHistory.push(plLast); if (plHistory.length > 20) plHistory.shift(); }
  plLast = cur;
  try { localStorage.setItem('cc_plan', cur); } catch (e) {}
  const u = $pl('plUndo'); if (u) u.disabled = !plHistory.length;
}
function plUndo() {
  if (!plHistory.length) return;
  PL.items = JSON.parse(plHistory.pop());
  plLast = JSON.stringify(PL.items);
  plSel = null;
  try { localStorage.setItem('cc_plan', plLast); } catch (e) {}
  const u = $pl('plUndo'); if (u) u.disabled = !plHistory.length;
  plRender();
}
$pl('plUndo').addEventListener('click', plUndo);
function plSafe(v, d) { const n = Number(v); return Number.isFinite(n) ? n : d; }

// ----- الهندسة (بالمتر) -----
function localPoly(it) {
  const L = plSafe(it.L, 1), W = plSafe(it.W, 1);
  if (it.type === 'rect') return [[0, 0], [L, 0], [L, W], [0, W]];
  if (it.type === 'U') return [[0, 0], [0, W], [L, W], [L, 0]];
  if (it.type === 'L') return [[0, 0], [0, W], [L, W]];
  if (it.type === 'L') return [[0, 0], [L / 2, 0], [L / 2, W / 2], [L, W / 2], [L, W], [0, W]];
  if (it.type === 'U') return [[0, 0], [L / 3, 0], [L / 3, W / 2], [2 * L / 3, W / 2], [2 * L / 3, 0], [L, 0], [L, W], [0, W]];
  return [[0, 0], [L, 0]];
}
const plHalf = it => [plSafe(it.L, 1) / 2, it.type === 'wall' ? 0 : plSafe(it.W, 1) / 2];
function toWorld(it, px, py) {
  const [hx, hy] = plHalf(it);
  const cx = plSafe(it.x, 0) + hx, cy = plSafe(it.y, 0) + hy;
  const lx = px - hx, ly = py - hy;
  const th = plSafe(it.rot, 0) * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
  return [cx + lx * c - ly * s, cy + lx * s + ly * c];
}
function toLocal(it, wx, wy) {
  const [hx, hy] = plHalf(it);
  const dx = wx - (plSafe(it.x, 0) + hx), dy = wy - (plSafe(it.y, 0) + hy);
  const th = plSafe(it.rot, 0) * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
  return [dx * c + dy * s + hx, -dx * s + dy * c + hy];
}
function edgesOf(it) {
  const poly = localPoly(it).map(p => toWorld(it, p[0], p[1]));
  const n = it.type === 'wall' ? 1 : (it.type === 'U' ? 3 : it.type === 'L' ? 2 : poly.length);
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    out.push({ id: it.id + ':' + i, tid: it.id, e: i, a, b, len: Math.hypot(dx, dy), ang: Math.atan2(dy, dx) * 180 / Math.PI });
  }
  return out;
}
const allEdges = () => PL.items.filter(i => i.kind === 'tpl').reduce((a, it) => a.concat(edgesOf(it)), []);
function nearestOnEdge(ed, px, py) {
  const dx = ed.b[0] - ed.a[0], dy = ed.b[1] - ed.a[1];
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ed.a[0]) * dx + (py - ed.a[1]) * dy) / l2));
  return { d: Math.hypot(px - (ed.a[0] + dx * t), py - (ed.a[1] + dy * t)), along: t * ed.len };
}
function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
    if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / ((yj - yi) || 1e-9) + xi)) inside = !inside;
  }
  return inside;
}
const openingsOn = edgeId => PL.items.filter(x => (x.kind === 'win' || x.kind === 'door' || x.kind === 'cut') && x.wall && (x.wall.tid + ':' + x.wall.e) === edgeId);
// لا يتداخل أي باب أو نافذة أو مسح على الجدار نفسه
function plOverlaps(edgeId, t, w, selfId) {
  return PL.items.some(o => o.id !== selfId && (o.kind === 'win' || o.kind === 'door' || o.kind === 'cut') && o.wall && (o.wall.tid + ':' + o.wall.e) === edgeId && Math.abs(plSafe(o.wall.t, 0) - t) < (plSafe(o.w, 1) + w) / 2 - 0.001);
}
function wallArea(ed) {
  const tpl = PL.items.find(x => x.id === ed.tid);
  if (!tpl) return 0;
  const open = openingsOn(ed.id).reduce((a, o) => a + plSafe(o.w, 0) * plSafe(o.h, plSafe(tpl.H, 0)), 0);
  return Math.max(0, ed.len * plSafe(tpl.H, 0) - open);
}
function plFloorArea(it) {
  if (it.kind !== 'tpl') return 0;
  const L = plSafe(it.L, 0), W = plSafe(it.W, 0);
  if (it.type === 'rect') return L * W;
  if (it.type === 'L' || it.type === 'U') return L * W;
  return 0;
}
function attachedPose(it) {
  const tpl = PL.items.find(x => x.id === it.wall.tid);
  if (!tpl) return null;
  const ed = edgesOf(tpl).find(e => e.e === it.wall.e);
  if (!ed) return null;
  const t = Math.max(0, Math.min(ed.len, plSafe(it.wall.t, 0)));
  const u = ed.len ? t / ed.len : 0;
  return { cx: ed.a[0] + (ed.b[0] - ed.a[0]) * u, cy: ed.a[1] + (ed.b[1] - ed.a[1]) * u, ang: ed.ang };
}

// ----- عرض المخطط (SVG بإحداثيات المتر) -----
function ensureSvg() {
  if (!svg) {
    cv.innerHTML = '';
    svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'plSvg');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    cv.appendChild(svg);
  }
  return svg;
}
function plBounds() {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x, y) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); };
  PL.items.forEach(it => {
    if (it.kind === 'tpl') localPoly(it).forEach(p => { const w = toWorld(it, p[0], p[1]); add(w[0], w[1]); });
    else if (it.kind === 'win' || it.kind === 'door' || it.kind === 'cut') { const p = it.wall ? attachedPose(it) : null; if (p) add(p.cx, p.cy); else add(plSafe(it.x, 0), plSafe(it.y, 0)); }
    else add(plSafe(it.x, 0), plSafe(it.y, 0));
  });
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 8, maxY: 6 };
  return { minX, minY, maxX, maxY };
}
function plFit() {
  const b = plBounds();
  const pad = 1.2;
  let w = Math.max(10, b.maxX - b.minX + 2 * pad), h = Math.max(7, b.maxY - b.minY + 2 * pad);
  const ar = (cv.clientWidth || 340) / (cv.clientHeight || 400);
  if (w / h < ar) w = h * ar; else h = w / ar;
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  setVB(cx - w / 2, cy - h / 2, w, h);
}
function setVB(x, y, w, h) {
  PL.vb = { x, y, w, h };
  if (svg) svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
}
function gripFill() {
  return document.body.classList.contains('light') ? '#000000' : '#ffffff';
}
function plColors() {
  const day = document.body.classList.contains('light');
  if (plExporting) return { line: '#8a6d12', fill: '#faf6e8', text: '#1a1a1a', open: '#8a6d12', sel: '#b8860b', cand: 'rgba(138,109,18,.45)', mute: '#1a1a1a' };
  return day
    ? { line: '#8a6d12', fill: '#faf6e8', text: '#000000', open: '#1f5fbf', sel: '#b8860b', cand: 'rgba(138,109,18,.45)', mute: '#000000' }
    : { line: '#d4af37', fill: '#2a230f', text: '#ffffff', open: '#7fb8ff', sel: '#f5d77a', cand: 'rgba(212,175,55,.35)', mute: '#ffffff' };
}
function svgEl(tag, attrs) {
  const n = document.createElementNS(SVGNS, tag);
  Object.keys(attrs).forEach(k => n.setAttribute(k, attrs[k]));
  return n;
}
let plCmPx = 0;
function plCm() {
  if (!plCmPx) {
    const d = document.createElement('div');
    d.style.cssText = 'position:absolute;left:-9999px;top:0;width:1cm;height:1cm;visibility:hidden';
    document.body.appendChild(d);
    plCmPx = d.getBoundingClientRect().width || 37.8;
    d.remove();
  }
  return plCmPx;
}
function plPx() {
  const r = svg ? svg.getBoundingClientRect() : null;
  return r && r.width && PL.vb ? r.width / PL.vb.w : 30;
}
let plSelGaps = [];
function plRender() {
  const s = ensureSvg();
  if (!PL.vb) plFit();
  setVB(PL.vb.x, PL.vb.y, PL.vb.w, PL.vb.h);
  s.innerHTML = '';
  const C = plColors();
  const vw = PL.vb.w;
  const fs = vw / 30; // حجم الخط بالمتر يتناسب مع التكبير
  PL.items.forEach(it => {
    const g = svgEl('g', { 'data-id': it.id });
    const selected = it.id === plSel || (plMode === 'gaps' && plSelGaps.includes(it.id));
    const handles = it.id === plSel && plMode !== 'gaps';
    if (it.kind === 'tpl') {
      const pts = localPoly(it).map(p => toWorld(it, p[0], p[1]));
      const isSelFloor = plMode === 'floors' && plSelTpls.includes(it.id);
      if (it.type === 'wall') {
        g.appendChild(svgEl('line', { x1: pts[0][0], y1: pts[0][1], x2: pts[1][0], y2: pts[1][1], stroke: selected ? C.sel : C.line, 'stroke-width': THICK, 'stroke-linecap': 'round' }));
      } else {
        const openShape = it.type === 'U' || it.type === 'L';
        if (openShape && isSelFloor) g.appendChild(svgEl('polygon', { points: pts.map(p => p.join(',')).join(' '), fill: C.cand, stroke: 'none' }));
        if (openShape) g.appendChild(svgEl('polyline', { points: pts.map(p => p.join(',')).join(' '), fill: 'none', stroke: selected ? C.sel : C.line, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }));
        else g.appendChild(svgEl('polygon', { points: pts.map(p => p.join(',')).join(' '), fill: isSelFloor ? C.cand : C.fill, 'fill-opacity': 0.55, stroke: selected ? C.sel : C.line, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }));
      }
      // طول كل جدار على الرسم (بدون الارتفاع)
      if (it.type !== 'wall' || true) {
        allEdges().filter(e => e.tid === it.id).forEach(ed => {
          const mx = (ed.a[0] + ed.b[0]) / 2, my = (ed.a[1] + ed.b[1]) / 2;
          const t = svgEl('text', { x: mx, y: my, 'font-size': fs * 0.6, fill: C.mute, 'text-anchor': 'middle', 'dominant-baseline': 'middle' });
          t.textContent = (Math.round(ed.len * 100) / 100) + ' ' + tr('x_mUnit');
          g.appendChild(t);
        });
      }
      const [cx, cy] = toWorld(it, plHalf(it)[0], plHalf(it)[1]);
      const name = it.name || (it.type === 'wall' ? TPL_LABEL.wall : TPL_LABEL[it.type]);
      const nm = svgEl('text', { x: cx, y: cy - fs * 0.4, 'font-size': fs, fill: C.text, 'text-anchor': 'middle', 'font-weight': '500' });
      nm.textContent = name;
      if (it.type !== 'wall') g.appendChild(nm);
      const dm = svgEl('text', { x: cx, y: cy + fs * 0.7, 'font-size': fs * 0.7, fill: C.mute, 'text-anchor': 'middle' });
      dm.textContent = it.type === 'wall' ? `${it.L} ${tr('x_mUnit')}` : `${it.L} × ${it.W} ${tr('x_mUnit')}`;
      g.appendChild(dm);
      if (handles && it.type === 'wall') {
        const [a, b] = pts;
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
        const gx = mx, gy = my + 1.75 * plCm() / plPx();
        g.appendChild(svgEl('line', { x1: mx, y1: my, x2: gx, y2: gy, stroke: C.sel, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'stroke-dasharray': '4 4' }));
        g.appendChild(svgEl('circle', { cx: gx, cy: gy, r: 0.25 * plCm() / plPx(), fill: gripFill(), stroke: '#d4af37', 'stroke-width': 2, 'data-role': 'grip', style: 'cursor:grab' }));
      }
      if (handles) {
        const [rx, ry] = toWorld(it, plHalf(it)[0], -1.75 * plCm() / plPx());
        g.appendChild(svgEl('circle', { cx: rx, cy: ry, r: 0.25 * plCm() / plPx(), fill: C.sel, stroke: '#111', 'stroke-width': 1, 'data-role': 'rot', style: 'cursor:crosshair' }));
      }
    } else if (it.kind === 'win' || it.kind === 'door' || it.kind === 'cut') {
      const w = plSafe(it.w, 1);
      let cx, cy, ang;
      if (it.wall) { const p = attachedPose(it); if (!p) return; cx = p.cx; cy = p.cy; ang = p.ang; }
      else { cx = plSafe(it.x, 0) + w / 2; cy = plSafe(it.y, 0) + THICK / 2; ang = plSafe(it.rot, 0); }
      const col = it.kind === 'door' ? '#d4a017' : it.kind === 'cut' ? '#ff7a1a' : C.open;
      g.appendChild(svgEl('rect', { x: cx - w / 2, y: cy - THICK / 2, width: w, height: THICK, fill: col, 'fill-opacity': it.kind === 'cut' ? 0.35 : 1, stroke: selected ? C.sel : (it.kind === 'cut' ? '#ff7a1a' : 'none'), 'stroke-dasharray': it.kind === 'cut' ? '6 4' : 'none', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', transform: `rotate(${ang} ${cx} ${cy})` }));
      const lb = svgEl('text', { x: cx, y: cy - fs * 0.6, 'font-size': fs * 0.6, fill: C.mute, 'text-anchor': 'middle', transform: `rotate(${ang} ${cx} ${cy})` });
      lb.textContent = `${EL_LABEL[it.kind]} ${w} × ${plSafe(it.h, 1)} ${tr('x_mUnit')}`;
      g.appendChild(lb);
      if (handles) {
        const ar = ang * Math.PI / 180;
        const gx = cx, gy = cy + 1.75 * plCm() / plPx();
        g.appendChild(svgEl('line', { x1: cx, y1: cy, x2: gx, y2: gy, stroke: C.sel, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'stroke-dasharray': '4 4' }));
        g.appendChild(svgEl('circle', { cx: gx, cy: gy, r: 0.25 * plCm() / plPx(), fill: gripFill(), stroke: '#d4af37', 'stroke-width': 2, 'data-role': 'grip', style: 'cursor:grab' }));
      }
    } else {
      const t = svgEl('text', { x: plSafe(it.x, 0), y: plSafe(it.y, 0), 'font-size': fs, fill: C.text, transform: `rotate(${plSafe(it.rot, 0)} ${plSafe(it.x, 0)} ${plSafe(it.y, 0)})` });
      t.textContent = it.text || '';
      g.appendChild(t);
    }
    s.appendChild(g);
  });
  if (plMode === 'walls') {
    allEdges().forEach(ed => {
      const sel = plSelEdges.includes(ed.id);
      s.appendChild(svgEl('line', { x1: ed.a[0], y1: ed.a[1], x2: ed.b[0], y2: ed.b[1], stroke: sel ? C.sel : C.cand, 'stroke-width': sel ? 0.22 : 0.12, 'stroke-linecap': 'round', 'pointer-events': 'none' }));
    });
  }
  updateMeasure();
}

let plBarOff = false;
function plActUpdate() {
  const bar = $pl('plActBar');
  if (!bar) return;
  const it = PL.items.find(x => x.id === plSel);
  bar.hidden = !it || !!plMode || plBarOff;
}
function itemSettingsOpen(it) {
  if (it.kind === 'tpl') tplSheet(it.type, it);
  else if (it.kind === 'text') textSheet(it);
  else elSheet(it.kind, it);
}
$pl('plActOpt').addEventListener('click', () => { const it = PL.items.find(x => x.id === plSel); if (it) itemSettingsOpen(it); });
$pl('plActDel').addEventListener('click', () => { if (plSel && confirm(tr('x_delAsk'))) deleteItem(plSel); });
$pl('plActMove').addEventListener('click', () => { plBarOff = true; plRender(); });
$pl('plActRot').addEventListener('click', () => { plBarOff = true; plRender(); });


function updateMeasure() {
  plActUpdate();
  const bar = $pl('plMeasure');
  if (!bar) return;
  bar.hidden = !plMode;
  if (!plMode) return;
  if (plMode === 'gaps') {
    const its = PL.items.filter(x => plSelGaps.includes(x.id));
    const total = its.reduce((a, o) => a + plSafe(o.w, 0) * plSafe(o.h, 0), 0);
    $pl('plMeasTxt').textContent = `${tr('x_gapsSel')} ${its.length} · ${tr('x_areaLbl')} ${total.toFixed(2)} m²`;
    return;
  }
  if (plMode === 'walls') {
    const eds = allEdges().filter(e => plSelEdges.includes(e.id));
    const total = eds.reduce((a, e) => a + wallArea(e), 0);
    $pl('plMeasTxt').textContent = `${tr('x_wallsSel')}${eds.length} · ${tr('x_areaLbl')}${total.toFixed(2)} m²`;
  } else {
    const total = PL.items.filter(x => x.kind === 'tpl' && plSelTpls.includes(x.id)).reduce((a, it) => a + plFloorArea(it), 0);
    $pl('plMeasTxt').textContent = `${tr('x_floorsSel')}${plSelTpls.length} · ${tr('x_areaLbl')}${total.toFixed(2)} m²`;
  }
}

// يضع العنصر الجديد في وسط الجزء المرئي
function plNextPos(L, W) {
  const vb = PL.vb || { x: 0, y: 0, w: 10, h: 8 };
  const cx = vb.x + vb.w / 2, cy = vb.y + vb.h / 2;
  return { x: Math.round((cx - plSafe(L, 0) / 2) * 100) / 100, y: Math.round((cy - plSafe(W, 0) / 2) * 100) / 100 };
}
function plFocusSel() {
  const it = PL.items.find(x => x.id === plSel);
  if (!it || !PL.vb) return;
  const b = plBounds();
  const cx = plSafe(it.x, 0), cy = plSafe(it.y, 0);
  setVB(cx - PL.vb.w / 2, cy - PL.vb.h / 2, PL.vb.w, PL.vb.h);
}

// ----- النوافذ المنبثقة -----
function openSheet(title, html) {
  const sh = $pl('plSheet');
  sh.innerHTML = `<div class="plBox"><div class="plTitle">${esc(title)}</div>${html}</div>`;
  sh.hidden = false;
}
function closeSheet() { const sh = $pl('plSheet'); sh.hidden = true; sh.innerHTML = ''; }
const plField = (id, label, val) => `<label class="plF">${label}<input id="${id}" type="number" min="0" step="0.01" value="${val}" dir="ltr"></label>`;
const plBtn = (act, attrs, text, cls) => `<button class="${cls || 'btn'}" data-act="${act}" ${attrs || ''}>${text}</button>`;

function tplSheet(type, it) {
  const isWall = type === 'wall';
  const tid = it ? it.id : '';
  const nameField = isWall ? '' : `<label class="plF">${tr('x_tplName')}<input id="plTplName" type="text" maxlength="30" value="${it && it.name ? esc(it.name) : ''}"></label>`;
  const html = nameField + (isWall
      ? plField('pL', tr('x_wallLen'), it ? it.L : '')
      : plField('pL', tr('x_len'), it ? it.L : '') + plField('pW', tr('x_wid'), it ? it.W : ''))
    + plField('pH', tr('x_hei'), it ? it.H : 2.7)
    + plBtn('saveTpl', `data-t="${type}" data-id="${tid}"`, tr('x_saveTpl'))
    + plBtn('close', '', tr('x_cancel'), 'btn2');
  openSheet(TPL_LABEL[type], html);
}
function tplChoiceSheet() {
  openSheet(tr('x_pickTpl'), `<div class="plGrid">
      ${plBtn('pickTpl', 'data-t="rect"', tr('x_rect'), 'btn2')}
      ${plBtn('pickTpl', 'data-t="wall"', tr('x_wall'), 'btn2')}
      ${plBtn('pickTpl', 'data-t="U"', tr('x_tplU'), 'btn2')}
      ${plBtn('pickTpl', 'data-t="L"', tr('x_tplL'), 'btn2')}
    </div>` + plBtn('close', '', tr('x_close'), 'btn2'));
}
function elSheet(kind, it) {
  const id = it ? it.id : '';
  const html = plField('eW', tr('x_wid'), it ? it.w : (kind === 'door' ? 0.9 : 1.2))
    + plField('eH', tr('x_hei'), it ? it.h : (kind === 'door' ? 2.1 : kind === 'cut' ? (Number(localStorage.getItem('cc_cut_h')) || 2.7) : 1.1))
    + plBtn('saveEl', `data-k="${kind}" data-id="${id}"`, tr('x_save'))
    + plBtn('close', '', tr('x_cancel'), 'btn2');
  openSheet(EL_LABEL[kind], html);
}
function textSheet(it) {
  const html = `<label class="plF">${tr('x_text')}<input id="tTxt" type="text" maxlength="40" value="${it ? esc(it.text) : ''}"></label>`
    + plBtn('saveText', `data-id="${it ? it.id : ''}"`, tr('x_save'))
    + plBtn('close', '', tr('x_cancel'), 'btn2');
  openSheet(tr('x_text'), html);
}
function itemMenu(it) {
  const hint = it.kind === 'win' || it.kind === 'door'
    ? tr('x_hintEl')
    : tr('x_hintTpl');
  openSheet(tr('x_options'), `<div style="font-size:12px;color:var(--muted);line-height:1.7;">${hint}</div>
    ${plBtn('itemSettings', `data-id="${it.id}"`, tr('x_settings'), 'btn2')}
    ${plBtn('itemDelete', `data-id="${it.id}"`, tr('x_del'), 'btn2')}
    ${plBtn('close', '', tr('x_close'), 'btn2')}`);
}
function sumSheet() {
  openSheet(tr('x_sum'), `${plBtn('measure', 'data-m="gaps"', tr('x_gapsArea'), 'btn2')}
    ${plBtn('measure', 'data-m="walls"', tr('x_wallsArea'), 'btn2')}
    ${plBtn('measure', 'data-m="floors"', tr('x_floorArea'), 'btn2')}
    ${plBtn('close', '', tr('x_close'), 'btn2')}`);
}
function deleteItem(id) {
  PL.items = PL.items.filter(x => x.id !== id && !(x.wall && x.wall.tid === id));
  if (plSel === id) plSel = null;
  plSelTpls = plSelTpls.filter(x => x !== id);
  plSelEdges = plSelEdges.filter(e => !e.startsWith(id + ':'));
  plSave(); plRender();
}

// ----- أحداث النوافذ -----
$pl('plSheet').addEventListener('click', e => {
  if (e.target === $pl('plSheet')) { closeSheet(); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'close') { closeSheet(); return; }
  if (act === 'pickTpl') { tplSheet(b.dataset.t, null); return; }
  if (act === 'measure') { closeSheet(); enterMeasure(b.dataset.m); return; }
  if (act === 'saveTpl') {
    const type = b.dataset.t;
    const L = plNum($pl('pL').value), H = plNum($pl('pH').value);
    const name = type === 'wall' ? '' : (($pl('plTplName').value || '').trim() || TPL_LABEL[type]);
    const W = type === 'wall' ? 0 : plNum($pl('pW').value);
    if (!(L > 0) || !(H > 0) || (type !== 'wall' && !(W > 0))) { alert(tr('x_badDims')); return; }
    const id = b.dataset.id ? Number(b.dataset.id) : 0;
    const it = id ? PL.items.find(x => x.id === id) : null;
    if (it) Object.assign(it, { L, W, H, type, name });
    else {
      const p = plNextPos(L, W);
      plSel = Date.now();
      PL.items.push({ id: plSel, kind: 'tpl', type, name, L, W, H, x: p.x, y: p.y, rot: 0 });
    }
    plSave(); closeSheet(); plRender(); plFocusSel(); plRender();
    return;
  }
  if (act === 'saveEl') {
    const kind = b.dataset.k;
    const w = plNum($pl('eW').value), h = plNum($pl('eH').value);
    if (!(w > 0) || !(h > 0)) { alert(tr('x_badDims')); return; }
    const id = b.dataset.id ? Number(b.dataset.id) : 0;
    const it = id ? PL.items.find(x => x.id === id) : null;
    if (it) Object.assign(it, { w, h });
    else {
      const p = plNextPos(w, 0);
      plSel = Date.now();
      PL.items.push({ id: plSel, kind, w, h, x: p.x, y: p.y, rot: 0, wall: null });
    }
    plSave(); closeSheet(); plRender(); plFocusSel(); plRender();
    return;
  }
  if (act === 'saveText') {
    const text = ($pl('tTxt').value || '').trim();
    if (!text) { alert(tr('x_writeText')); return; }
    const id = b.dataset.id ? Number(b.dataset.id) : 0;
    const it = id ? PL.items.find(x => x.id === id) : null;
    if (it) it.text = text;
    else {
      const p = plNextPos(0, 0);
      plSel = Date.now();
      PL.items.push({ id: plSel, kind: 'text', text, x: p.x, y: p.y, rot: 0 });
    }
    plSave(); closeSheet(); plRender();
    return;
  }
  if (act === 'itemSettings') {
    const it = PL.items.find(x => x.id === Number(b.dataset.id));
    if (!it) return;
    if (it.kind === 'tpl') tplSheet(it.type, it);
    else if (it.kind === 'text') textSheet(it);
    else elSheet(it.kind, it);
    return;
  }
  if (act === 'itemDelete') {
    const id = Number(b.dataset.id);
    if (!confirm(tr('x_delAsk'))) return;
    closeSheet(); deleteItem(id);
  }
});

// ----- أزرار الشريط والتكبير -----
$pl('plTplBtn').addEventListener('click', tplChoiceSheet);
$pl('plWinBtn').addEventListener('click', () => elSheet('win', null));
$pl('plDoorBtn').addEventListener('click', () => elSheet('door', null));
$pl('plTextBtn').addEventListener('click', () => textSheet(null));
$pl('plSumBtn').addEventListener('click', sumSheet);
$pl('plCutBtn').addEventListener('click', () => openSheet(tr('x_cutTitle'), plField('cL', tr('x_cutLen'), 1) + plField('cH', tr('x_cutHei'), Number(localStorage.getItem('cc_cut_h')) || 2.7) + plBtn('cutAdd', '', tr('x_fix'), 'btn') + plBtn('close', '', tr('x_cancel'), 'btn2')));
$pl('plSheet').addEventListener('click', e => {
  const b = e.target.closest('[data-act="cutAdd"]');
  if (!b) return;
  const L = plNum($pl('cL').value), H = plNum($pl('cH').value);
  if (!(L > 0) || !(H > 0)) { alert(tr('x_badCut')); return; }
  try { localStorage.setItem('cc_cut_h', String(H)); } catch (err) {}
  const p = plNextPos(L, 0);
  plSel = Date.now();
  PL.items.push({ id: plSel, kind: 'cut', w: L, h: H, x: p.x, y: p.y, rot: 0, wall: null });
  plSave(); closeSheet(); plRender(); plFocusSel(); plRender();
});
$pl('plBack').addEventListener('click', () => showPlanner(false));
$pl('plTheme').addEventListener('click', () => $pl('themeBtn').click());
$pl('plClear').addEventListener('click', () => {
  if (!PL.items.length || !confirm(tr('x_clearAsk'))) return;
  PL.items = []; plSel = null; plSelEdges = []; plSelTpls = []; plMode = null; PL.vb = null;
  plSave(); plRender();
});
function zoomAt(factor, fx, fy) {
  if (!PL.vb) plFit();
  const v = PL.vb;
  const nw = Math.max(2, Math.min(400, v.w / factor)), nh = v.h * (nw / v.w);
  const x = fx - (fx - v.x) * (nw / v.w), y = fy - (fy - v.y) * (nh / v.h);
  setVB(x, y, nw, nh);
  plRender();
}
function centerOfView() { const v = PL.vb || { x: 0, y: 0, w: 10, h: 8 }; return [v.x + v.w / 2, v.y + v.h / 2]; }
$pl('plZoomIn').addEventListener('click', () => { const [x, y] = centerOfView(); zoomAt(1.25, x, y); });
$pl('plZoomOut').addEventListener('click', () => { const [x, y] = centerOfView(); zoomAt(1 / 1.25, x, y); });

// ----- الحساب بالجدران أو الأسطح -----
function enterMeasure(mode) { plMode = mode; plSel = null; plSelEdges = []; plSelTpls = []; plSelGaps = []; plRender(); }
function exitMeasure() { plMode = null; plSelEdges = []; plSelTpls = []; plSelGaps = []; plRender(); }
$pl('plMeasDone').addEventListener('click', exitMeasure);
$pl('plMeasClear').addEventListener('click', () => { plSelEdges = []; plSelTpls = []; plRender(); });

// ----- الإحداثيات واللمس -----
function wpt(e) {
  const r = svg.getBoundingClientRect(), v = PL.vb;
  return [v.x + (e.clientX - r.left) / r.width * v.w, v.y + (e.clientY - r.top) / r.height * v.h];
}
function plDist() { const [a, b] = [...plPtrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; }
function openingCenter(it) {
  if (it.wall) { const p = attachedPose(it); if (p) return [p.cx, p.cy]; }
  return [plSafe(it.x, 0) + plSafe(it.w, 1) / 2, plSafe(it.y, 0) + THICK / 2];
}
function measureTap(e) {
  const [wx, wy] = wpt(e);
  if (plMode === 'gaps') {
    let best = null;
    PL.items.forEach(it => {
      if (!(it.kind === 'win' || it.kind === 'door' || it.kind === 'cut')) return;
      const c = openingCenter(it);
      const d = Math.hypot(c[0] - wx, c[1] - wy);
      const rad = Math.max(0.6, plSafe(it.w, 1) / 2);
      if (d <= rad && (!best || d < best.d)) best = { id: it.id, d };
    });
    if (best) plSelGaps = plSelGaps.includes(best.id) ? plSelGaps.filter(x => x !== best.id) : plSelGaps.concat(best.id);
    plRender();
    return;
  }
  if (plMode === 'walls') {
    let best = null;
    allEdges().forEach(ed => { const q = nearestOnEdge(ed, wx, wy); if (q.d <= TAP_M && (!best || q.d < best.d)) best = { id: ed.id, d: q.d }; });
    if (best) plSelEdges = plSelEdges.includes(best.id) ? plSelEdges.filter(x => x !== best.id) : plSelEdges.concat(best.id);
  } else {
    PL.items.forEach(it => {
      if (it.kind !== 'tpl') return;
      const [lx, ly] = toLocal(it, wx, wy);
      if (pointInPoly(lx, ly, localPoly(it))) plSelTpls = plSelTpls.includes(it.id) ? plSelTpls.filter(x => x !== it.id) : plSelTpls.concat(it.id);
    });
  }
  plRender();
}

let plBound = false;
function bindCanvas() {
  if (plBound) return;
  plBound = true;
  const s = ensureSvg();
  s.style.touchAction = 'none';
  s.addEventListener('pointerdown', e => {
    plBarOff = false;
    plPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    s.setPointerCapture(e.pointerId);
    if (plPtrs.size === 2) {
      plDrag = null; plPan = null;
      plPinch = { d0: plDist(), v0: { ...PL.vb } };
      return;
    }
    if (plMode) { plPan = { x: e.clientX, y: e.clientY, v0: { ...PL.vb }, measure: true, moved: false }; return; }
    const g = e.target.closest('g[data-id]');
    if (!g) { plSel = null; plPan = { x: e.clientX, y: e.clientY, v0: { ...PL.vb } }; plRender(); return; }
    const it = PL.items.find(x => x.id === Number(g.dataset.id));
    if (!it) return;
    plSel = it.id;
    const role = e.target.dataset.role;
    if (role === 'rot') {
      plDrag = { mode: 'rot', it };
    } else if (it.kind === 'win' || it.kind === 'door' || it.kind === 'cut') {
      const pose = it.wall ? attachedPose(it) : null;
      const w0 = plSafe(it.w, 1);
      const cxw = pose ? pose.cx : plSafe(it.x, 0) + w0 / 2, cyw = pose ? pose.cy : plSafe(it.y, 0) + THICK / 2;
      const [px0, py0] = wpt(e);
      plDrag = { mode: role === 'grip' ? 'grip' : 'tap', it, off: [px0 - cxw, py0 - cyw], sx: e.clientX, sy: e.clientY, moved: false };
    } else {
      plDrag = { mode: 'move', it, sx: e.clientX, sy: e.clientY, ox: plSafe(it.x, 0), oy: plSafe(it.y, 0), moved: false };
    }
    if (plDrag && plDrag.mode !== 'rot') {
      const dd = plDrag;
      dd.timer = setTimeout(() => { if (plDrag === dd && !dd.moved) { plDrag = null; itemMenu(dd.it); } }, 550);
    }
    e.preventDefault();
  });
  s.addEventListener('pointermove', e => {
    if (plPtrs.has(e.pointerId)) plPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const r = s.getBoundingClientRect();
    if (plPinch && plPtrs.size === 2) {
      const ratio = plDist() / plPinch.d0;
      const v0 = plPinch.v0;
      const nw = Math.max(2, Math.min(400, v0.w / ratio)), nh = v0.h * (nw / v0.w);
      const cx = v0.x + v0.w / 2, cy = v0.y + v0.h / 2;
      setVB(cx - nw / 2, cy - nh / 2, nw, nh);
      plRender();
      return;
    }
    if (plPan && !plDrag) {
      if (Math.abs(e.clientX - plPan.x) + Math.abs(e.clientY - plPan.y) > 6) plPan.moved = true;
      const dx = (e.clientX - plPan.x) / r.width * plPan.v0.w;
      const dy = (e.clientY - plPan.y) / r.height * plPan.v0.h;
      setVB(plPan.v0.x - dx, plPan.v0.y - dy, plPan.v0.w, plPan.v0.h);
      plRender();
      return;
    }
    if (!plDrag || plMode) return;
    const d = plDrag;
    if (d.mode === 'rot') {
      const [wx, wy] = wpt(e);
      const [cx, cy] = d.it.kind === 'tpl' ? toWorld(d.it, plHalf(d.it)[0], plHalf(d.it)[1]) : [plSafe(d.it.x, 0), plSafe(d.it.y, 0)];
      d.it.rot = Math.round((((Math.atan2(wy - cy, wx - cx) * 180 / Math.PI + 90) % 360) + 360) % 360 * 10) / 10;
      plRender();
      return;
    }
    if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 6) { d.moved = true; clearTimeout(d.timer); }
    if (d.mode === 'tap') return;
    const dxm = (e.clientX - (d.sx || 0)) / r.width * PL.vb.w, dym = (e.clientY - (d.sy || 0)) / r.height * PL.vb.h;
    if (d.mode === 'move') {
      d.it.x = Math.round((d.ox + dxm) * 100) / 100;
      d.it.y = Math.round((d.oy + dym) * 100) / 100;
      plRender();
      return;
    }
    // السحب بالمقبض: مركز العنصر يتبع الإصبع مع إزاحة المقبض
    const [px, py] = wpt(e);
    const wx = px - d.off[0], wy = py - d.off[1];
    const w = plSafe(d.it.w, 1);
    let best = null;
    allEdges().forEach(ed => { const q = nearestOnEdge(ed, wx, wy); if (q.d <= SNAP_M && (!best || q.d < best.d)) best = { ed, d: q.d, along: q.along }; });
    if (best) {
      const minT = Math.min(w / 2, best.ed.len / 2);
      const tT = Math.max(minT, Math.min(best.ed.len - minT, best.along));
      if (!plOverlaps(best.ed.id, tT, w, d.it.id)) d.it.wall = { tid: best.ed.tid, e: best.ed.e, t: tT };
    } else {
      d.it.wall = null;
      d.it.x = Math.round((wx - w / 2) * 100) / 100;
      d.it.y = Math.round((wy - THICK / 2) * 100) / 100;
    }
    plRender();
  });
  const end = e => {
    plPtrs.delete(e.pointerId);
    if (plPtrs.size === 0 && plPan && plPan.measure && !plPan.moved && !plPinch) measureTap(e);
    if (plPtrs.size < 2) plPinch = null;
    if (plPtrs.size === 0) plPan = null;
    if (!plDrag || plMode) return;
    const d = plDrag;
    plDrag = null;
    clearTimeout(d.timer);
    if (d.mode !== 'rot' && !d.moved) { plRender(); return; }
    if (d.mode === 'rot') {
      const k = Math.round(d.it.rot / 90) * 90;
      if (Math.abs(d.it.rot - k) < 6) d.it.rot = ((k % 360) + 360) % 360;
    }
    plSave(); plRender();
  };
  s.addEventListener('pointerup', end);
  s.addEventListener('pointercancel', end);
}

// ----- التنقل من الصفحة الأولى -----
function showPlanner(on) {
  if ($pl('goodsView')) $pl('goodsView').hidden = true;
  plPtrs.clear(); plPan = null; plPinch = null; plDrag = null;
  if (!on) { plMode = null; plSelEdges = []; plSelTpls = []; }
  $pl('plannerView').hidden = !on;
  $pl('priceView').hidden = true;
  $pl('calcView').hidden = on;
  if (on) { ensureSvg(); bindCanvas(); if (!PL.vb) plFit(); plRender(); }
  try { localStorage.setItem('cc_view', on ? 'planner' : 'calc'); } catch (e) {}
  window.scrollTo(0, 0);
}
$pl('goPlanner').addEventListener('click', () => { closePops(); showPlanner(true); });

// ----- بيانات الشركة والزبون (تظهر في الصورة والـ PDF) -----
function plInfoGet() {
  try { return Object.assign({ cname: '', cphone: '', uname: '', uphone: '' }, JSON.parse(localStorage.getItem('cc_plan_info') || '{}')); }
  catch (e) { return { cname: '', cphone: '', uname: '', uphone: '' }; }
}
function plInfoBind() {
  const map = { plCo: 'cname', plCoTel: 'cphone', plCu: 'uname', plCuTel: 'uphone' };
  const info = plInfoGet();
  Object.keys(map).forEach(id => {
    const el = $pl(id);
    if (!el) return;
    el.value = info[map[id]] || '';
    el.addEventListener('input', () => {
      const cur = plInfoGet();
      cur[map[id]] = el.value;
      try { localStorage.setItem('cc_plan_info', JSON.stringify(cur)); } catch (e) {}
    });
  });
}

// ----- تحميل المخطط صورة أو PDF (الرسم كما يظهر بالمتر) -----
async function planExport(kind) {
  if (!PL.items.length) { alert(tr('x_addFirst')); return; }
  const v = PL.vb || { w: 10, h: 8 };
  const b = plBounds();
  const pad = 1;
  const vx = b.minX - pad, vy = b.minY - pad - 1.6;
  const vw = Math.max(6, b.maxX - b.minX + 2 * pad), vh = Math.max(5, b.maxY - b.minY + 2 * pad) + 1.6;
  plExporting = true;
  const old = PL.vb;
  setVB(vx, vy, vw, vh);
  plRender();
  const clone = svg.cloneNode(true);
  plExporting = false;
  PL.vb = old;
  setVB(old.x, old.y, old.w, old.h);
  plRender();
  const W = 1200, H = Math.round(1200 * vh / vw);
  clone.setAttribute('width', W);
  clone.setAttribute('height', H);
  clone.setAttribute('xmlns', SVGNS);
  clone.insertBefore(svgEl('rect', { x: vx, y: vy, width: vw, height: vh, fill: '#ffffff' }), clone.firstChild);
  const info = plInfoGet(), fz = vw / 36;
  const put = (x, y, txt, anchor, weight) => {
    if (!txt) return;
    const t = svgEl('text', { x, y, 'font-size': fz, fill: '#1a1a1a', 'text-anchor': anchor, 'font-weight': weight || '400' });
    t.textContent = txt;
    clone.appendChild(t);
  };
  put(vx + 0.4, vy + 0.8, info.cname, 'start', '500');
  put(vx + 0.4, vy + 1.3, info.cphone ? tr('x_phoneLbl') + info.cphone : '', 'start');
  put(vx + vw - 0.4, vy + 0.8, info.uname ? tr('x_custLbl') + info.uname : '', 'end', '500');
  put(vx + vw - 0.4, vy + 1.3, info.uphone ? tr('x_custPhoneLbl') + info.uphone : '', 'end');
  const xml = new XMLSerializer().serializeToString(clone);
  const pre = isNative() ? null : window.open('about:blank', '_blank');
  try {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const c = document.createElement('canvas');
    c.width = W * 2; c.height = H * 2;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    const jpg = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
    let blob, name;
    if (kind === 'pdf') { blob = jpegToPdf(new Uint8Array(await jpg.arrayBuffer()), c.width, c.height); name = 'plan-maison.pdf'; }
    else { blob = jpg; name = 'plan-maison.jpg'; }
    if (isNative()) await shareNativeFile(blob, name);
    else openBlob(blob, pre);
  } catch (e) {
    if (pre) pre.close();
    alert(tr('x_fileErr') + (e && e.message ? e.message : String(e)));
  }
}
$pl('plJpg').addEventListener('click', () => planExport('jpg'));
$pl('plPdf').addEventListener('click', () => planExport('pdf'));

plInfoBind();
if (localStorage.getItem('cc_view') === 'planner') showPlanner(true);
