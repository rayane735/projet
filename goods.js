// ===== تكلفة السلع: الصفحة الرابعة (تُحفظ على الهاتف فقط) =====
(function () {
  const GD = { cname: '', cphone: '', items: [] };
  try { Object.assign(GD, JSON.parse(localStorage.getItem('cc_goods') || '{}')); } catch (e) {}
  GD.items = Array.isArray(GD.items) ? GD.items : [];
  const GD_UNITS = ['m²', 'm', 'unité', 'kg', 'seau'];
  const $g = id => document.getElementById(id);
  const gNum = v => Math.round((parseFloat(v) || 0) * 100) / 100;
  const gFmt = n => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US') + ' DA';
  const gTot = it => (Number(it.qty) || 0) * (Number(it.price) || 0);
  const gSave = () => { try { localStorage.setItem('cc_goods', JSON.stringify(GD)); } catch (e) {} };
  function gUnits() {
    let extra = [];
    try { extra = JSON.parse(localStorage.getItem('cc_goods_units') || '[]'); } catch (e) {}
    return GD_UNITS.concat(extra.filter(u => !GD_UNITS.includes(u)));
  }

  // ----- بناء الصفحة -----
  function gBuild() {
    let v = $g('goodsView');
    if (!v) { v = document.createElement('div'); v.id = 'goodsView'; v.hidden = true; document.body.appendChild(v); }
    v.innerHTML = `<div class="wrap"><section class="card">
      <div class="hdrRow">
        <div class="hdrLeft"><button id="gBack" class="iconBtn" aria-label="back">→</button><button id="gTheme" class="iconBtn" aria-label="theme">🌙</button><button id="gRefresh" class="modeBtn">♻️ <span>${tr('refresh')}</span></button></div>
        <h1>${tr('x_goodsTitle')}</h1>
      </div>
      <div class="plInfo">
        <input id="gCuName" type="text" maxlength="40" placeholder="${tr('x_cuName')}">
        <input id="gCuPhone" type="tel" maxlength="15" placeholder="${tr('x_cuTel')}" dir="ltr">
      </div>
      <div class="gAddRow"><button id="gAdd" class="btn">${tr('x_addGood')}</button></div>
      <div id="gList" class="gList"></div>
      <div class="gTotal"><span>${tr('x_totalGenHdr')}</span><b id="gTotal">0 DA</b></div>
      <div class="plExportRow"><button id="gJpg" class="btn2">🖼 ${tr('x_jpg')}</button><button id="gPdf" class="btn2">📄 ${tr('x_pdf')}</button></div>
    </section></div>`;
    $g('gCuName').value = GD.cname || '';
    $g('gCuPhone').value = GD.cphone || '';
    $g('gCuName').addEventListener('input', e => { GD.cname = e.target.value; gSave(); });
    $g('gCuPhone').addEventListener('input', e => { GD.cphone = e.target.value; gSave(); });
    $g('gBack').addEventListener('click', () => showGoods(false));
    $g('gTheme').addEventListener('click', () => { const t = $g('themeBtn'); if (t) t.click(); });
    $g('gRefresh').addEventListener('click', () => {
      if (!GD.items.length || !confirm(tr('x_refreshAsk'))) return;
      GD.items = []; gSave(); gRender();
    });
    $g('gAdd').addEventListener('click', () => gForm(null));
    $g('gList').addEventListener('click', e => {
      const ed = e.target.closest('[data-ed]'), dl = e.target.closest('[data-del]');
      if (ed) { const it = GD.items.find(x => x.id === Number(ed.dataset.ed)); if (it) gForm(it); return; }
      if (dl) {
        const id = Number(dl.dataset.del);
        const it = GD.items.find(x => x.id === id);
        if (!it || !confirm(tr('x_delGoodPre') + it.name + tr('x_delGoodPost'))) return;
        GD.items = GD.items.filter(x => x.id !== id);
        gSave(); gRender();
      }
    });
    $g('gJpg').addEventListener('click', () => gExport('jpg'));
    $g('gPdf').addEventListener('click', () => gExport('pdf'));
    gRender();
  }

  function gRender() {
    const list = $g('gList');
    if (!list) return;
    list.innerHTML = GD.items.length
      ? GD.items.map(it => `<div class="gRow">
          <div class="gMain"><div class="gName">${esc(it.name)}</div>
          <div class="gSub">${esc(it.unit)} · ${it.qty} × ${gFmt(it.price)}${it.note ? ' · ' + esc(it.note) : ''}</div></div>
          <div class="gAmt">${gFmt(gTot(it))}</div>
          <button class="gBtn" data-ed="${it.id}" title="${tr('x_edit')}">✎</button>
          <button class="gBtn gDel" data-del="${it.id}" title="${tr('x_del')}">🗑</button></div>`).join('')
      : `<div class="gSub" style="padding:10px 0">${tr('x_noGoods')}</div>`;
    $g('gTotal').textContent = gFmt(GD.items.reduce((a, it) => a + gTot(it), 0));
  }

  // ----- نافذة الإضافة والتعديل -----
  function gForm(it) {
    const base = gUnits();
    const cur = it ? it.unit : 'unité';
    const isListed = base.includes(cur);
    const opts = base.map(u => `<option value="${esc(u)}" ${u === cur ? 'selected' : ''}>${esc(u)}</option>`).join('');
    openSheet(it ? tr('x_editGood') : tr('x_newGood'), `
      <label class="plF">${tr('x_goodName')}<input id="gfName" type="text" maxlength="60" value="${it ? esc(it.name) : ''}"></label>
      <label class="plF">${tr('x_unitLbl')}<select id="gfUnitSel">${opts}<option value="__other__" ${isListed ? '' : 'selected'}>${tr('x_otherUnit')}</option></select></label>
      <label class="plF" id="gfOtherWrap" ${isListed ? 'hidden' : ''}>${tr('x_typeUnit')}<input id="gfUnitOther" type="text" maxlength="20" value="${isListed ? '' : esc(cur)}"></label>
      <label class="plF">${tr('x_qty')}<input id="gfQty" type="number" min="0" step="0.01" dir="ltr" value="${it ? it.qty : 1}"></label>
      <label class="plF">${tr('x_price')}<input id="gfPrice" type="number" min="0" step="0.01" dir="ltr" value="${it ? it.price : ''}"></label>
      <label class="plF">${tr('x_note')}<input id="gfNote" type="text" maxlength="80" value="${it ? esc(it.note || '') : ''}"></label>
      <div class="gFormBtns"><button class="btn" data-act="gSave" data-id="${it ? it.id : ''}">${tr('x_save')}</button><button class="btn2" data-act="close">${tr('x_cancel')}</button></div>`);
    $g('gfUnitSel').addEventListener('change', e => {
      $g('gfOtherWrap').hidden = e.target.value !== '__other__';
    });
  }

  $g('plSheet').addEventListener('click', e => {
    const b = e.target.closest('[data-act="gSave"]');
    if (!b) return;
    const name = ($g('gfName').value || '').trim();
    const sel = $g('gfUnitSel').value;
    const unit = (sel === '__other__' ? ($g('gfUnitOther').value || '') : sel).trim() || 'unité';
    const qty = gNum($g('gfQty').value), price = gNum($g('gfPrice').value);
    const note = ($g('gfNote').value || '').trim();
    if (!name) { alert(tr('x_needName')); return; }
    if (!(qty > 0)) { alert(tr('x_badQty')); return; }
    if (!(price >= 0)) { alert(tr('x_badPrice')); return; }
    if (!gUnits().includes(unit)) {
      let extra = [];
      try { extra = JSON.parse(localStorage.getItem('cc_goods_units') || '[]'); } catch (err) {}
      extra.push(unit);
      try { localStorage.setItem('cc_goods_units', JSON.stringify(extra)); } catch (err) {}
    }
    const id = Number(b.dataset.id) || 0;
    const it = id ? GD.items.find(x => x.id === id) : null;
    if (it) Object.assign(it, { name, unit, qty, price, note });
    else GD.items.push({ id: Date.now(), name, unit, qty, price, note });
    gSave(); gRender();
    if (typeof closeSheet === 'function') closeSheet();
  });

  // ----- التحميل: صورة أو PDF -----
  async function gExport(kind) {
    if (!GD.items.length) { alert(tr('x_addGoodFirst')); return; }
    const total = GD.items.reduce((a, it) => a + gTot(it), 0);
    const rows = GD.items.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(it.name)}</td><td>${esc(it.unit)}</td><td>${it.qty}</td><td>${gFmt(it.price)}</td><td>${gFmt(gTot(it))}</td><td>${esc(it.note || '')}</td></tr>`).join('');
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:0;top:0;z-index:-1;width:800px;background:#ffffff;color:#1a1a1a;padding:28px;box-sizing:border-box;direction:rtl;font-family:sans-serif';
    box.innerHTML = `<div style="display:flex;justify-content:space-between;margin-bottom:16px">
        <div><div style="font-size:22px;font-weight:700">${tr('x_goodsTitle')}</div><div style="font-size:13px;margin-top:6px">${new Date().toLocaleDateString('en-GB')}</div></div>
        <div style="font-size:14px"><div><b>${tr('x_custLbl').trim()}</b> ${esc(GD.cname || '')}</div><div><b>${tr('x_phoneLbl2')}</b> <span dir="ltr">${esc(GD.cphone || '')}</span></div></div>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr style="background:#f3efe2"><th>#</th><th>${tr('x_colGood')}</th><th>${tr('x_colUnit')}</th><th>${tr('x_colQty')}</th><th>${tr('x_colPrice')}</th><th>${tr('x_sum')}</th><th>${tr('x_note')}</th></tr></thead>
        <tbody>${rows}</tbody></table>
      <div style="margin-top:14px;text-align:left;font-size:16px;font-weight:700">${tr('x_totalGenLbl')} ${gFmt(total)}</div>`;
    box.querySelectorAll('th,td').forEach(c => { c.style.border = '1px solid #d9d4c7'; c.style.padding = '6px'; c.style.textAlign = 'center'; });
    document.body.appendChild(box);
    const pre = isNative() ? null : window.open('about:blank', '_blank');
    try {
      const c = await html2canvas(box, { scale: 2, backgroundColor: '#ffffff', windowWidth: 800 });
      const jpg = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
      let blob, name;
      if (kind === 'pdf') { blob = jpegToPdf(new Uint8Array(await jpg.arrayBuffer()), c.width, c.height); name = 'couts-fournitures.pdf'; }
      else { blob = jpg; name = 'couts-fournitures.jpg'; }
      if (isNative()) await shareNativeFile(blob, name);
      else openBlob(blob, pre);
    } catch (e) {
      if (pre) pre.close();
      alert(tr('x_fileErr') + (e && e.message ? e.message : String(e)));
    } finally {
      box.remove();
    }
  }

  // ----- التنقل -----
  function showGoods(on) {
    gBuild();
    $g('goodsView').hidden = !on;
    $g('calcView').hidden = on;
    $g('priceView').hidden = true;
    $g('plannerView').hidden = true;
    if (on) gRender();
    try { localStorage.setItem('cc_view', on ? 'goods' : 'calc'); } catch (e) {}
    window.scrollTo(0, 0);
  }
  function gMenu() {
    const mm = $g('mainMenu');
    if (!mm) return;
    let b = $g('goGoods');
    if (!b) { b = document.createElement('button'); b.className = 'menuItem'; b.id = 'goGoods'; mm.appendChild(b); }
    b.textContent = tr('x_menuGoods');
  }
  document.addEventListener('click', function (e) {
    const t = e.target && e.target.closest ? e.target.closest('#goGoods') : null;
    if (!t) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      document.querySelectorAll('.menuPop').forEach(p => { p.hidden = true; });
      showGoods(true);
    } catch (err) {
      alert('تعذّر فتح تكلفة السلع: ' + (err && err.message ? err.message : err));
    }
  }, true);
  document.querySelectorAll('[data-lang]').forEach(b => b.addEventListener('click', () => setTimeout(() => {
    gMenu();
    if (!$g('goodsView').hidden) gBuild();
    if (!$g('plannerView').hidden && typeof plRender === 'function') plRender();
  }, 0)));

  gMenu();
  if (localStorage.getItem('cc_view') === 'goods') showGoods(true);
})();
