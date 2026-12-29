// ===== تسجيل الدخول للمشتركين (جلسة واحدة لكل حساب) =====
const sb = null; // قفل الدخول منزوع مؤقتا
let sigChannel = null;

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function newToken() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}

// قناة فورية: أي تغيير في الجلسة من لوحة التحكم يطلب تحققاً فورياً من التطبيق المفتوح
function startSignals(username) {
  try {
    if (sigChannel) sb.removeChannel(sigChannel);
    sigChannel = sb.channel('sig-' + username)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'session_signals', filter: 'username=eq.' + username },
        () => { verifySession(); })
      .subscribe();
  } catch (e) {}
}

function unlockApp(username) {
  document.getElementById('gate').hidden = true;
  document.getElementById('userName').textContent = username;
  document.getElementById('userBar').hidden = false;
  startSignals(username);
}

let deviceName = 'متصفح ويب';
async function getDeviceId() {
  try {
    if (isNative()) {
      const info = await Capacitor.Plugins.Device.getId();
      const more = await Capacitor.Plugins.Device.getInfo();
      deviceName = [more.manufacturer, more.model].filter(Boolean).join(' ') || 'هاتف أندرويد';
      if (info && info.identifier) return 'a-' + info.identifier;
    }
  } catch (e) {}
  try {
    let id = localStorage.getItem('cc_device');
    if (!id) {
      id = 'w-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
      localStorage.setItem('cc_device', id);
    }
    return id;
  } catch (e) {
    return 'w-' + Math.random().toString(36).slice(2);
  }
}

// يعيد 'ok' أو 'invalid' أو 'in_use'
async function checkLogin(user, codeHash, device, token, isLogin) {
  const { data, error } = await sb.rpc('verify_login', { p_username: user, p_code_hash: codeHash, p_device: device, p_device_name: deviceName, p_token: token || null, p_is_login: !!isLogin });
  if (error) throw error;
  return data;
}

function lockApp(message) {
  if (sigChannel) { try { sb.removeChannel(sigChannel); } catch (e) {} sigChannel = null; }
  try { localStorage.removeItem('cc_auth'); } catch (e) {}
  document.getElementById('userBar').hidden = true;
  document.getElementById('gate').hidden = false;
  document.getElementById('gateCode').value = '';
  document.getElementById('gateErr').textContent = message || '';
}

// يتحقق من الحساب مع الخادم عند توفر الإنترنت، ويخرج المستخدم إن انتهت صلاحيته أو أُوقف
async function verifySession() {
  return;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('cc_auth') || 'null'); } catch (e) {}
  if (!saved || !navigator.onLine) return;
  try {
    const r = await checkLogin(saved.u, saved.h, await getDeviceId(), saved.t, false);
    if (r === 'ok' || r === 'locked') return;
    lockApp(r === 'revoked' ? 'تم فك ربط هذا الجهاز أو تسجيل خروجك من مكان آخر، سجّل الدخول من جديد' : r === 'in_use'
      ? 'هذا الحساب مفعّل على جهاز آخر. سجّل الخروج من ذلك الجهاز أولاً'
      : 'انتهت صلاحية الحساب أو تم إيقافه، تواصل مع الإدارة');
  } catch (e) {
    // لا يوجد اتصال: يبقى الحساب مفتوحاً
  }
}

(async function restoreSession() {
  return;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('cc_auth') || 'null'); } catch (e) {}
  if (!saved) return;
  unlockApp(saved.u);
  await verifySession();
})();

setInterval(verifySession, 30 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) verifySession(); });

let gateFails = 0, gateUntil = 0;
document.getElementById('gateBtn').addEventListener('click', async () => {
  const user = document.getElementById('gateUser').value.trim().toLowerCase();
  const code = document.getElementById('gateCode').value.trim().toUpperCase();
  const err = document.getElementById('gateErr');
  if (!user || !code) { err.textContent = 'أدخل اسم المستخدم وكود التفعيل'; return; }
  if (Date.now() < gateUntil) {
    err.textContent = 'انتظر ' + Math.ceil((gateUntil - Date.now()) / 1000) + ' ثانية قبل المحاولة مجدداً';
    return;
  }
  if (CONFIG.SUPABASE_URL.includes('YOUR-PROJECT')) { err.textContent = 'إعدادات الخادم غير مكتملة في www/config.js'; return; }
  err.textContent = 'جارٍ التحقق...';
  try {
    const hash = await sha256Hex(code);
    const tok = newToken();
    const r = await checkLogin(user, hash, await getDeviceId(), tok, true);
    if (r === 'ok') {
      try { localStorage.setItem('cc_auth', JSON.stringify({ u: user, h: hash, t: tok })); } catch (e) {}
      err.textContent = '';
      gateFails = 0;
      unlockApp(user);
    } else if (r === 'in_use') {
      err.textContent = 'هذا الحساب مفعّل على جهاز آخر. سجّل الخروج من ذلك الجهاز أولاً';
    } else {
      gateFails++;
      if (gateFails >= 3) { gateUntil = Date.now() + 30000; gateFails = 0; }
      err.textContent = r === 'locked'
        ? 'تم تجاوز عدد المحاولات الخاطئة، حاول بعد 15 دقيقة'
        : 'بيانات الدخول غير صحيحة، أو انتهى الاشتراك، أو الحساب موقوف';
    }
  } catch (e) {
    err.textContent = 'تعذّر الاتصال بالخادم: ' + (e && e.message ? e.message : 'خطأ غير معروف');
  }
});

(function initTheme() {
  const btn = document.getElementById('themeBtn');
  let light = false;
  try { light = localStorage.getItem('cc_theme') === 'light'; } catch (e) {}
  const apply = on => {
    document.body.classList.toggle('light', on);
    btn.textContent = on ? '🌙 ليلي' : '☀️ نهاري';
  };
  apply(light);
  btn.addEventListener('click', () => {
    light = !light;
    apply(light);
    try { localStorage.setItem('cc_theme', light ? 'light' : 'dark'); } catch (e) {}
  });
})();

document.getElementById('logoutBtn').addEventListener('click', async () => {
  if (!navigator.onLine) { alert('تسجيل الخروج يتطلب اتصالاً بالإنترنت'); return; }
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('cc_auth') || 'null'); } catch (e) {}
  try {
    if (saved) {
      const { error } = await sb.rpc('logout_session', { p_username: saved.u, p_code_hash: saved.h, p_device: await getDeviceId(), p_token: saved.t });
      if (error) throw error;
    }
  } catch (e) {
    alert('تعذّر تسجيل الخروج، تحقق من الإنترنت وحاول مرة أخرى');
    return;
  }
  try { localStorage.removeItem('cc_auth'); } catch (e) {}
  document.getElementById('userBar').hidden = true;
  document.getElementById('gate').hidden = false;
  document.getElementById('gateCode').value = '';
  document.getElementById('gateErr').textContent = '';
});

