// ===== اللغة والتنقل وقائمة الأسعار =====
const T = {
  ar: {
    calcTitle: 'حاسبة التكلفة', priceTitle: 'قائمة الأسعار', refresh: 'تحديث',
    extras: 'أعمال إضافية عامة', addSpace: 'إضافة فضاء / عنوان رئيسي جديد',
    total: 'التكلفة التقديرية الإجمالية', duration: 'مدة التنفيذ المتوقعة',
    company: 'بيانات الشركة', customer: 'بيانات الزبون',
    companyName: 'اسم الشركة', companyPhone: 'رقم هاتف الشركة',
    customerName: 'اسم الزبون', customerPhone: 'رقم هاتف الزبون',
    addItem: 'إضافة عمل جديد', itemName: 'اسم العمل', note: 'ملاحظة (اختيارية)',
    save: 'حفظ', cancel: 'إلغاء', confirmDelete: 'حذف هذا العمل نهائياً من الهاتف؟',
    noItems: 'لا توجد أعمال في القائمة', surface: 'المساحة',
    colWork: 'العمل', colPrice: 'السعر', colNote: 'ملاحظة', listTitle: 'قائمة الأسعار',
    estimate: 'الأسعار تقديرية وقابلة للتعديل حسب طبيعة العمل والمواد المستعملة.',
    date: 'التاريخ', needName: 'أدخل اسم العمل', needUnit: 'أدخل الوحدة',
    needPrice: 'أدخل سعراً صحيحاً', noItemsExport: 'أضف عملاً واحداً على الأقل قبل التحميل',
    exportFail: 'تعذّر إنشاء الملف'
  },
  fr: {
    calcTitle: 'Calcul du coût', priceTitle: 'Liste des prix', refresh: 'Actualiser',
    extras: 'Travaux supplémentaires', addSpace: 'Ajouter un espace / titre',
    total: 'Coût estimatif total', duration: 'Durée estimée',
    company: "Informations de l'entreprise", customer: 'Informations du client',
    companyName: "Nom de l'entreprise", companyPhone: "Téléphone de l'entreprise",
    customerName: 'Nom du client', customerPhone: 'Téléphone du client',
    addItem: 'Ajouter un travail', itemName: 'Désignation', note: 'Remarque (facultative)',
    save: 'Enregistrer', cancel: 'Annuler', confirmDelete: 'Supprimer définitivement ce travail du téléphone ?',
    noItems: 'Aucun travail dans la liste', surface: 'Surface',
    colWork: 'Travail', colPrice: 'Prix', colNote: 'Remarque', listTitle: 'Liste des prix',
    estimate: 'Les prix sont estimatifs et peuvent varier selon la nature du travail et les matériaux utilisés.',
    date: 'Date', needName: 'Saisissez la désignation', needUnit: "Saisissez l'unité",
    needPrice: 'Saisissez un prix valide', noItemsExport: "Ajoutez au moins un travail avant l'export",
    exportFail: 'Échec de la création du fichier'
  }
};

let lang = 'ar';
try { lang = localStorage.getItem('cc_lang') || 'ar'; } catch (e) {}

let P = { company: { name: '', phone: '', logo: '' }, items: [] };
try {
  const saved = JSON.parse(localStorage.getItem('cc_prices') || 'null');
  if (saved) P = Object.assign(P, saved);
} catch (e) {}
if (!P.company) P.company = { name: '', phone: '', logo: '' };
if (!P.items) P.items = [];

let editingId = null;
const tr = k => (T[lang] && T[lang][k]) || T.ar[k] || k;
const fmtDA = n => Number(n || 0).toLocaleString('en-US') + ' DA';
const $p = id => document.getElementById(id);

function saveP() { try { localStorage.setItem('cc_prices', JSON.stringify(P)); } catch (e) {} }

function refreshLabels() {
  document.querySelectorAll('.lblSurf').forEach(el => { el.textContent = tr('surface'); });
}

function applyLang(l) {
  lang = l;
  try { localStorage.setItem('cc_lang', l); } catch (e) {}
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = tr(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = tr(el.dataset.i18nPh); });
  refreshLabels();
  renderPriceList();
}

function closePops() {
  $p('mainMenu').hidden = true;
  $p('langPop').hidden = true;
}

function showView(v) {
  $p('calcView').hidden = v !== 'calc';
  $p('priceView').hidden = v !== 'prices';
  if ($p('plannerView')) $p('plannerView').hidden = true;
  if ($p('goodsView')) $p('goodsView').hidden = true;
  try { localStorage.setItem('cc_view', v); } catch (e) {}
  closePops();
  window.scrollTo(0, 0);
}

