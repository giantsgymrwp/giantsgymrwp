// Shop: gym equipment and other items the gym sells.
// Selling makes a normal receipt (Payments / cash drawer / Close my day) and takes the items out of stock.
// Receptionists sell, can change the price at the sale (bosses are told) and add stock when it arrives.
// Buying cost and profit: administrator and manager only.
const SHOP = { tab: 'items', cat: '', q: '', items: [], costs: {}, ok: true, month: 'this' };
const SHOP_CATS = { equipment: 'Gym equipment', supplement: 'Supplements', drink: 'Drinks & snacks', apparel: 'Clothing', accessory: 'Accessories', other: 'Other' };
const SHOP_MOVE = { in: ['Stock in', 'mv-in'], sale: ['Sold', 'mv-sale'], return: ['Back (cancelled)', 'mv-in'], adjust: ['Counted', 'mv-adj'] };
const SHOP_SETUP = '<div class="hint">The shop needs <b>063_shop.sql</b> (and <b>064_shop_discount.sql</b> for discounts) run in Supabase (SQL Editor). Then reload the app.</div>';
const shopQty = n => (+Number(n || 0).toFixed(2)).toLocaleString('en-US');
const shopSoonText = i => `Coming soon${i.coming_on && i.coming_on >= todayISO() ? ` · expected ${fmtDay(i.coming_on)}` : ''}`;   // 086
const shopLow = i => !i.coming_soon && i.low_at != null && Number(i.stock) <= Number(i.low_at);
// offer on an item (same rule as shop_offer_price in 064)
const shopOfferOn = i => i.offer_type && Number(i.offer_value) > 0 && (!i.offer_until || i.offer_until >= todayISO());
const shopPrice = i => !shopOfferOn(i) ? Number(i.price) : i.offer_type === 'pct'
  ? Math.max(0, Math.round(Number(i.price) * (1 - Math.min(Number(i.offer_value), 100) / 100))) : Math.max(0, Number(i.price) - Number(i.offer_value));
// item pictures (081): a public folder, so the members' Giants Gear can show them too
const shopPhotoUrl = path => path ? sb.storage.from('shop-photos').getPublicUrl(path).data?.publicUrl || '' : '';
const shopCanPhoto = () => isBossRole(ME.role) || ME.role === 'front_desk';
async function shopSavePhoto(item, file) {
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That file isn’t a photo.')); i.src = url; });
    const k = Math.min(1, 1200 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85)); URL.revokeObjectURL(url);
    const path = `${ME.gym.id}/${item.id}-${Date.now()}.jpg`;
    const up = await sb.storage.from('shop-photos').upload(path, blob, { contentType: 'image/jpeg' });
    if (up.error) throw up.error;
    const { data: old, error } = await sb.rpc('shop_item_photo', { p_item: item.id, p_path: path });
    if (error) { await sb.storage.from('shop-photos').remove([path]).catch(() => {}); throw error; }
    if (old) sb.storage.from('shop-photos').remove([old]).catch(() => {});
    item.photo_path = path; return true;
  } catch (e) { toast(isSetupErr(e) || /bucket|shop_item_photo/i.test(e.message || '') ? 'Run 081_shop_photos.sql in Supabase first' : 'Photo didn’t save: ' + errText(e), 'bad'); return false; }
}
// the Photo button on an item: see it, take or choose a new one, or remove it
function shopPhoto(i) {
  const draw = () => {
    const src = shopPhotoUrl(i.photo_path);
    return `<div class="shp-prev">${src ? `<img src="${esc(src)}" alt="${esc(i.name)}">` : '<span class="muted">No picture yet</span>'}</div>
      <p class="muted small">Shown on the Shop cards here and in the members’ Giants Gear. A clear photo on a plain background works best.</p>
      <div class="btn-row end">
        ${src ? '<button type="button" class="btn btn-ghost danger" id="shp-del">Remove</button>' : ''}
        <label class="btn btn-primary"><input type="file" accept="image/*" id="shp-file" hidden>${src ? 'Change picture' : 'Add picture'}</label>
      </div>`;
  };
  const body = openModal({ title: `Picture · ${esc(i.name)}`, body: draw(), onClose: () => route(true) });
  const wire = () => {
    body.querySelector('#shp-file').addEventListener('change', async e => {
      const f = e.target.files[0]; if (!f) return;
      body.querySelector('.shp-prev').innerHTML = '<div class="charging"><span></span></div>';
      if (await shopSavePhoto(i, f)) toast('Picture saved', 'good');
      body.innerHTML = draw(); wire();
    });
    body.querySelector('#shp-del')?.addEventListener('click', e => busy(e.currentTarget, 'Removing…', async () => {
      const { data: old, error } = await sb.rpc('shop_item_photo', { p_item: i.id, p_path: null });
      if (error) return toast(errText(error), 'bad');
      if (old) sb.storage.from('shop-photos').remove([old]).catch(() => {});
      i.photo_path = null; toast('Picture removed'); body.innerHTML = draw(); wire();
    }));
  };
  wire();
}
const shopOfferText = i => shopOfferOn(i) ? `${i.offer_type === 'pct' ? `${+Number(i.offer_value)}% off` : `${money(i.offer_value)} off`}${i.offer_until ? ` till ${fmtDay(i.offer_until)}` : ''}` : '';