const CFG = {
  baseDays: 14,
  daysPerM2: 0.2,
  extras: {
    d3:    { name: 'تصميم 3D',        cost: 0, days: 5 },
    platre: { name: 'Platre', cost: 0, days: 0 },
    elec: { name: 'Electricite', cost: 0, days: 0 },
    other: { name: 'عمل إضافي آخر', cost: 0, days: 0 }
  },
  customs: [],
  whatsapp: '213662376572'
};

const BRANCH_NAMES = ['Rouleau', 'Enduit fini', 'Satini', 'Khayal', 'placo semple b13', 'led profile', 'les spots', 'giclage ciment'];

// فروع يضيفها المشترك بنفسه، تُحفظ على الهاتف فقط، وتبقى بعد زر التحديث
function removedBranchNames() {
  try { return JSON.parse(localStorage.getItem('cc_removed_branches') || '[]'); } catch (e) { return []; }
}

function customBranchNames() {
  try { return JSON.parse(localStorage.getItem('cc_custom_branches') || '[]'); } catch (e) { return []; }
}

const BASE_UNITS = ['m²', 'm', 'unité'];
function priceItems() {
  try { return (JSON.parse(localStorage.getItem('cc_prices') || 'null') || {}).items || []; } catch (e) { return []; }
}
// قائمة الفروع الأساسية: فارغة للمستخدم الجديد، ومحفوظة كما هي لمن لديه بيانات سابقة
function baseNames() {
  try {
    const v = localStorage.getItem('cc_base_names');
    if (v !== null) return JSON.parse(v);
  } catch (e) {}
  return localStorage.getItem('cc_state') !== null ? BRANCH_NAMES.slice() : [];
}

function removedLinks() {
  try { return JSON.parse(localStorage.getItem('cc_removed_links') || '[]'); } catch (e) { return []; }
}
// فروع مرتبطة بقائمة الأسعار: تُنشأ من كل عمل، وتحمل اسمه ووحدته وسعره
function priceBranchesFor(existing) {
  const removed = removedLinks();
  return priceItems().filter(i => !removed.includes(i.id)).map(i => {
    const ex = existing.find(b => b.priceLink === i.id);
    if (ex) return Object.assign(ex, { name: i.name, unit: i.unit, price: i.price, custom: false });
    return { name: i.name, unit: i.unit, price: i.price, on: false, area: 50, customUnits: [], custom: false, priceLink: i.id };
  });
}
// يُستدعى بعد أي تغيير في قائمة الأسعار
function syncPriceBranches() {
  spaces.forEach(sp => {
    const active = sp.branches[sp.active];
    const renaming = sp.branches[sp.renaming];
    const fixed = sp.branches.filter(b => !b.priceLink);
    const linked = priceBranchesFor(sp.branches.filter(b => b.priceLink));
    sp.branches = fixed.concat(linked);
    sp.active = active ? sp.branches.indexOf(active) : -1;
    sp.renaming = renaming ? sp.branches.indexOf(renaming) : -1;
  });
  saveState();
  renderSpaces();
  updateTotals();
}

function newSpace(first) {
  const removed = removedBranchNames();
  const base = baseNames().filter(n => !removed.includes(n))
    .map(name => ({ name, on: false, area: 50, price: 800, unit: 'm²', customUnits: [], custom: false }));
  const own = customBranchNames()
    .map(name => ({ name, on: false, area: 50, price: 800, unit: 'm²', customUnits: [], custom: true }));
  return {
    title: '',
    collapsed: false,
    active: -1,
    renaming: -1,
    menuOpen: false,
    branches: base.concat(own, priceBranchesFor([]))
  };
}

const spaces = [newSpace(true)];
const $ = id => document.getElementById(id);
const fmt = n => n.toLocaleString('en-US') + ' DA';
const pct = (v, min, max) => ((v - min) / (max - min)) * 100;
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const shown = { total: 0, days: 0 };
const tokens = { total: 0, days: 0 };

const branchCost = b => b.on ? b.area * b.price : 0;
const spaceEl = si => document.querySelector(`.space[data-s="${si}"]`);
const q = (si, sel) => spaceEl(si).querySelector(sel);
const cur = si => spaces[si].branches[spaces[si].active];
const spaceLabel = si => 'فضاء ' + (si + 1) + (spaces[si].title.trim() ? ' - ' + spaces[si].title.trim() : '');

function calc() {
  let total = 0, days = CFG.baseDays;
  spaces.forEach(s => s.branches.forEach(b => {
    total += branchCost(b);
    if (b.on) days += b.area * CFG.daysPerM2;
  }));
  if ($('d3').checked)    { total += CFG.extras.d3.cost;    days += CFG.extras.d3.days; }
  ['platre', 'elec'].forEach(x => { if ($(x).checked) { total += CFG.extras[x].cost; days += CFG.extras[x].days; } });
  CFG.customs.forEach(c => { if (c.on) total += c.cost; });
  return { total, days: Math.ceil(days) };
}