function renderCompany() {
  $p('pName').value = P.company.name || '';
  $p('pPhone').value = P.company.phone || '';
}

function renderPriceList() {
  const list = $p('priceList');
  if (!list) return;
  if (!P.items.length) {
    list.innerHTML = `<div class="pEmpty">${esc(tr('noItems'))}</div>`;
    return;
  }
  list.innerHTML = P.items.map(it => `
    <div class="pItem">
      <div><div class="pName">${esc(it.name)}</div>${it.note ? `<div class="pNote">${esc(it.note)}</div>` : ''}</div>
      <div class="pPrice">${esc(fmtDA(it.price))} / ${esc(it.unit)}</div>
      <button class="iconBtn" data-act="edit" data-id="${esc(it.id)}" title="✎">✎</button>
      <button class="iconBtn" data-act="del" data-id="${esc(it.id)}" title="🗑">🗑</button>
    </div>`).join('');
}

function openForm(item) {
  editingId = item ? item.id : null;
  $p('itemForm').hidden = false;
  $p('fItemName').value = item ? item.name : '';
  const known = ['m²', 'm', 'unité'];
  const sel = $p('fItemUnit');
  if (item && !known.includes(item.unit)) {
    sel.value = 'Autre';
    $p('fItemOther').value = item.unit;
  } else {
    sel.value = item ? item.unit : 'm²';
    $p('fItemOther').value = '';
  }
  $p('fItemOther').hidden = sel.value !== 'Autre';
  $p('fItemPrice').value = item ? item.price : '';
  $p('fItemNote').value = item ? (item.note || '') : '';
  $p('fErr').textContent = '';
  $p('itemForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function closeForm() {
  editingId = null;
  $p('itemForm').hidden = true;
}

function saveForm() {
  const err = $p('fErr');
  const name = $p('fItemName').value.trim();
  const selU = $p('fItemUnit').value;
  const unit = selU === 'Autre' ? $p('fItemOther').value.trim() : selU;
  const price = parseFloat($p('fItemPrice').value);
  const note = $p('fItemNote').value.trim();
  if (!name) { err.textContent = tr('needName'); return; }
  if (!unit) { err.textContent = tr('needUnit'); return; }
  if (isNaN(price) || price < 0) { err.textContent = tr('needPrice'); return; }
  if (editingId) {
    const it = P.items.find(x => x.id === editingId);
    if (it) Object.assign(it, { name, unit, price, note });
  } else {
    P.items.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, unit, price, note });
  }
  saveP();
  if (typeof syncPriceBranches === 'function') syncPriceBranches();
  closeForm();
  renderPriceList();
}

function resizeImage(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = reject;
    r.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const s = Math.min(1, 240 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * s));
        c.height = Math.max(1, Math.round(img.height * s));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/png'));
      };
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });
}

// ===== تصدير قائمة الأسعار وحدها =====
function buildPriceDoc() {
  const t = T[lang] || T.ar;
  const date = new Date().toLocaleDateString('en-GB');
  const logo = '';
  const rows = P.items.map(it => `<tr><td>${esc(it.name)}</td><td class="num">${esc(fmtDA(it.price))} / ${esc(it.unit)}</td><td>${esc(it.note || '—')}</td></tr>`).join('');
  return `<!DOCTYPE html><html lang="${lang}" dir="rtl"><head><meta charset="UTF-8"><style>
body{font-family:'Tajawal',Arial,sans-serif;color:#1a1a1a;margin:0;padding:36px;background:#fff}
.head{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #d4af37;padding-bottom:14px}
.brand{display:flex;align-items:center;gap:12px;font-size:22px;font-weight:800;color:#8a6d12}
.logo{width:56px;height:56px;object-fit:contain}
.meta{font-size:12px;color:#555;direction:ltr;text-align:left;line-height:1.7}
h2{font-size:17px;margin:18px 0 8px}
table{width:100%;border-collapse:collapse;font-size:14px}
th{background:#1a1a1a;color:#f5d77a;padding:10px;text-align:right}
td{padding:9px 10px;border-bottom:1px solid #eee}
.num{direction:ltr;text-align:left;white-space:nowrap}
.note{margin-top:28px;font-size:11px;color:#777;text-align:center}
</style></head><body>
<div class="head"><div class="brand">${logo}<span>${esc(P.company.name || '—')}</span></div>
<div class="meta">${esc(P.company.phone || '')}<br>${t.date}: ${date}</div></div>
<h2>${t.listTitle}</h2>
<table><thead><tr><th>${t.colWork}</th><th>${t.colPrice}</th><th>${t.colNote}</th></tr></thead><tbody>${rows}</tbody></table>
<div class="note">${t.estimate}</div>
</body></html>`;
}