VIEWS.shop = {
  title: 'Shop',
  async render(el) {
    el.innerHTML = '<div class="charging"><span></span></div>';
    await shopLoad();
    if (currentView !== 'shop') return;
    if (!SHOP.ok) { el.innerHTML = SHOP_SETUP; return; }
    const boss = isBossRole(ME.role);
    const tabs = [['items', 'Items'], ['history', 'Stock history'], ...(boss ? [['report', 'Sales & profit']] : [])];
    if (!tabs.some(t => t[0] === SHOP.tab)) SHOP.tab = 'items';
    el.innerHTML = `
      <div class="shop-page">
        <div class="inv-head">
          <p class="muted">Equipment and other things the gym sells. A sale makes a receipt in Payments and takes the items out of stock.</p>
          <div class="btn-row">
            ${boss ? '<button class="btn btn-ghost" id="sh-add">＋ Add item</button>' : ''}
            <button class="btn btn-primary" id="sh-sell" ${SHOP.items.some(i => i.active && !i.coming_soon) ? '' : 'disabled'}>Sell</button>
          </div>
        </div>
        <div class="inv-tiles" id="sh-tiles"></div>
        <div class="seg pay-tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-st="${k}" aria-selected="${SHOP.tab === k}">${l}</button>`).join('')}</div>
        <div id="sh-body"></div>
      </div>`;
    $('sh-sell').addEventListener('click', () => shopSell());
    $('sh-add')?.addEventListener('click', () => shopForm(null));
    el.querySelectorAll('[data-st]').forEach(b => b.addEventListener('click', () => { SHOP.tab = b.dataset.st; route(true); }));
    shopTiles();
    const body = $('sh-body');
    try { await ({ items: shopItemsTab, history: shopHistoryTab, report: shopReportTab }[SHOP.tab])(body); }
    catch (e) { body.innerHTML = `<p class="error">${esc(errText(e))}</p>`; }
  },
};

async function shopLoad() {
  const { data, error } = await sb.from('shop_items').select('*').order('name');
  SHOP.ok = !error || !isSetupErr(error);
  if (error) { SHOP.items = []; if (SHOP.ok) toast(errText(error), 'bad'); return; }
  const mySecOnly = ME.role === 'front_desk' && ME.section;
  SHOP.items = (data || []).filter(i => !mySecOnly || !i.section || i.section === ME.section);
  SHOP.soonOk = !data?.length || 'coming_soon' in data[0];   // 086 has been run
  SHOP.costs = {};
  if (isBossRole(ME.role)) {
    const c = await sb.from('shop_costs').select('item_id, unit_cost');
    (c.data || []).forEach(x => { SHOP.costs[x.item_id] = x.unit_cost == null ? null : Number(x.unit_cost); });
  }
}

function shopTiles() {
  const boss = isBossRole(ME.role), act = SHOP.items.filter(i => i.active);
  const soon = act.filter(i => i.coming_soon).length, low = act.filter(shopLow), out = act.filter(i => !i.coming_soon && Number(i.stock) <= 0);
  const atPrice = act.reduce((t, i) => t + Number(i.stock) * Number(i.price), 0);
  const atCost = act.reduce((t, i) => t + Number(i.stock) * (SHOP.costs[i.id] || 0), 0);
  $('sh-tiles').innerHTML = `
    <div class="inv-tile"><b>${act.length - soon}</b><span>items for sale${soon ? ` · ${soon} coming soon` : ''}</span></div>
    <div class="inv-tile"><b>${money(atPrice)}</b><span>stock at selling price</span></div>
    ${boss ? `<div class="inv-tile"><b>${money(atCost)}</b><span>stock at buying cost</span></div>` : ''}
    <button type="button" class="inv-tile ${low.length ? 'warn' : ''}" data-low><b>${low.length}</b><span>running low${out.length ? ` · ${out.length} sold out` : ''}</span></button>`;
  $('sh-tiles').querySelector('[data-low]').addEventListener('click', () => { SHOP.tab = 'items'; SHOP.cat = 'low'; route(true); });
}

/* ---------- Items ---------- */
async function shopItemsTab(body) {
  const boss = isBossRole(ME.role);
  if (!SHOP.items.length) {
    body.innerHTML = `<div class="empty-box"><p><b>No items yet.</b></p><p class="muted">${boss ? 'Add the first thing you sell: name, price and how many you have.' : 'Ask the administrator or manager to add the items the gym sells.'}</p>
      ${boss ? '<button class="btn btn-primary" id="sh-add2">＋ Add item</button>' : ''}</div>`;
    $('sh-add2')?.addEventListener('click', () => shopForm(null));
    return;
  }
  const cats = Object.keys(SHOP_CATS).filter(k => SHOP.items.some(i => i.category === k));
  body.innerHTML = `
    <div class="inv-filters">
      <div class="chips tight"><button class="chip ${!SHOP.cat ? 'on' : ''}" data-cat="">All</button><button class="chip ${SHOP.cat === 'low' ? 'on' : ''}" data-cat="low">Running low</button>${SHOP.items.some(i => i.active && i.coming_soon) ? `<button class="chip ${SHOP.cat === 'soon' ? 'on' : ''}" data-cat="soon">Coming soon</button>` : ''}${cats.map(k => `<button class="chip ${SHOP.cat === k ? 'on' : ''}" data-cat="${k}">${SHOP_CATS[k]}</button>`).join('')}${boss && SHOP.items.some(i => !i.active) ? `<button class="chip ${SHOP.cat === 'off' ? 'on' : ''}" data-cat="off">Not sold any more</button>` : ''}</div>
      <input type="search" id="sh-q" placeholder="Search items" value="${esc(SHOP.q)}">
    </div>
    <div class="shop-grid" id="sh-list"></div>`;
  body.querySelectorAll('[data-cat]').forEach(b => b.addEventListener('click', () => { SHOP.cat = b.dataset.cat; body.querySelectorAll('[data-cat]').forEach(x => x.classList.toggle('on', x === b)); shopDrawItems(); }));
  $('sh-q').addEventListener('input', debounce(e => { SHOP.q = e.target.value.trim().toLowerCase(); shopDrawItems(); }, 200));
  shopDrawItems();
}
function shopDrawItems() {
  const boss = isBossRole(ME.role), box = $('sh-list'); if (!box) return;
  const list = SHOP.items.filter(i => (SHOP.cat === 'off' ? !i.active : i.active)
    && (!SHOP.cat || SHOP.cat === 'off' || (SHOP.cat === 'low' ? shopLow(i) : SHOP.cat === 'soon' ? i.coming_soon : i.category === SHOP.cat))
    && (!SHOP.q || i.name.toLowerCase().includes(SHOP.q)));
  box.innerHTML = list.length ? list.map(i => {
    const st = Number(i.stock), cost = SHOP.costs[i.id];
    return `<article class="shop-card ${i.coming_soon ? 'is-soon' : st <= 0 ? 'out' : shopLow(i) ? 'low' : ''} ${i.photo_path ? 'has-photo' : ''}">
      ${i.photo_path ? `<button type="button" class="shop-card-img" data-photo="${i.id}" aria-label="Picture of ${esc(i.name)}"><img src="${esc(shopPhotoUrl(i.photo_path))}" alt="" loading="lazy"></button>` : ''}
      <div class="shop-card-top"><span class="muted small">${SHOP_CATS[i.category] || ''}${i.section ? ` · <span class="sec-dot sec-${i.section}"></span> ${SECTION_LABEL[i.section]}` : ''}</span>
        ${i.coming_soon ? '<span class="pill pill-yellow">Coming soon</span>' : st <= 0 ? '<span class="pill pill-red">Sold out</span>' : shopLow(i) ? '<span class="pill pill-amber">Running low</span>' : ''}</div>
      <h3>${esc(i.name)}</h3>
      <div class="shop-card-nums"><b>${i.coming_soon && !Number(i.price) ? 'No price yet' : money(shopPrice(i))}${shopOfferOn(i) ? ` <s>${money(i.price)}</s>` : ''}</b><span>${i.coming_soon && st <= 0 ? (i.coming_on ? `Expected ${fmtDay(i.coming_on)}` : 'Not here yet') : `${shopQty(st)} ${esc(i.unit)} in stock`}</span></div>
      ${shopOfferOn(i) ? `<span class="shop-offer">${shopOfferText(i)}</span>` : ''}
      ${boss && cost != null && !(i.coming_soon && !Number(i.price)) ? `<p class="muted small">Cost ${money(cost)} · profit ${money(shopPrice(i) - cost)} each</p>` : ''}
      <div class="btn-row">
        ${i.active ? `${i.coming_soon ? (boss ? `<button class="btn btn-primary sm" data-launch="${i.id}">Put on sale</button>` : '') : `<button class="btn btn-primary sm" data-sell="${i.id}" ${st <= 0 ? 'disabled' : ''}>Sell</button>`}<button class="btn btn-ghost sm" data-in="${i.id}">＋ Stock</button>` : ''}
        <button class="btn btn-ghost sm" data-hist="${i.id}">History</button>
        ${boss ? `<button class="btn btn-ghost sm" data-edit="${i.id}">Edit</button>` : ''}
        ${shopCanPhoto() ? `<button class="btn btn-ghost sm" data-photo="${i.id}">${i.photo_path ? 'Picture' : '＋ Picture'}</button>` : ''}
      </div>
    </article>`; }).join('') : '<p class="empty">Nothing here.</p>';
  const find = id => SHOP.items.find(x => x.id === id);
  box.querySelectorAll('[data-sell]').forEach(b => b.addEventListener('click', () => shopSell(find(b.dataset.sell))));
  box.querySelectorAll('[data-launch]').forEach(b => b.addEventListener('click', () => {
    const i = find(b.dataset.launch);
    if (!Number(i.price)) { toast('Set the selling price, then switch off “Coming soon”'); return shopForm(i); }
    busy(b, 'Saving…', async () => {
      const { error } = await sb.rpc('shop_item_soon', { p_item: i.id, p_soon: false });
      if (error) return toast(errText(error), 'bad');
      toast(Number(i.stock) > 0 ? `${i.name} is on sale now` : `${i.name} is on sale. Add its stock when it arrives.`, 'good'); route(true);
    });
  }));
  box.querySelectorAll('[data-in]').forEach(b => b.addEventListener('click', () => shopStockIn(find(b.dataset.in))));
  box.querySelectorAll('[data-hist]').forEach(b => b.addEventListener('click', () => shopItemHistory(find(b.dataset.hist))));
  box.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => shopForm(find(b.dataset.edit))));
  box.querySelectorAll('[data-photo]').forEach(b => b.addEventListener('click', () => shopCanPhoto() ? shopPhoto(find(b.dataset.photo)) : openModal({ title: esc(find(b.dataset.photo).name), body: `<div class="shp-prev"><img src="${esc(shopPhotoUrl(find(b.dataset.photo).photo_path))}" alt=""></div>` })));
}

/* ---------- Sell ---------- */
let SELL_TOTAL = { gross: 0, off: 0, total: 0 };
async function shopSell(first = null) {
  if (!SHOP.items.length || currentView !== 'shop') await shopLoad();
  if (!SHOP.ok) return toast('Run 063_shop.sql in Supabase first', 'bad');
  const avail = SHOP.items.filter(i => i.active && !i.coming_soon);
  if (!avail.length) return toast(isBossRole(ME.role) ? 'Add the items you sell in Shop first' : 'No shop items yet. Ask the administrator to add them.', 'bad');
  const cart = new Map();   // id -> {qty, price}
  if (first && !first.coming_soon && Number(first.stock) > 0) cart.set(first.id, { qty: 1, price: shopPrice(first) });
  let member = null, disc = { v: 0, pct: false };
  const boss = isBossRole(ME.role);
  const body = openModal({ title: 'Sell', wide: true, body: `
    <form id="sh-sell-form" class="form" novalidate autocomplete="off">
      <div class="shop-pick">
        <input type="search" id="shs-q" placeholder="Find an item">
        <div class="shop-pick-list" id="shs-list"></div>
      </div>
      <div id="shs-cart"></div>
      <div class="grid2">
        <label>Buyer <span class="muted small">(member or anyone, optional)</span>
          <span class="shop-buyer"><input name="buyer" id="shs-buyer" maxlength="80" placeholder="Type a member’s name or no."><span id="shs-mem"></span></span>
          <span class="shop-buyer-list" id="shs-mlist"></span></label>
        <label>Phone <span class="muted small">(optional)</span><input name="phone" maxlength="20" inputmode="tel"></label>
      </div>
      ${boss ? `<label>Section<select name="section"><option value="">Both / none</option><option value="gents">Gents</option><option value="ladies">Ladies</option></select></label>` : ''}
      <div><span class="lbl">Paid by</span><div class="chips tight">${['cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card'].map((m, k) => `<label class="chip"><input type="radio" name="method" value="${m}" ${k === 0 ? 'checked' : ''}>${METHOD_LABEL[m]}</label>`).join('')}</div></div>
      <label class="shs-ref" hidden>Transaction ID<input name="ref" maxlength="60"></label>
      ${recvByHTML()}
      <p class="shop-price-note small" id="shs-pnote" hidden></p>
      <div class="btn-row end"><button class="btn btn-primary" id="shs-save">Sell &amp; get receipt</button></div>
    </form>` });
  const f = body.querySelector('#sh-sell-form');
  const drawPick = () => {
    const q = $('shs-q').value.trim().toLowerCase();
    const list = avail.filter(i => !q || i.name.toLowerCase().includes(q)).slice(0, 24);
    $('shs-list').innerHTML = list.map(i => { const left = Number(i.stock) - (cart.get(i.id)?.qty || 0);
      return `<button type="button" class="shop-pick-btn" data-add="${i.id}" ${left <= 0 ? 'disabled' : ''}><b>${esc(i.name)}</b><span>${money(shopPrice(i))}${shopOfferOn(i) ? ` <s>${money(i.price)}</s>` : ''} · ${left <= 0 ? 'none left' : `${shopQty(left)} left`}</span></button>`; }).join('') || '<p class="muted small">No item found.</p>';
    $('shs-list').querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => {
      const i = avail.find(x => x.id === b.dataset.add), c = cart.get(i.id);
      if (c) c.qty = Math.min(Number(i.stock), c.qty + 1); else cart.set(i.id, { qty: 1, price: shopPrice(i) });
      drawCart(); drawPick();
    }));
  };
  const drawCart = () => {
    const rows = [...cart.entries()].map(([id, c]) => ({ i: avail.find(x => x.id === id), ...c }));
    const gross = rows.reduce((t, r) => t + r.qty * r.price, 0);
    const off = Math.min(gross, Math.round(disc.pct ? gross * Math.min(disc.v, 100) / 100 : disc.v)), total = gross - off;
    const changed = rows.filter(r => r.price !== shopPrice(r.i));
    SELL_TOTAL = { gross, off, total };
    $('shs-cart').innerHTML = rows.length ? `<div class="shop-cart">
      ${rows.map(r => `<div class="shop-line" data-line="${r.i.id}">
        <span class="shop-line-name"><b>${esc(r.i.name)}</b><span class="muted small">${shopQty(r.i.stock)} in stock · ${shopOfferOn(r.i) ? `<span class="shop-offer-t">${shopOfferText(r.i)}</span> (list ${money(r.i.price)})` : `list price ${money(r.i.price)}`}</span></span>
        <span class="qty-step"><button type="button" data-dq="-1" aria-label="One less">−</button><input type="number" min="1" max="${Number(r.i.stock)}" step="1" value="${r.qty}" data-q aria-label="Quantity"><button type="button" data-dq="1" aria-label="One more">＋</button></span>
        <label class="shop-line-price">Rs<input type="number" min="0" step="1" value="${r.price}" data-p aria-label="Price each"></label>
        <b class="shop-line-total">${money(r.qty * r.price)}</b>
        <button type="button" class="icon-btn" data-rm aria-label="Remove">✕</button>
      </div>`).join('')}
      <div class="shop-disc">
        <span>Discount on this sale</span>
        <span class="shop-disc-in"><input type="number" min="0" step="1" inputmode="numeric" id="shs-disc" value="${disc.v || ''}" placeholder="0" aria-label="Discount">
          <span class="seg sm" role="radiogroup"><button type="button" data-dk="rs" aria-selected="${!disc.pct}">Rs</button><button type="button" data-dk="pct" aria-selected="${disc.pct}">%</button></span></span>
        <b>${off ? '−' + money(off) : ''}</b>
      </div>
      ${off ? `<div class="shop-sub"><span>Before discount</span><span>${money(gross)}</span></div>` : ''}
      <div class="shop-cart-total"><span>Total</span><b>${money(total)}</b></div></div>`
      : '<p class="empty small">Tap an item above to add it to the sale.</p>';
    const pn = $('shs-pnote');
    const notes = [changed.length ? `Price changed for ${changed.map(r => esc(r.i.name)).join(', ')}.` : '', off ? `Discount ${money(off)}.` : ''].filter(Boolean);
    pn.hidden = !notes.length;
    pn.innerHTML = notes.join(' ') + (notes.length && !boss ? ' The administrator and manager will be told.' : '');
    $('shs-save').disabled = !rows.length || total <= 0;
    const dIn = $('shs-disc');
    if (dIn) {
      dIn.addEventListener('change', () => { disc.v = Math.max(0, Number(dIn.value) || 0); setTimeout(drawCart, 0); });
      $('shs-cart').querySelectorAll('[data-dk]').forEach(b => b.addEventListener('click', () => { disc.pct = b.dataset.dk === 'pct'; setTimeout(drawCart, 0); }));
    }
    $('shs-cart').querySelectorAll('[data-line]').forEach(row => {
      const id = row.dataset.line, c = cart.get(id), i = avail.find(x => x.id === id);
      // redraw after the current event (a 'change' fired by blur must not replace the box mid-click)
      const later = () => setTimeout(() => { drawCart(); drawPick(); }, 0);
      const setQ = v => { c.qty = Math.max(1, Math.min(Number(i.stock), Math.round(v) || 1)); later(); };
      row.querySelectorAll('[data-dq]').forEach(b => b.addEventListener('click', () => setQ(c.qty + Number(b.dataset.dq))));
      row.querySelector('[data-q]').addEventListener('change', e => setQ(Number(e.target.value)));
      row.querySelector('[data-p]').addEventListener('change', e => { c.price = Math.max(0, Math.round(Number(e.target.value) || 0)); later(); });
      row.querySelector('[data-rm]').addEventListener('click', () => { cart.delete(id); later(); });
    });
  };
  // buyer: pick a member, or just type a name
  const mbox = $('shs-mlist');
  const showMem = () => { $('shs-mem').innerHTML = member ? `<span class="pill">${esc(member.member_code || 'Member')}</span><button type="button" class="link-btn" id="shs-unm">not a member</button>` : '';
    $('shs-unm')?.addEventListener('click', () => { member = null; showMem(); }); };
  $('shs-buyer').addEventListener('input', debounce(async e => {
    member = null; showMem();
    const q = e.target.value.trim().replace(/[%,()]/g, '');
    if (q.length < 2) { mbox.innerHTML = ''; return; }
    let r = sb.from('members').select('id, full_name, member_code, section, phone').eq('active', true)
      .or(`full_name.ilike.%${q}%,member_code.ilike.%${q}%`).order('full_name').limit(6);
    if (ME.role === 'front_desk' && ME.section) r = r.eq('section', ME.section);
    const { data } = await r;
    mbox.innerHTML = (data || []).map(m => `<button type="button" data-m="${m.id}"><span class="sec-dot sec-${m.section}"></span>${esc(m.full_name)} <span class="muted small">${esc(m.member_code || '')}</span></button>`).join('');
    mbox.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => {
      member = data.find(x => x.id === b.dataset.m); $('shs-buyer').value = member.full_name; mbox.innerHTML = ''; showMem();
      if (f.section && member.section) f.section.value = member.section;
    }));
  }, 250));
  f.querySelectorAll('[name=method]').forEach(r => r.addEventListener('change', () => { f.querySelector('.shs-ref').hidden = f.method.value === 'cash'; }));
  $('shs-q').addEventListener('input', drawPick);
  drawPick(); drawCart();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (!cart.size) return toast('Add an item first', 'bad');
    await busy($('shs-save'), 'Selling…', async () => {
      const dIn = $('shs-disc'); if (dIn && Number(dIn.value || 0) !== disc.v) { disc.v = Math.max(0, Number(dIn.value) || 0); drawCart(); }
      if (SELL_TOTAL.total <= 0) return toast('The total must be more than Rs 0', 'bad');
      const lines = [...cart.entries()].map(([item, c]) => ({ item, qty: c.qty, price: c.price }));
      const { data, error } = await sb.rpc('shop_sell', { p_lines: lines, p_method: f.method.value, p_ref: f.ref.value.trim() || null,
        p_member: member?.id || null, p_buyer: member ? null : (f.buyer.value.trim() || null), p_phone: f.phone.value.trim() || member?.phone || null,
        p_section: f.section ? (f.section.value || null) : null, p_recv: f.recv_by?.value || ME.user.id, ...(SELL_TOTAL.off ? { p_discount: SELL_TOTAL.off } : {}) });
      if (error) return toast(isSetupErr(error) ? (SELL_TOTAL.off ? 'Discounts need 064_shop_discount.sql run in Supabase' : 'Run 063_shop.sql in Supabase first') : errText(error), 'bad');
      toast(`Sold: ${money(data.amount)}`, 'good');
      SHOP.items = []; if (currentView === 'shop') shopLoad();
      openReceipt({ t: 'sale', id: data.id, no: 'S' + data.receipt_no, at: data.sold_at, amount: Number(data.amount), method: data.method, by: data.received_by,
        who: data.description, section: data.section, what: SALE_KINDS.shop, kind: 'shop', ref: data.txn_ref, phone: data.visitor_phone, raw: data });
    });
  });
}

/* ---------- Stock arrived ---------- */
function shopStockIn(i) {
  if (!i) return;
  const body = openModal({ title: `Stock arrived · ${esc(i.name)}`, body: `
    <form id="shi-form" class="form" novalidate>
      <p class="muted small" style="margin-top:0">Now in stock: <b>${shopQty(i.stock)} ${esc(i.unit)}</b></p>
      <div class="grid2">
        <label>How many arrived *<input name="qty" type="number" min="1" step="1" inputmode="numeric" required></label>
        <label>Bill amount <span class="muted small">(total paid, optional)</span><input name="bill" type="number" min="0" step="1" inputmode="numeric"></label>
      </div>
      <div class="shi-paid" hidden>
        <div><span class="lbl">Paid from</span><div class="seg" role="radiogroup"><button type="button" data-from="drawer" aria-selected="true">Desk cash drawer</button><button type="button" data-from="other" aria-selected="false">${isBossRole(ME.role) ? 'Owner / bank' : 'Not from the drawer'}</button></div></div>
        <p class="muted small">The bill is added to Expenses as “Stock for sale”.</p>
      </div>
      <label>Note <span class="muted small">(optional)</span><input name="note" maxlength="160" placeholder="e.g. From Raja Bazaar, bill no. 452"></label>
      <div class="btn-row end"><button class="btn btn-primary" id="shi-save">Add to stock</button></div>
    </form>` });
  const f = body.querySelector('#shi-form'); let drawer = true;
  f.bill.addEventListener('input', () => { f.querySelector('.shi-paid').hidden = !(Number(f.bill.value) > 0); });
  f.querySelectorAll('[data-from]').forEach(b => b.addEventListener('click', () => { drawer = b.dataset.from === 'drawer'; f.querySelectorAll('[data-from]').forEach(x => x.setAttribute('aria-selected', x === b)); }));
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const qty = Number(f.qty.value);
    if (!(qty > 0)) return toast('Enter how many arrived', 'bad');
    await busy($('shi-save'), 'Saving…', async () => {
      const bill = Number(f.bill.value) || null;
      const { data, error } = await sb.rpc('shop_stock_in', { p_item: i.id, p_qty: qty, p_bill: bill, p_from_drawer: drawer, p_method: 'cash', p_note: f.note.value.trim() || null });
      if (error) return toast(errText(error), 'bad');
      toast(`${i.name}: ${shopQty(data.stock)} in stock${bill ? ` · ${money(bill)} added to expenses` : ''}`, 'good');
      closeModal(); route(true);
    });
  });
}

/* ---------- Add / edit an item (administrator / manager) ---------- */
function shopForm(i) {
  const edit = !!i, cost = edit ? SHOP.costs[i.id] : null;
  const body = openModal({ title: edit ? `Edit · ${esc(i.name)}` : 'Add an item to sell', body: `
    <form id="shf-form" class="form" novalidate autocomplete="off">
      <label>Name *<input name="name" maxlength="80" required value="${esc(i?.name || '')}" placeholder="e.g. Gym gloves (M), Lifting belt, Shaker bottle"></label>
      <div class="chips tight" role="radiogroup" aria-label="Category">${Object.entries(SHOP_CATS).map(([k, l]) => `<label class="chip"><input type="radio" name="cat" value="${k}" ${(i?.category || 'equipment') === k ? 'checked' : ''}>${l}</label>`).join('')}</div>
      ${SHOP.soonOk ? `<div class="shf-soon"><label class="switch"><input type="checkbox" name="soon" ${i?.coming_soon ? 'checked' : ''}><span class="track"></span><span><strong>Coming soon</strong><br><span class="muted small">Members see it with a “Coming soon” label. It can’t be sold until you switch this off.</span></span></label>
        <label id="shf-soonon" ${i?.coming_soon ? '' : 'hidden'}>Expected date <span class="muted small">(optional)</span><input name="soon_on" type="date" value="${i?.coming_on || ''}"></label></div>`
        : '<p class="hint small">To mark items as coming soon, run <b>086_shop_coming_soon.sql</b> in Supabase, then reload the app.</p>'}
      <div class="grid2">
        <label><span id="shf-pl">Selling price *</span><input name="price" type="number" min="0" step="1" inputmode="numeric" required value="${i && !(i.coming_soon && !Number(i.price)) ? Number(i.price) : ''}"></label>
        <label>Buying cost each <span class="muted small">(only you and managers see it)</span><input name="cost" type="number" min="0" step="1" inputmode="numeric" value="${cost ?? ''}"></label>
      </div>
      <div class="grid2">
        ${edit ? `<label>In stock<span class="shf-stock"><b>${shopQty(i.stock)}</b> <button type="button" class="link-btn" id="shf-count">Correct the count</button></span></label>` : `<label>How many you have now<input name="stock" type="number" min="0" step="1" inputmode="numeric" value="0"></label>`}
        <label>Warn when it’s down to<input name="low" type="number" min="0" step="1" inputmode="numeric" value="${i?.low_at != null ? Number(i.low_at) : ''}" placeholder="e.g. 2"></label>
      </div>
      <fieldset class="shf-offer"><legend>Offer <span class="muted small">(optional: applied by itself when it’s sold)</span></legend>
        <div class="grid3">
          <label>Type<select name="otype"><option value="">No offer</option><option value="pct" ${i?.offer_type === 'pct' ? 'selected' : ''}>% off</option><option value="rs" ${i?.offer_type === 'rs' ? 'selected' : ''}>Rs off each</option></select></label>
          <label>How much<input name="oval" type="number" min="0" step="1" inputmode="numeric" value="${i?.offer_value != null ? +Number(i.offer_value) : ''}"></label>
          <label>Until <span class="muted small">(optional)</span><input name="ountil" type="date" value="${i?.offer_until || ''}"></label>
        </div>
        <p class="muted small" id="shf-oprev"></p>
      </fieldset>
      <div class="grid2">
        <label>Sold in<select name="section"><option value="">Both sections</option><option value="gents" ${i?.section === 'gents' ? 'selected' : ''}>Gents only</option><option value="ladies" ${i?.section === 'ladies' ? 'selected' : ''}>Ladies only</option></select></label>
        <label>Counted in<input name="unit" maxlength="12" value="${esc(i?.unit || 'pcs')}" placeholder="pcs, pairs, boxes"></label>
      </div>
      <label>Note <span class="muted small">(optional: sizes, colours, supplier)</span><input name="note" maxlength="200" value="${esc(i?.note || '')}"></label>
      <div class="shf-photo"><span class="shf-photo-prev" id="shf-pp">${i?.photo_path ? `<img src="${esc(shopPhotoUrl(i.photo_path))}" alt="">` : ''}</span>
        <label class="btn btn-ghost sm"><input type="file" name="photo" accept="image/*" hidden>${i?.photo_path ? 'Change picture' : '＋ Add a picture'}</label>
        <span class="muted small">Optional. Shown here and in the members’ Giants Gear.</span></div>
      ${edit ? `<label class="switch"><input type="checkbox" name="active" ${i.active ? 'checked' : ''}><span class="track"></span><span><strong>Still selling this</strong><br><span class="muted small">Switch off to hide it from Sell; its history stays.</span></span></label>` : ''}
      <div class="btn-row end"><button class="btn btn-primary" id="shf-save">${edit ? 'Save' : 'Add item'}</button></div>
    </form>` });
  const f = body.querySelector('#shf-form');
  const oPrev = () => { const t = { price: Number(f.price.value) || 0, offer_type: f.otype.value, offer_value: Number(f.oval.value) || 0, offer_until: f.ountil.value || null };
    $('shf-oprev').textContent = t.offer_type && t.offer_value ? (shopOfferOn(t) ? `Sells for ${money(shopPrice(t))} instead of ${money(t.price)}.` : 'This offer has ended.') : ''; };
  ['price', 'otype', 'oval', 'ountil'].forEach(n => f[n].addEventListener('input', oPrev)); oPrev();
  const isSoon = () => !!f.elements.soon?.checked;
  const drawSoon = () => { if ($('shf-soonon')) $('shf-soonon').hidden = !isSoon(); $('shf-pl').innerHTML = isSoon() ? 'Selling price <span class="muted small">(optional for now)</span>' : 'Selling price *'; };
  f.elements.soon?.addEventListener('change', drawSoon); drawSoon();
  $('shf-count')?.addEventListener('click', () => shopCount(i));
  f.photo.addEventListener('change', () => { const fl = f.photo.files[0]; if (fl) $('shf-pp').innerHTML = `<img src="${URL.createObjectURL(fl)}" alt="">`; });
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (!f.name.value.trim()) return toast('Give the item a name', 'bad');
    if (f.price.value === '' && !isSoon()) return toast('Enter the selling price', 'bad');
    if (i?.coming_soon && !isSoon() && !(Number(f.price.value) > 0)) return toast('Enter the selling price before you put it on sale', 'bad');
    if (f.otype.value === 'pct' && Number(f.oval.value) > 100) return toast('An offer can’t be more than 100%', 'bad');
    await busy($('shf-save'), 'Saving…', async () => {
      const p = { id: i?.id || null, name: f.name.value.trim(), category: f.cat.value, price: Number(f.price.value), cost: f.cost.value === '' ? '' : Number(f.cost.value),
        offer_type: f.otype.value && Number(f.oval.value) > 0 ? f.otype.value : '', offer_value: f.oval.value === '' ? '' : Number(f.oval.value), offer_until: f.ountil.value || '',
        low_at: f.low.value === '' ? '' : Number(f.low.value), section: f.section.value, unit: f.unit.value.trim() || 'pcs', note: f.note.value.trim(),
        ...(edit ? { active: f.active.checked } : { stock: Number(f.stock.value) || 0 }) };
      const { data: newId, error } = await sb.rpc('shop_item_save', { p });
      if (error) return toast(isSetupErr(error) ? 'Run 063_shop.sql in Supabase first' : errText(error), 'bad');
      if (f.elements.soon && (isSoon() || i?.coming_soon)) {
        const r = await sb.rpc('shop_item_soon', { p_item: edit ? i.id : newId, p_soon: isSoon(), p_on: isSoon() ? f.soon_on.value || null : null });
        if (r.error) toast(isSetupErr(r.error) ? 'Saved, but not as coming soon: run 086_shop_coming_soon.sql in Supabase' : errText(r.error), 'bad');
      }
      if (f.photo.files[0]) await shopSavePhoto(edit ? i : { id: newId }, f.photo.files[0]);
      toast(edit ? 'Saved' : `${p.name} added`, 'good'); closeModal(); route(true);
    });
  });
}
function shopCount(i) {
  const body = openModal({ title: `Count · ${esc(i.name)}`, body: `
    <form id="shc-form" class="form" novalidate>
      <p class="muted small" style="margin-top:0">The app says <b>${shopQty(i.stock)} ${esc(i.unit)}</b>. Enter what is really there; the difference is kept in the history.</p>
      <label>Counted *<input name="n" type="number" min="0" step="1" inputmode="numeric" required></label>
      <label>Why it’s different <span class="muted small">(optional)</span><input name="note" maxlength="160" placeholder="e.g. One pair damaged, given free to a member"></label>
      <div class="btn-row end"><button class="btn btn-primary" id="shc-save">Save count</button></div>
    </form>` });
  const f = body.querySelector('#shc-form');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (f.n.value === '') return toast('Enter the number you counted', 'bad');
    await busy($('shc-save'), 'Saving…', async () => {
      const { error } = await sb.rpc('shop_adjust', { p_item: i.id, p_count: Number(f.n.value), p_note: f.note.value.trim() || null });
      if (error) return toast(errText(error), 'bad');
      toast('Stock count saved', 'good'); closeModal(); route(true);
    });
  });
}

/* ---------- History ---------- */
const shopMoveRow = (m, withItem = true) => {
  const [l, cls] = SHOP_MOVE[m.kind] || [m.kind, ''], it = SHOP.items.find(x => x.id === m.item_id);
  return `<tr><td>${tsShort(m.at)}</td>${withItem ? `<td><b>${esc(it?.name || 'Item')}</b></td>` : ''}<td><span class="mv ${cls}">${l}</span></td>
    <td class="num ${m.qty > 0 ? 'ok' : ''}">${m.qty > 0 ? '+' : '−'}${shopQty(Math.abs(m.qty))}</td>
    <td>${m.unit_price != null && m.kind === 'sale' ? `${money(m.unit_price)}${m.list_price != null && Number(m.list_price) !== Number(m.unit_price) ? ` <span class="muted small">(list ${money(m.list_price)}${m.offer_price != null && Number(m.offer_price) !== Number(m.list_price) ? `, offer ${money(m.offer_price)}` : ''}${Number(m.discount) ? `, discount ${money(m.discount)}` : ''})</span>` : ''}` : ''}</td>
    <td>${m.receipt_no ? `S${m.receipt_no}` : ''}${m.note ? `<span class="muted small">${m.receipt_no ? ' · ' : ''}${esc(m.note)}</span>` : ''}</td>
    <td class="num">${m.stock_after != null ? shopQty(m.stock_after) : ''}</td><td>${esc(nameOf(m.by_staff))}</td></tr>`;
};
const shopMoveHead = (withItem = true) => `<thead><tr><th>When</th>${withItem ? '<th>Item</th>' : ''}<th>What</th><th class="num">Qty</th><th>Price</th><th>Receipt / note</th><th class="num">Left</th><th>By</th></tr></thead>`;
async function shopHistoryTab(body) {
  await staffNames().catch(() => {});
  const { data, error } = await sb.from('shop_moves').select('*').order('at', { ascending: false }).limit(150);
  if (error) { body.innerHTML = `<p class="error">${esc(errText(error))}</p>`; return; }
  const ids = new Set(SHOP.items.map(i => i.id)), list = (data || []).filter(m => ids.has(m.item_id));
  body.innerHTML = `<section class="panel"><h2>Stock history</h2>${list.length
    ? `<div class="table-wrap"><table class="table shop-moves">${shopMoveHead()}<tbody>${list.map(m => shopMoveRow(m)).join('')}</tbody></table></div>`
    : '<p class="empty">Nothing sold or added yet.</p>'}</section>`;
}
async function shopItemHistory(i) {
  if (!i) return;
  await staffNames().catch(() => {});
  const body = openModal({ title: `History · ${esc(i.name)}`, wide: true, body: '<div class="charging"><span></span></div>' });
  const { data, error } = await sb.from('shop_moves').select('*').eq('item_id', i.id).order('at', { ascending: false }).limit(200);
  body.innerHTML = error ? `<p class="error">${esc(errText(error))}</p>` : data.length
    ? `<p class="muted small" style="margin-top:0">${shopQty(i.stock)} ${esc(i.unit)} in stock now.</p><div class="table-wrap"><table class="table shop-moves">${shopMoveHead(false)}<tbody>${data.map(m => shopMoveRow(m, false)).join('')}</tbody></table></div>`
    : '<p class="empty">Nothing sold or added yet.</p>';
}

/* ---------- Sales & profit (administrator / manager) ---------- */
async function shopReportTab(body) {
  const now = new Date(), y = now.getFullYear(), mo = now.getMonth();
  const from = SHOP.month === 'last' ? new Date(y, mo - 1, 1) : new Date(y, mo, 1), to = SHOP.month === 'last' ? new Date(y, mo, 1) : new Date(y, mo + 1, 1);
  const [mv, mc] = await Promise.all([
    sb.from('shop_moves').select('*').gte('at', from.toISOString()).lt('at', to.toISOString()),
    sb.from('shop_move_costs').select('move_id, unit_cost'),
  ]);
  if (mv.error) { body.innerHTML = `<p class="error">${esc(errText(mv.error))}</p>`; return; }
  const cost = new Map((mc.data || []).map(x => [x.move_id, x.unit_cost == null ? null : Number(x.unit_cost)]));
  // a cancelled sale's 'return' cancels its 'sale' lines
  const testSales = TEST_IDS.size ? new Set(((await sb.from('sales').select('id').in('member_id', [...TEST_IDS])).data || []).map(x => x.id)) : new Set();
  if (testSales.size) mv.data = mv.data.filter(m => !testSales.has(m.sale_id));   // test members (065) don't count
  const returned = new Set(mv.data.filter(m => m.kind === 'return' && m.receipt_no).map(m => m.receipt_no + ':' + m.item_id));
  const sold = mv.data.filter(m => m.kind === 'sale' && !returned.has(m.receipt_no + ':' + m.item_id));
  const per = {};
  let noCost = 0;
  sold.forEach(m => {
    const r = per[m.item_id] = per[m.item_id] || { qty: 0, rev: 0, cost: 0, known: true };
    const q = -Number(m.qty), c = cost.get(m.id);
    r.qty += q; r.rev += q * Number(m.unit_price || 0);
    if (c == null) { r.known = false; noCost += q; } else r.cost += q * c;
  });
  const bought = mv.data.filter(m => m.kind === 'in').reduce((t, m) => t + Number(m.qty) * (cost.get(m.id) || 0), 0);
  const rows = Object.entries(per).map(([id, r]) => ({ i: SHOP.items.find(x => x.id === id), ...r })).sort((a, b) => b.rev - a.rev);
  const rev = rows.reduce((t, r) => t + r.rev, 0), cog = rows.reduce((t, r) => t + r.cost, 0);
  body.innerHTML = `
    <div class="seg" style="margin-bottom:.8rem"><button data-mo="this" aria-selected="${SHOP.month !== 'last'}">This month</button><button data-mo="last" aria-selected="${SHOP.month === 'last'}">Last month</button></div>
    <div class="stats pay-stats">
      <div class="stat tone-yellow"><span class="stat-label">Sold</span><span class="stat-value">${money(rev)}</span><span class="stat-sub">${rows.reduce((t, r) => t + r.qty, 0)} items</span></div>
      <div class="stat"><span class="stat-label">Buying cost of what was sold</span><span class="stat-value">${money(cog)}</span><span class="stat-sub">${noCost ? `${shopQty(noCost)} sold with no cost entered` : 'from the cost of each item'}</span></div>
      <div class="stat ${rev - cog >= 0 ? '' : 'tone-red'}"><span class="stat-label">Profit</span><span class="stat-value">${money(rev - cog)}</span><span class="stat-sub">${rev ? Math.round((rev - cog) / rev * 100) + '% of sales' : '–'}</span></div>
      <div class="stat"><span class="stat-label">Stock bought</span><span class="stat-value">${money(bought)}</span><span class="stat-sub">in Expenses as Stock for sale</span></div>
    </div>
    <section class="panel"><h2>By item</h2>${rows.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Item</th><th class="num">Sold</th><th class="num">Sales</th><th class="num">Cost</th><th class="num">Profit</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td><b>${esc(r.i?.name || 'Item')}</b></td><td class="num">${shopQty(r.qty)}</td><td class="num">${money(r.rev)}</td>
        <td class="num">${r.known ? money(r.cost) : `${money(r.cost)} <span class="muted small" title="Some sold with no cost entered">+?</span>`}</td><td class="num"><b>${money(r.rev - r.cost)}</b></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="empty">Nothing sold in this month.</p>'}
    ${noCost ? '<p class="muted small">Add the buying cost in Edit (or a bill amount when stock arrives) so profit is complete.</p>' : ''}</section>`;
  body.querySelectorAll('[data-mo]').forEach(b => b.addEventListener('click', () => { SHOP.month = b.dataset.mo; route(true); }));
}