function tween(key, to, el, formatter) {
  const from = shown[key];
  const id = ++tokens[key];
  const start = performance.now();
  const step = t => {
    if (tokens[key] !== id) return;
    const k = Math.min((t - start) / 600, 1);
    const e = 1 - Math.pow(1 - k, 3);
    const v = Math.round(from + (to - from) * e);
    el.textContent = formatter(v);
    shown[key] = v;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function updateTotals() {
  const { total, days } = calc();
  tween('total', total, $('total'), fmt);
  if (durMode === 'auto') tween('days', days, $('days'), n => n.toLocaleString('en-US'));
  else { tokens.days++; $('days').textContent = manFrom + ' – ' + manTo; }
}

function renderTopList() {
  if (!document.getElementById('tbList')) return;
  $('tbCount').textContent = spaces.length;
  $('tbList').innerHTML = spaces.length
    ? spaces.map((_, si) => `<button class="tbItem" data-s="${si}">${esc(spaceLabel(si))}</button>`).join('')
    : '<div class="tbEmpty">لا توجد فضاءات</div>';
}

function renderSpaces() {
  $('spaces').innerHTML = spaces.map((s, si) => `
    <section class="space ${s.collapsed ? 'collapsed' : ''}" data-s="${si}">
      <div class="spHead">
        <button class="spTog" aria-expanded="${!s.collapsed}" title="إظهار أو إخفاء الفروع"><span class="arrow">▾</span></button>
        <span class="spNum">فضاء ${si + 1}</span>
        <input class="spTitle" type="text" placeholder="عنوان الفضاء (اختياري)" maxlength="40" value="${esc(s.title)}">
        ${spaces.length > 1 ? '<button class="spDel" title="حذف الفضاء">×</button>' : ''}
      </div>
      <div class="spBody">
        <div class="sechead">
          <h2>الفروع</h2>
          <button class="acc" aria-expanded="false" aria-label="عرض قائمة الفروع"><span class="arrow">▾</span></button>
        </div>
        <div class="menu" hidden></div>
        <div class="branch detail" hidden>
          <label class="bhead">
            <input type="checkbox" class="dtoggle">
            <span class="check"></span>
            <span class="bname dname"></span><button class="unitBtn" type="button" title="Unité">📐</button>
            <span class="bsub dsub"></span>
          </label>
          <div class="unitPop" hidden></div>
          <div class="ctrl">
            <div class="dims">
              <label>الطول (م)<input type="number" min="0" step="0.1" class="dim" data-k="l"></label>
              <label>العرض (م)<input type="number" min="0" step="0.1" class="dim" data-k="w"></label>
              <label>خصم (م²)<input type="number" min="0" step="0.1" class="dim" data-k="d"></label>
            </div>
            <div class="netnote dnet"></div>
            <div class="row"><span class="lblSurf">المساحة</span><label class="manBtn"><input type="checkbox" class="manChk" data-k="area"><span>إدخال يدوي</span></label><b><span class="daV"></span><small class="dunit">m²</small></b></div>
            <input type="range" class="darea" min="0" max="1000" step="1">
            <div class="scale"><span>0</span><span>1000 م²</span></div>
          <div class="manRow"><span class="manFor"></span><input class="manIn" type="number" min="0" step="0.01" data-k="area" hidden></div>
            <div class="row"><span class="lblPrice">Prix / m² (DA)</span><label class="manBtn"><input type="checkbox" class="manChk" data-k="price"><span>إدخال يدوي</span></label><b><span class="dpV"></span><small>DA</small></b></div>
            <input type="range" class="dprice" min="0" max="10000" step="50">
            <div class="scale"><span>0</span><span>10000 DA</span></div>
          <div class="manRow"><span class="manFor"></span><input class="manIn" type="number" min="0" step="1" data-k="price" hidden></div>
          </div>
        </div>
      </div>
    </section>`).join('');
  spaces.forEach((_, si) => { renderMenu(si); renderDetail(si); });
  renderTopList();
  if (typeof refreshLabels === 'function') refreshLabels();
}

function setCollapsed(si, val) {
  spaces[si].collapsed = val;
  const el = spaceEl(si);
  el.classList.toggle('collapsed', val);
  el.querySelector('.spTog').setAttribute('aria-expanded', String(!val));
}

function commitRename(si) {
  const st = spaces[si];
  const inp = q(si, '.renInput');
  const v = inp ? inp.value.trim() : '';
  if (v) {
    const bRen = st.branches[st.renaming];
    const oldName = bRen.name;
    bRen.name = v;
    if (bRen.custom) spaces.forEach(sp => sp.branches.forEach(x => { if (x.custom && x.name === oldName) x.name = v; }));
  }
  st.renaming = -1;
  renderMenu(si);
  renderDetail(si);
}

function renderMenu(si) {
  const s = spaces[si];
  const menu = q(si, '.menu');
  menu.innerHTML = s.branches.map((b, i) => i === s.renaming
    ? `<div class="ren"><input class="renInput" type="text" maxlength="40" value="${esc(b.name)}"><button class="renSave" title="حفظ الاسم">💾</button></div>`
    : `<div class="mi ${i === s.active ? 'sel' : ''}" data-i="${i}">
      <span class="miName">${esc(b.name)}</span>
      <span class="mdot ${b.on ? 'on' : ''}">${b.on ? 'مفعّل ✓' : 'غير مفعّل'}</span>
      <span class="pen" data-i="${i}" title="تغيير الاسم">✎</span><span class="bdel" data-i="${i}" title="حذف الفرع">🗑</span>
    </div>`).join('') + '<button class="addBr" title="إضافة فرع جديد"><span class="plus">+</span><span>إضافة فرع جديد</span></button>';
  menu.hidden = !s.menuOpen;
  q(si, '.acc').setAttribute('aria-expanded', String(s.menuOpen));
  if (s.renaming >= 0) {
    const inp = menu.querySelector('.renInput');
    if (inp) { inp.focus(); inp.select(); }
  }
}

function syncSliders(si) {
  const b = cur(si);
  q(si, '.darea').style.setProperty('--p', pct(b.area, 0, 1000) + '%');
  q(si, '.dprice').style.setProperty('--p', pct(b.price, 0, 10000) + '%');
  const ai = q(si, '.manIn[data-k="area"]');
  if (ai && document.activeElement !== ai) ai.value = b.area;
  const pi = q(si, '.manIn[data-k="price"]');
  if (pi && document.activeElement !== pi) pi.value = b.price;
  spaceEl(si).querySelectorAll('.manFor').forEach(el => el.textContent = 'الفرع: ' + b.name);
  q(si, '.daV').textContent = b.area;
  q(si, '.dunit').textContent = b.unit || 'm²';
  q(si, '.dpV').textContent = b.price;
}

function renderUnitPop(si) {
  const b = cur(si);
  if (!b) return;
  const pop = spaceEl(si).querySelector('.unitPop');
  const all = BASE_UNITS.concat(b.customUnits || []);
  pop.innerHTML = all.map(u => `<div class="unitRow"><button class="unitOpt ${u === b.unit ? 'sel' : ''}" data-u="${esc(u)}">${esc(u)}</button>${BASE_UNITS.includes(u) ? '' : `<button class="unitDel" data-u="${esc(u)}" title="✕">✕</button>`}</div>`).join('')
    + '<div class="unitRow"><input class="unitIn" type="text" placeholder="Autre (écrire)" maxlength="12"><button class="unitAddBtn" type="button">OK</button></div>';
}

function updateDetailOut(si) {
  const b = cur(si);
  if (!b) return;
  spaceEl(si).querySelector('.detail').classList.toggle('on', b.on);
  q(si, '.dnet').textContent = (b.l != null && b.w != null) ? 'الصافي: ' + b.area + ' م²' : '';
  q(si, '.dsub').textContent = b.on ? fmt(branchCost(b)) : '';
  updateTotals();
}

function renderDetail(si) {
  const s = spaces[si];
  const detail = spaceEl(si).querySelector('.detail');
  detail.hidden = s.active < 0;
  if (s.active < 0) return;
  const b = cur(si);
  q(si, '.dname').textContent = b.name;
  q(si, '.dtoggle').checked = b.on;
  q(si, '.dim[data-k="l"]').value = b.l ?? '';
  q(si, '.dim[data-k="w"]').value = b.w ?? '';
  q(si, '.dim[data-k="d"]').value = b.d ?? '';
  q(si, '.darea').value = b.area;
  q(si, '.dprice').value = b.price;
  q(si, '.manIn[data-k="area"]').hidden = false;
  q(si, '.manIn[data-k="price"]').hidden = false;
  syncSliders(si);
  updateDetailOut(si);
}

if ($('tbBtn')) $('tbBtn').addEventListener('click', () => {
  const open = $('tbBtn').getAttribute('aria-expanded') !== 'true';
  $('tbBtn').setAttribute('aria-expanded', String(open));
  $('tbList').hidden = !open;
});

if ($('tbList')) $('tbList').addEventListener('click', e => {
  const item = e.target.closest('.tbItem');
  if (!item) return;
  const si = +item.dataset.s;
  setCollapsed(si, false);
  $('tbList').hidden = true;
  $('tbBtn').setAttribute('aria-expanded', 'false');
  spaceEl(si).scrollIntoView({ behavior: 'smooth', block: 'center' });
});

$('spaces').addEventListener('click', e => {
  const sp = e.target.closest('.space');
  if (!sp) return;
  const si = +sp.dataset.s;
  const s = spaces[si];
  if (e.target.closest('.addBr')) {
    const newIdx = s.branches.length;
    spaces.forEach(sp => sp.branches.push({ name: 'فرع جديد', on: false, area: 50, price: 800, unit: 'm²', customUnits: [], custom: true }));
    s.renaming = newIdx;
    s.menuOpen = true;
    renderSpaces();
    renderMenu(si);
    updateTotals();
    return;
  }
  if (e.target.closest('.renSave')) { commitRename(si); return; }
  if (e.target.closest('.ren')) return;
  const bdel = e.target.closest('.bdel');
  if (bdel) {
    const bb = s.branches[+bdel.dataset.i];
    if (!bb || !confirm('حذف الفرع "' + bb.name + '"؟')) return;
    if (bb.priceLink) {
      const rl = removedLinks();
      if (!rl.includes(bb.priceLink)) rl.push(bb.priceLink);
      try { localStorage.setItem('cc_removed_links', JSON.stringify(rl)); } catch (err) {}
    }
    if (!bb.custom && !bb.priceLink) {
      const removed = removedBranchNames();
      if (!removed.includes(bb.name)) removed.push(bb.name);
      try { localStorage.setItem('cc_removed_branches', JSON.stringify(removed)); } catch (err) {}
    }
    spaces.forEach(sp => {
      const idx = sp.branches.findIndex(x => (bb.priceLink ? x.priceLink === bb.priceLink : (x.name === bb.name && !!x.custom === !!bb.custom)));
      if (idx < 0) return;
      sp.branches.splice(idx, 1);
      if (sp.active === idx) sp.active = -1; else if (sp.active > idx) sp.active--;
      if (sp.renaming === idx) sp.renaming = -1; else if (sp.renaming > idx) sp.renaming--;
    });
    renderSpaces();
    updateTotals();
    return;
  }
  const pen = e.target.closest('.pen');
  if (pen) { s.renaming = +pen.dataset.i; renderMenu(si); return; }
  if (e.target.closest('.unitBtn')) {
    e.preventDefault();
    if (spaces[si].active < 0) return;
    const pop = sp.querySelector('.unitPop');
    pop.hidden = !pop.hidden;
    renderUnitPop(si);
    return;
  }
  if (e.target.closest('.unitOpt')) {
    e.preventDefault();
    cur(si).unit = e.target.closest('.unitOpt').dataset.u;
    sp.querySelector('.unitPop').hidden = true;
    syncSliders(si);
    updateDetailOut(si);
    return;
  }
  if (e.target.closest('.unitDel')) {
    e.preventDefault();
    const b = cur(si);
    const u = e.target.closest('.unitDel').dataset.u;
    b.customUnits = (b.customUnits || []).filter(x => x !== u);
    if (b.unit === u) b.unit = 'm²';
    renderUnitPop(si);
    syncSliders(si);
    updateDetailOut(si);
    return;
  }
  if (e.target.closest('.unitAddBtn')) {
    e.preventDefault();
    const b = cur(si);
    const v = (sp.querySelector('.unitIn').value || '').trim();
    if (!v) return;
    if (!BASE_UNITS.includes(v)) {
      b.customUnits = b.customUnits || [];
      if (!b.customUnits.includes(v)) b.customUnits.push(v);
    }
    b.unit = v;
    sp.querySelector('.unitPop').hidden = true;
    syncSliders(si);
    updateDetailOut(si);
    return;
  }
  if (e.target.closest('.spTog')) {
    setCollapsed(si, !s.collapsed);
    return;
  }
  if (e.target.closest('.acc')) {
    s.menuOpen = !s.menuOpen;
    renderMenu(si);
    return;
  }
  const mi = e.target.closest('.mi');
  if (mi) {
    s.active = +mi.dataset.i;
    spaceEl(si).querySelectorAll('.manIn').forEach(i => i.hidden = true);
  spaceEl(si).querySelectorAll('.manChk').forEach(c => c.checked = false);
  spaceEl(si).querySelectorAll('.darea, .dprice').forEach(r => r.disabled = false);
    s.menuOpen = false;
    renderMenu(si);
    renderDetail(si);
    return;
  }
  if (e.target.closest('.spDel')) {
    spaces.splice(si, 1);
    renderSpaces();
    updateTotals();
  }
});

$('spaces').addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.classList.contains('renInput')) {
    commitRename(+e.target.closest('.space').dataset.s);
  }
});