async function canvasFromHtml(docStr, capId) {
  const css = ((docStr.match(/<style>([\s\S]*?)<\/style>/) || [, ''])[1]).replace(/body\{/g, '#' + capId + '{');
  const bodyHtml = (docStr.match(/<body>([\s\S]*)<\/body>/) || [, ''])[1];
  const style = document.createElement('style');
  style.textContent = css;
  const wrap = document.createElement('div');
  wrap.id = capId;
  wrap.style.cssText = 'position:fixed;left:0;top:0;z-index:-1;width:820px;background:#ffffff;color:#1a1a1a;direction:rtl';
  wrap.innerHTML = bodyHtml;
  document.head.appendChild(style);
  document.body.appendChild(wrap);
  try {
    await Promise.all([...wrap.querySelectorAll('img')].map(i => i.complete ? null : new Promise(r => { i.onload = i.onerror = r; })));
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    return await html2canvas(wrap, { scale: 2, backgroundColor: '#ffffff', width: 820, windowWidth: 820 });
  } finally {
    wrap.remove();
    style.remove();
  }
}

async function exportPrices(kind) {
  const err = $p('pErr');
  err.textContent = '';
  if (!P.items.length) { err.textContent = tr('noItemsExport'); return; }
  const pre = isNative() ? null : window.open('about:blank', '_blank');
  try {
    const c = await canvasFromHtml(buildPriceDoc(), 'pxCap');
    const jpg = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
    let blob, name;
    if (kind === 'pdf') {
      blob = jpegToPdf(new Uint8Array(await jpg.arrayBuffer()), c.width, c.height);
      name = 'liste-prix.pdf';
    } else {
      blob = jpg;
      name = 'liste-prix.jpg';
    }
    if (isNative()) await shareNativeFile(blob, name);
    else openBlob(blob, pre);
  } catch (e) {
    if (pre) pre.close();
    err.textContent = tr('exportFail') + ': ' + (e && e.message ? e.message : String(e));
  }
}

// ===== الأحداث =====
$p('menuBtn').addEventListener('click', e => {
  e.stopPropagation();
  const open = $p('mainMenu').hidden;
  closePops();
  $p('mainMenu').hidden = !open;
});
$p('langBtn').addEventListener('click', e => {
  e.stopPropagation();
  const open = $p('langPop').hidden;
  closePops();
  $p('langPop').hidden = !open;
});
$p('goPrices').addEventListener('click', () => showView('prices'));
document.querySelectorAll('[data-lang]').forEach(b => b.addEventListener('click', () => { applyLang(b.dataset.lang); closePops(); }));
document.addEventListener('click', e => {
  if (!e.target.closest('.menuPop') && !e.target.closest('#menuBtn') && !e.target.closest('#langBtn')) closePops();
});
$p('backBtn').addEventListener('click', () => showView('calc'));
$p('pTheme').addEventListener('click', () => $p('themeBtn').click());
$p('pRefresh').addEventListener('click', () => { P.items = []; saveP(); if (typeof syncPriceBranches === 'function') syncPriceBranches(); closeForm(); renderPriceList(); });
$p('addItemBtn').addEventListener('click', () => openForm(null));
$p('fCancel').addEventListener('click', closeForm);
$p('fSave').addEventListener('click', saveForm);
$p('fItemUnit').addEventListener('change', e => { $p('fItemOther').hidden = e.target.value !== 'Autre'; });
$p('priceList').addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const it = P.items.find(x => x.id === b.dataset.id);
  if (!it) return;
  if (b.dataset.act === 'edit') openForm(it);
  else if (b.dataset.act === 'del' && confirm(tr('confirmDelete'))) {
    P.items = P.items.filter(x => x.id !== it.id);
    saveP();
    if (typeof syncPriceBranches === 'function') syncPriceBranches();
    closeForm();
    renderPriceList();
  }
});
$p('pName').addEventListener('input', e => { P.company.name = e.target.value; saveP(); });
$p('pPhone').addEventListener('input', e => { P.company.phone = e.target.value; saveP(); });
$p('pPdf').addEventListener('click', () => exportPrices('pdf'));
$p('pJpg').addEventListener('click', () => exportPrices('jpg'));

// ===== البداية =====
applyLang(lang);
renderCompany();
renderPriceList();
showView(localStorage.getItem('cc_view') === 'prices' ? 'prices' : 'calc');