$('spaces').addEventListener('change', e => {
  if (e.target.classList.contains('manChk')) {
    const sp = e.target.closest('.space');
    const si = +sp.dataset.s;
    const k = e.target.dataset.k;
    const on = e.target.checked;
    const inp = sp.querySelector(`.manIn[data-k="${k}"]`);
    const rng = sp.querySelector(k === 'area' ? '.darea' : '.dprice');
    inp.hidden = !on;
    rng.disabled = on;
    if (on) {
      const b = cur(si);
      inp.value = k === 'area' ? b.area : b.price;
      inp.focus();
    }
    return;
  }
  const sp = e.target.closest('.space');
  if (!sp || !e.target.classList.contains('dtoggle')) return;
  const si = +sp.dataset.s;
  const b = cur(si);
  if (!b) return;
  b.on = e.target.checked;
  renderMenu(si);
  updateDetailOut(si);
});

$('spaces').addEventListener('input', e => {
  const sp = e.target.closest('.space');
  if (!sp) return;
  const si = +sp.dataset.s;
  const t = e.target;
  if (t.classList.contains('spTitle')) {
    spaces[si].title = t.value;
    renderTopList();
    return;
  }
  const b = cur(si);
  if (!b) return;
  if (t.classList.contains('manIn')) {
    const v = Math.max(0, Math.round((+t.value || 0) * 100) / 100);
    if (t.dataset.k === 'area') { b.area = v; q(si, '.darea').value = v; }
    else { b.price = v; q(si, '.dprice').value = v; }
    syncSliders(si);
    updateDetailOut(si);
  } else if (t.classList.contains('dim')) {
    const k = t.dataset.k;
    b[k] = t.value === '' ? undefined : +t.value;
    if (b.l != null && b.w != null) {
      const net = Math.max(0, b.l * b.w - (b.d || 0));
      b.area = Math.max(0, Math.round(net * 100) / 100);
      q(si, '.darea').value = b.area;
      syncSliders(si);
      q(si, '.manChk[data-k="area"]').checked = true;
      q(si, '.manIn[data-k="area"]').hidden = false;
      q(si, '.darea').disabled = true;
    }
    updateDetailOut(si);
  } else if (t.classList.contains('darea')) {
    b.area = +t.value;
    syncSliders(si);
    updateDetailOut(si);
  } else if (t.classList.contains('dprice')) {
    b.price = +t.value;
    syncSliders(si);
    updateDetailOut(si);
  }
});

$('addSpace').addEventListener('click', () => {
  spaces.push(newSpace(false));
  renderSpaces();
  updateTotals();
  spaceEl(spaces.length - 1).scrollIntoView({ behavior: 'smooth', block: 'center' });
});

let durMode = 'auto', manFrom = 0, manTo = 0;
$('durBtn').addEventListener('click', () => {
  if (durMode === 'auto') {
    const { days } = calc();
    manFrom = days;
    manTo = days;
    $('durFrom').value = manFrom;
    $('durTo').value = manTo;
    durMode = 'manual';
    $('durBtn').textContent = '⚙ آلي';
    $('durMan').hidden = false;
  } else {
    durMode = 'auto';
    $('durBtn').textContent = '✎ يدوي';
    $('durMan').hidden = true;
  }
  updateTotals();
});
$('durFrom').addEventListener('input', e => { manFrom = +e.target.value || 0; updateTotals(); });
$('durTo').addEventListener('input', e => { manTo = +e.target.value || 0; updateTotals(); });

function renderExtraCosts() {
  ['d3', 'platre', 'elec'].forEach(x => {
    document.getElementById(x + 'Cost').textContent = '+' + CFG.extras[x].cost.toLocaleString('en-US') + ' DA';
  });
}

function commitExtra(x) {
  const inp = document.querySelector(`.exIn[data-x="${x}"]`);
  const v = +inp.value;
  if (inp.value !== '' && v >= 0) CFG.extras[x].cost = v;
  document.querySelector(`.exEdit[data-x="${x}"]`).hidden = true;
  renderExtraCosts();
  updateTotals();
}

document.querySelector('.extras').addEventListener('click', e => {
  const xd = e.target.closest('.xDel');
  if (xd) {
    if (!confirm('حذف هذا العمل من القائمة؟')) return;
    const removed = removedExtras();
    if (!removed.includes(xd.dataset.x)) removed.push(xd.dataset.x);
    try { localStorage.setItem('cc_removed_extras', JSON.stringify(removed)); } catch (err) {}
    applyRemovedExtras();
    updateTotals();
    return;
  }
  const pen = e.target.closest('.penBtn');
  if (pen) {
    e.preventDefault();
    const x = pen.dataset.x;
    const row = document.querySelector(`.exEdit[data-x="${x}"]`);
    row.hidden = !row.hidden;
    const inp = row.querySelector('.exIn');
    inp.value = CFG.extras[x].cost;
    if (!row.hidden) inp.focus();
    return;
  }
  const save = e.target.closest('.saveBtn');
  if (save) commitExtra(save.dataset.x);
});

document.querySelector('.extras').addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.classList.contains('exIn')) commitExtra(e.target.dataset.x);
});

renderExtraCosts();

$('d3').addEventListener('change', updateTotals);
['platre', 'elec'].forEach(x => $(x).addEventListener('change', updateTotals));
$('other').addEventListener('change', e => { $('otherBox').hidden = !e.target.checked; updateTotals(); });
$('otherName').addEventListener('input', e => { CFG.extras.other.name = e.target.value.trim() || 'عمل إضافي آخر'; });
let customSeq = 0;
function removedExtras() {
  try { return JSON.parse(localStorage.getItem('cc_removed_extras') || '[]'); } catch (e) { return []; }
}
function applyRemovedExtras() {
  removedExtras().forEach(x => {
    const row = document.querySelector('.extra[data-x="' + x + '"]');
    const ex = document.querySelector('.exEdit[data-x="' + x + '"]');
    if (row) row.hidden = true;
    if (ex) ex.hidden = true;
    const cb = $(x);
    if (cb) cb.checked = false;
  });
}
function renderCustoms() {
  $('customList').innerHTML = CFG.customs.map(c => `<div class="extra" data-c="${c.id}"><label class="exMain"><input type="checkbox" data-c="${c.id}" ${c.on ? 'checked' : ''}><span class="check"></span><span class="label">${esc(c.name)}</span></label><span class="cost">${esc(fmt(c.cost).replace(' DA', ''))} DA</span><button class="cEdit" data-id="${c.id}" title="تعديل">✎</button><button class="cDel" data-id="${c.id}" title="حذف">🗑</button></div>`).join('');
}
$('customList').addEventListener('change', e => {
  const c = CFG.customs.find(x => String(x.id) === e.target.dataset.c);
  if (!c) return;
  c.on = e.target.checked;
  updateTotals();
});
let editCustomId = null;
$('customList').addEventListener('click', e => {
  const ed = e.target.closest('.cEdit');
  const dl = e.target.closest('.cDel');
  if (ed) {
    const c = CFG.customs.find(x => String(x.id) === ed.dataset.id);
    if (!c) return;
    editCustomId = c.id;
    $('otherBox').hidden = false;
    $('other').checked = true;
    $('otherName').value = c.name;
    $('otherPrice').value = c.cost;
    $('otherName').focus();
    return;
  }
  if (dl) {
    const c = CFG.customs.find(x => String(x.id) === dl.dataset.id);
    if (!c || !confirm('حذف "' + c.name + '" من القائمة؟')) return;
    CFG.customs = CFG.customs.filter(x => x !== c);
    if (editCustomId === c.id) {
      editCustomId = null;
      $('otherName').value = '';
      $('otherPrice').value = '';
    }
    renderCustoms();
    updateTotals();
  }
});
$('otherSave').addEventListener('click', () => {
  const name = $('otherName').value.trim() || 'عمل إضافي آخر';
  const cost = +$('otherPrice').value || 0;
  if (editCustomId !== null) {
    const c = CFG.customs.find(x => x.id === editCustomId);
    if (c) { c.name = name; c.cost = cost; }
    editCustomId = null;
  } else {
    CFG.customs.push({ id: ++customSeq, name, cost, on: true });
  }
  $('otherName').value = '';
  $('otherPrice').value = '';
  renderCustoms();
  updateTotals();
});

(() => {
  const name = $('name').value.trim();
  const phone = $('phone').value.replace(/[\s-]/g, '');
  const err = $('err');
  if (name.length < 2) { err.textContent = 'يرجى كتابة الاسم الكامل'; return; }
  if (!/^(0|213)?[5-7]\d{8}$/.test(phone)) { err.textContent = 'يرجى إدخال رقم هاتف جزائري صحيح'; return; }

  const groups = spaces
    .map((s, si) => ({ si, act: s.branches.filter(b => b.on) }))
    .filter(g => g.act.length);
  if (!groups.length) { err.textContent = 'يرجى تفعيل فرع واحد على الأقل'; return; }
  err.textContent = '';

  const { total, days } = calc();
  const lines = ['مرحباً، أعتمد هذه المقايسة 📋', '', '👤 الاسم: ' + name, '📞 الهاتف: ' + phone];
  groups.forEach(g => {
    lines.push('', '📍 ' + spaceLabel(g.si));
    g.act.forEach(b => {
      const dims = (b.l != null && b.w != null) ? ' [' + b.l + ' × ' + b.w + (b.d ? ' − ' + b.d : '') + ']' : '';
      lines.push('• ' + b.name + dims + ': ' + b.area + ' م² × ' + b.price.toLocaleString('en-US') + ' DA = ' + fmt(branchCost(b)));
    });
  });
  if ($('d3').checked) lines.push('➕ ' + CFG.extras.d3.name + ': 30,000 DA');
  if ($('smart').checked) lines.push('➕ ' + CFG.extras.smart.name + ': 40,000 DA');
  lines.push('', '💰 السعر النهائي: ' + fmt(total), '⏱ مدة التنفيذ المتوقعة: ' + days + ' يوم');

  window.open('https://wa.me/' + CFG.whatsapp + '?text=' + encodeURIComponent(lines.join('\n')), '_blank', 'noopener');
});

// ===== حفظ البيانات تلقائياً على الجهاز =====
let resetting = false;
function collectState() {
  return {
    v: 1,
    spaces: spaces.map(s => ({
      title: s.title,
      collapsed: s.collapsed,
      active: s.active,
      branches: s.branches.map(b => ({ name: b.name, on: b.on, area: b.area, price: b.price, l: b.l, w: b.w, d: b.d, unit: b.unit, customUnits: b.customUnits, custom: !!b.custom }))
    })),
    extras: { d3: CFG.extras.d3.cost, platre: CFG.extras.platre.cost, elec: CFG.extras.elec.cost, other: CFG.extras.other.cost },
    checks: ['d3', 'platre', 'elec', 'other'].map(id => $(id).checked),
    customs: CFG.customs,
    customSeq,
    dur: { mode: durMode, from: manFrom, to: manTo },
    company: { name: $('coName').value, phone: $('coPhone').value },
    customer: { name: $('cuName').value, phone: $('cuPhone').value },
    other: { name: $('otherName').value, price: $('otherPrice').value }
  };
}

function saveState() {
  if (resetting) return;
  try {
    const names = spaces[0] ? spaces[0].branches.filter(x => !x.custom && !x.priceLink).map(x => x.name) : baseNames();
    localStorage.setItem('cc_base_names', JSON.stringify(names));
  } catch (e) {}
  try { localStorage.setItem('cc_state', JSON.stringify(collectState())); } catch (e) {}
}

// يضمن أن القائمة الأساسية تضم كل الفروع الافتراضية الحالية (ما لم يحذفها المشترك)،
// مع الحفاظ على إعدادات كل فرع موجود، وعلى الفروع التي أضافها المشترك
function reconcileBranches(branches) {
  const removed = removedBranchNames();
  const names = baseNames().filter(n => !removed.includes(n));
  const customs = branches.filter(b => b.custom);
  const base = names.map(n =>
    branches.find(b => !b.custom && b.name === n) ||
    { name: n, on: false, area: 50, price: 800, unit: 'm²', customUnits: [], custom: false });
  return base.concat(customs, priceBranchesFor(branches));
}

function loadState() {
  let st = null;
  try { st = JSON.parse(localStorage.getItem('cc_state') || 'null'); } catch (e) {}
  if (!st || !Array.isArray(st.spaces) || !st.spaces.length) return;
  spaces.length = 0;
  st.spaces.forEach(s => {
    spaces.push({
      title: s.title || '',
      collapsed: !!s.collapsed,
      active: typeof s.active === 'number' ? s.active : -1,
      renaming: -1,
      menuOpen: false,
      branches: reconcileBranches((s.branches || []).map(b => ({ name: b.name, on: !!b.on, area: b.area, price: b.price, l: b.l, w: b.w, d: b.d, unit: b.unit || 'm²', customUnits: b.customUnits || [], custom: !!b.custom })))
    });
  });
  CFG.extras.d3.cost = st.extras.d3;
  CFG.extras.platre.cost = st.extras.platre;
  CFG.extras.elec.cost = st.extras.elec;
  CFG.extras.other.cost = st.extras.other;
  CFG.customs.length = 0;
  (st.customs || []).forEach(c => CFG.customs.push(c));
  customSeq = st.customSeq || 0;
  ['d3', 'platre', 'elec', 'other'].forEach((id, i) => { $(id).checked = !!st.checks[i]; });
  $('otherBox').hidden = !$('other').checked;
  $('otherName').value = st.other.name || '';
  $('otherPrice').value = st.other.price || '';
  $('coName').value = st.company.name || '';
  $('coPhone').value = st.company.phone || '';
  $('cuName').value = st.customer.name || '';
  $('cuPhone').value = st.customer.phone || '';
  if (st.dur && st.dur.mode === 'manual') {
    durMode = 'manual';
    manFrom = st.dur.from; manTo = st.dur.to;
    $('durFrom').value = manFrom; $('durTo').value = manTo;
    $('durBtn').textContent = '⚙ آلي';
    $('durMan').hidden = false;
  }
  renderExtraCosts();
  renderCustoms();
}

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveState, 200);
}
['input', 'change', 'click'].forEach(ev => document.addEventListener(ev, scheduleSave));
document.addEventListener('visibilitychange', () => { if (document.hidden) saveState(); });
window.addEventListener('pagehide', saveState);

document.getElementById('resetBtn').addEventListener('click', () => {
  resetting = true;
  try {
    const own = [];
    spaces.forEach(s => s.branches.forEach(b => {
      if (b.custom && !own.includes(b.name)) own.push(b.name);
    }));
    localStorage.setItem('cc_custom_branches', JSON.stringify(own));
    localStorage.removeItem('cc_state');
  } catch (e) {}
  location.reload();
});

loadState();
applyRemovedExtras();
renderSpaces();
updateTotals();

function buildInvoice() {
  const groups = spaces.map((s, si) => ({ si, act: s.branches.filter(b => b.on) })).filter(g => g.act.length);
  const { total, days } = calc();
  const durTxt = durMode === 'manual' ? manFrom + ' – ' + manTo : days;
  const today = new Date();
  const pad = n => String(n).padStart(2, '0');
  const invNo = 'INV-' + today.getFullYear() + pad(today.getMonth() + 1) + pad(today.getDate()) + '-' + Math.floor(1000 + Math.random() * 9000);
  const date = today.toLocaleDateString('en-GB');
  const coName = esc($('coName').value.trim() || 'شركة الديكور');
  const coPhone = esc($('coPhone').value.trim() || '—');
  const custName = esc($('cuName').value.trim() || '—');
  const custPhone = esc($('cuPhone').value.trim() || '—');

  let rows = '';
  groups.forEach(g => {
    const sub = g.act.reduce((a, b) => a + branchCost(b), 0);
    rows += `<tr class="sp"><td colspan="3">${esc(spaceLabel(g.si))}</td><td class="num">${fmt(sub)}</td></tr>`;
    g.act.forEach(b => {
      const dims = '';
      rows += `<tr><td>${esc(b.name)}</td><td class="num">${b.area} ${b.unit || 'm²'}${dims}</td><td class="num">${b.price.toLocaleString('en-US')} DA</td><td class="num">${fmt(branchCost(b))}</td></tr>`;
    });
  });
  const exChecked = ['d3', 'platre', 'elec'].filter(x => $(x).checked);
  const exCustom = CFG.customs.filter(c => c.on);
  const exTotal = exChecked.reduce((a, x) => a + CFG.extras[x].cost, 0) + exCustom.reduce((a, c) => a + c.cost, 0);
  if (exChecked.length || exCustom.length) rows += `<tr class="sp"><td colspan="3">أعمال إضافية عامة</td><td class="num">${fmt(exTotal)}</td></tr>`;
  if ($('d3').checked) rows += `<tr><td>${CFG.extras.d3.name}</td><td class="num">—</td><td class="num">—</td><td class="num">${fmt(CFG.extras.d3.cost)}</td></tr>`;
  ['platre', 'elec'].forEach(x => { if ($(x).checked) rows += `<tr><td>${CFG.extras[x].name}</td><td class="num">—</td><td class="num">—</td><td class="num">${fmt(CFG.extras[x].cost)}</td></tr>`; });
  CFG.customs.forEach(c => { if (c.on) rows += `<tr><td>${esc(c.name)}</td><td class="num">—</td><td class="num">—</td><td class="num">${fmt(c.cost)}</td></tr>`; });

  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>فاتورة ${invNo}</title>
<link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;700;800&display=swap" rel="stylesheet">
<style>
body{font-family:'Tajawal',Arial,sans-serif;color:#1a1a1a;margin:0;padding:36px;background:#fff}
.head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #d4af37;padding-bottom:16px}
.brand{font-size:24px;font-weight:800;color:#8a6d12}
.meta{font-size:13px;color:#555;text-align:left;direction:ltr;line-height:1.7}
.client{margin-top:18px;font-size:14px;line-height:1.9;background:#faf8f2;border-radius:10px;padding:12px 16px}
.client b{color:#8a6d12}
table{width:100%;border-collapse:collapse;margin-top:18px;font-size:14px}
th{background:#1a1a1a;color:#f5d77a;padding:10px;text-align:right;font-weight:700}
td{padding:9px 10px;border-bottom:1px solid #eee}
tr.sp td{background:#faf6e8;font-weight:800;color:#8a6d12}
.num{text-align:left;direction:ltr;font-variant-numeric:tabular-nums}
.totals{margin-top:20px;margin-inline-start:auto;width:340px}
.totals div{display:flex;justify-content:space-between;padding:6px 0;font-size:14px}
.grand{border-top:2px solid #d4af37;margin-top:6px;padding-top:10px;font-size:20px;font-weight:800;color:#8a6d12}
.note{margin-top:36px;font-size:12px;color:#777;text-align:center;line-height:1.7}
@media print{body{padding:12px}@page{size:A4;margin:12mm}}
</style></head><body>
<div class="head">
  <div class="brand">${coName}<br><span style="font-size:14px;font-weight:500;color:#555">فاتورة تقديرية</span><br><span style="font-size:14px;font-weight:500;color:#1a1a1a">الزبون: ${custName} — <span dir="ltr">${custPhone}</span></span></div>
  <div class="meta">Invoice: ${invNo}<br>Date: ${date}<br>Tel: ${coPhone}</div>
</div>

<table>
  <thead><tr><th>الفرع</th><th>المساحة</th><th>سعر المتر</th><th>المبلغ</th></tr></thead>
  <tbody>${rows}</tbody>
</table>
<div class="totals">
  <div><span>عدد الفضاءات</span><span>${groups.length}</span></div>
  <div><span>مدة التنفيذ المتوقعة</span><span>${durTxt} يوم</span></div>
  <div class="grand"><span>المجموع الإجمالي</span><span class="num">${fmt(total)}</span></div>
</div>
<div class="note">هذه فاتورة تقديرية قابلة للتعديل حسب المعاينة الميدانية.</div>
</body></html>`;
}

(() => {
  const err = $('err');
  const digits = $('custPhone').value.replace(/\D/g, '');
  const intl = digits.startsWith('0') ? '213' + digits.slice(1) : digits;
  if (!/^213[5-7]\d{8}$/.test(intl)) { err.textContent = 'يرجى إدخال رقم واتساب الزبون بشكل صحيح'; return; }
  if (!spaces.some(s => s.branches.some(b => b.on))) { err.textContent = 'يرجى تفعيل فرع واحد على الأقل'; return; }
  const { total } = calc();
  const co = $('coName').value.trim() || 'شركة الديكور';
  const msg = ['مرحباً 👋', 'يسعدنا إرسال الفاتورة التقديرية من ' + co + '.', '💰 المجموع الإجمالي: ' + fmt(total), '', 'ستجدون ملف الفاتورة PDF في المحادثة.'].join('\n');
  $('pdf').click();
  window.open('https://wa.me/' + intl + '?text=' + encodeURIComponent(msg), '_blank', 'noopener');
});

async function invoiceCanvas() {
  if (typeof html2canvas === 'undefined') throw new Error('مكتبة تحويل الفاتورة لم تُحمَّل، تحقق من اتصال الإنترنت');
  const doc = buildInvoice();
  const css = ((doc.match(/<style>([\s\S]*?)<\/style>/) || [, ''])[1]).replace(/body\{/g, '#invCap{');
  const bodyHtml = (doc.match(/<body>([\s\S]*)<\/body>/) || [, ''])[1];
  const style = document.createElement('style');
  style.textContent = css;
  const wrap = document.createElement('div');
  wrap.id = 'invCap';
  wrap.style.cssText = 'position:fixed;left:0;top:0;z-index:-1;width:820px;background:#ffffff;color:#1a1a1a;direction:rtl';
  wrap.innerHTML = bodyHtml;
  document.head.appendChild(style);
  document.body.appendChild(wrap);
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    return await html2canvas(wrap, { scale: 2, backgroundColor: '#ffffff', width: 820, windowWidth: 820 });
  } finally {
    wrap.remove();
    style.remove();
  }
}

async function invoiceJpeg() {
  const c = await invoiceCanvas();
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
  return { blob, w: c.width, h: c.height };
}

function jpegToPdf(bytes, w, h) {
  const enc = new TextEncoder();
  const W = (w * 0.75).toFixed(2), H = (h * 0.75).toFixed(2);
  const parts = [], offs = {};
  let len = 0;
  const push = d => { const b = typeof d === 'string' ? enc.encode(d) : d; parts.push(b); len += b.length; };
  push('%PDF-1.4\n');
  offs[1] = len; push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  offs[2] = len; push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  offs[3] = len; push(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`);
  offs[4] = len; push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`);
  push(bytes);
  push('\nendstream\nendobj\n');
  const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
  offs[5] = len; push(`5 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`);
  const xref = len;
  let x = 'xref\n0 6\n0000000000 65535 f \n';
  for (let i = 1; i <= 5; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
  push(x);
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

function openBlob(blob, pre) {
  const url = URL.createObjectURL(blob);
  if (pre) pre.location.href = url;
  else window.open(url, '_blank');
}

function hasActive() {
  return spaces.some(s => s.branches.some(b => b.on));
}

function isNative() {
  return !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result.split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

// يحفظ الملف في ذاكرة التطبيق ثم يفتح نافذة المشاركة في الهاتف (واتساب، الملفات، التخزين...)
async function shareNativeFile(blob, fileName) {
  const P = (window.Capacitor && Capacitor.Plugins) || {};
  if (!P.Filesystem || !P.Share) {
    throw new Error('إضافات الحفظ والمشاركة غير مثبتة في التطبيق. نفّذ npm install ثم npx cap sync ثم أعد التشغيل');
  }
  const { Filesystem, Share } = P;
  const data = await blobToBase64(blob);
  const saved = await Filesystem.writeFile({ path: fileName, data, directory: 'CACHE' });
  await Share.share({ title: fileName, files: [saved.uri] });
}

async function saveInvoiceJpgNative() {
  const err = $('err');
  err.textContent = 'جارٍ تجهيز الصورة...';
  try {
    const { blob } = await invoiceJpeg();
    await shareNativeFile(blob, 'fatoora.jpg');
    err.textContent = '';
  } catch (e) {
    err.textContent = 'تعذّر تجهيز الصورة: ' + (e && e.message ? e.message : String(e));
  }
}

async function saveInvoicePdfNative() {
  const err = $('err');
  err.textContent = 'جارٍ تجهيز ملف PDF...';
  try {
    const { blob, w, h } = await invoiceJpeg();
    const pdf = jpegToPdf(new Uint8Array(await blob.arrayBuffer()), w, h);
    await shareNativeFile(pdf, 'fatoora.pdf');
    err.textContent = '';
  } catch (e) {
    err.textContent = 'تعذّر تجهيز ملف PDF: ' + (e && e.message ? e.message : String(e));
  }
}

$('jpg').addEventListener('click', async () => {
  if (isNative()) { saveInvoiceJpgNative(); return; }
  const err = $('err');
  if (!hasActive()) { err.textContent = 'يرجى تفعيل فرع واحد على الأقل'; return; }
  err.textContent = '';
  const pre = window.open('about:blank', '_blank');
  try {
    const { blob } = await invoiceJpeg();
    openBlob(blob, pre);
  } catch (e) {
    if (pre) pre.close();
    err.textContent = 'تعذّر إنشاء صورة الفاتورة';
  }
});

async function sendFile(kind) {
  const err = $('err');
  err.textContent = '';
  const digits = $('custPhone').value.replace(/\D/g, '');
  const intl = digits.startsWith('0') ? '213' + digits.slice(1) : digits;
  if (!/^213[5-7]\d{8}$/.test(intl)) { err.textContent = 'يرجى إدخال رقم واتساب الزبون بشكل صحيح'; return; }
  if (!hasActive()) { err.textContent = 'يرجى تفعيل فرع واحد على الأقل'; return; }
  const pre = window.open('about:blank', '_blank');
  let file;
  try {
    const { blob, w, h } = await invoiceJpeg();
    file = kind === 'pdf'
      ? new File([jpegToPdf(new Uint8Array(await blob.arrayBuffer()), w, h)], 'invoice.pdf', { type: 'application/pdf' })
      : new File([blob], 'invoice.jpg', { type: 'image/jpeg' });
  } catch (e) {
    if (pre) pre.close();
    err.textContent = 'تعذّر إنشاء ملف الفاتورة';
    return;
  }
  const { total } = calc();
  const co = $('coName').value.trim() || 'شركة الديكور';
  const msg = 'مرحباً 👋 يسعدنا إرسال الفاتورة التقديرية من ' + co + '.\nالمجموع الإجمالي: ' + fmt(total);
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    if (pre) pre.close();
    try { await navigator.share({ files: [file], text: msg }); } catch (e) {}
    return;
  }
  if (pre) pre.location.href = 'https://wa.me/' + intl + '?text=' + encodeURIComponent(msg);
  openBlob(file, null);
  err.textContent = 'تم فتح محادثة الزبون، أرفق الملف المحفوظ ثم أرسله';
}



$('pdf').addEventListener('click', () => {
  if (isNative()) { saveInvoicePdfNative(); return; }
  const err = $('err');
  const hasActive = spaces.some(s => s.branches.some(b => b.on));
  if (!hasActive) { err.textContent = 'يرجى تفعيل فرع واحد على الأقل'; return; }
  err.textContent = '';
  const w = window.open('', '_blank');
  if (!w) { err.textContent = 'يرجى السماح بالنوافذ المنبثقة لعرض الفاتورة'; return; }
  w.document.open();
  w.document.write(buildInvoice());
  w.document.close();
  setTimeout(() => { w.focus(); w.print(); }, 800);
});
