// Inventory: machines, weights, attachments, consumables… their condition, stock and what to buy.
// Everyone on the staff can see it, add to it and report problems.
const INV = { filter: 'all', cat: '', sec: '', q: '', items: [], ok: true };

const INV_CATS = { cardio: 'Cardio machines', machine: 'Strength machines', free_weights: 'Free weights', attachment: 'Attachments & handles',
  accessory: 'Mats, bands & accessories', consumable: 'Consumables', furniture: 'Furniture & lockers', electronics: 'Electronics', other: 'Other' };
const INV_COND = { new: ['New', 'c-new'], good: ['Good', 'c-good'], fair: ['Fair, worn', 'c-fair'], needs_repair: ['Needs repair', 'c-repair'], out_of_order: ['Out of order', 'c-out'], retired: ['Retired', 'c-retired'] };
const INV_SETUP = '<div class="hint">The inventory needs <b>017_inventory.sql</b> run in Supabase (SQL Editor). Then reload the app.</div>';
const INV_STARTER = {
  cardio: ['Treadmill', 'Exercise bike', 'Cross trainer', 'Rowing machine', 'Stair climber'],
  machine: ['Smith machine', 'Leg press', 'Lat pulldown', 'Seated row', 'Cable crossover', 'Chest press', 'Pec deck', 'Leg extension', 'Leg curl', 'Shoulder press', 'Hack squat', 'Squat rack', 'Flat bench', 'Incline bench', 'Decline bench', 'Preacher curl bench'],
  free_weights: ['Dumbbell set', 'Olympic barbell', 'EZ curl bar', 'Weight plates', 'Kettlebells', 'Dumbbell rack'],
  attachment: ['Tricep rope', 'V-bar', 'Straight bar', 'D-handles', 'Ankle straps', 'Lat bar', 'Barbell clips / collars'],
  accessory: ['Yoga mats', 'Resistance bands', 'Skipping ropes', 'Medicine balls', 'Gym balls', 'Foam rollers', 'Weight belts'],
  consumable: ['Cleaning spray', 'Hand sanitiser', 'Tissue rolls', 'Towels', 'Drinking water bottles', 'Chalk', 'Garbage bags', 'Hand wash'],
  electronics: ['Speakers', 'Air conditioner', 'Fans', 'TV / screen', 'Water dispenser', 'Weighing scale'],
  furniture: ['Lockers', 'Mirrors', 'Benches (changing room)', 'Reception desk chair'],
};

const invLow = i => i.min_quantity != null && Number(i.quantity) <= Number(i.min_quantity);
const invBroken = i => i.condition === 'needs_repair' || i.condition === 'out_of_order';
const invStale = i => i.condition !== 'retired' && (!i.last_checked_at || Date.now() - new Date(i.last_checked_at) > 30 * 864e5);
const qtyTxt = i => `${+Number(i.quantity).toFixed(2)} ${esc(i.unit || 'pcs')}`;
const INV_FILTERS = [
  ['all', 'All items', () => true],
  ['broken', 'Repair / out of order', invBroken],
  ['low', 'Running low', invLow],
  ['buy', 'To buy', i => i.needs_purchase],
  ['stale', 'Not checked in 30 days', invStale],
];

VIEWS.inventory = {
  title: 'Inventory',
  async render(el) {
    el.innerHTML = '<div class="charging"><span></span></div>';
    await loadInventory();
    if (currentView !== 'inventory') return;
    if (!INV.ok) { el.innerHTML = INV_SETUP; return; }
    const boss = isBossRole(ME.role);
    el.innerHTML = `
      <div class="inv-page">
        <div class="inv-head">
          <p class="muted">Machines, weights, attachments and consumables. Anyone on the staff can report a problem, update the stock or ask for something to be bought.</p>
          <div class="btn-row">
            <button class="btn btn-ghost" id="inv-csv">Download<span class="hide-sm"> list</span></button>
            ${INV.items.length < 15 ? '<button class="btn btn-ghost" id="inv-starter">Add common <span class="hide-sm">gym </span>items</button>' : ''}
            <button class="btn btn-primary" id="inv-add">＋ Add item</button>
          </div>
        </div>
        <div class="inv-tiles" id="inv-tiles"></div>
        <div class="inv-filters">
          <div class="chips tight inv-cats"><button class="chip ${!INV.cat ? 'on' : ''}" data-cat="">All</button>${Object.entries(INV_CATS).map(([k, l]) => `<button class="chip ${INV.cat === k ? 'on' : ''}" data-cat="${k}">${l}</button>`).join('')}</div>
          <div class="inv-filter-row">
            <select id="inv-sec" aria-label="Section"><option value="">Both sections</option><option value="gents" ${INV.sec === 'gents' ? 'selected' : ''}>Gents</option><option value="ladies" ${INV.sec === 'ladies' ? 'selected' : ''}>Ladies</option></select>
            <input type="search" id="inv-q" placeholder="Search name, brand or place" value="${esc(INV.q)}">
          </div>
        </div>
        <div id="inv-list"></div>
      </div>`;
    el.querySelectorAll('[data-cat]').forEach(b => b.addEventListener('click', () => { INV.cat = b.dataset.cat; el.querySelectorAll('[data-cat]').forEach(x => x.classList.toggle('on', x === b)); drawInventory(); }));
    $('inv-sec').addEventListener('change', e => { INV.sec = e.target.value; drawInventory(); });
    $('inv-q').addEventListener('input', debounce(e => { INV.q = e.target.value.trim().toLowerCase(); drawInventory(); }, 200));
    $('inv-add').addEventListener('click', () => invForm(null));
    $('inv-starter')?.addEventListener('click', invStarter);
    $('inv-csv').addEventListener('click', () => downloadCSV(`inventory-${todayISO()}.csv`, [
      ['Item', 'Category', 'Section', 'Place', 'Brand', 'Quantity', 'Unit', 'Buy more at', 'Condition', 'To buy', 'What to buy', ...(boss ? ['Cost', 'Bought on'] : []), 'Last checked', 'Notes'],
      ...INV.items.map(i => [i.name, INV_CATS[i.category], SECTION_LABEL[i.section] || 'Both', i.location || '', i.brand || '', Number(i.quantity), i.unit, i.min_quantity ?? '',
        INV_COND[i.condition][0], i.needs_purchase ? 'Yes' : '', i.purchase_note || '', ...(boss ? [i.cost ?? '', i.bought_on || ''] : []),
        i.last_checked_at ? new Date(i.last_checked_at).toLocaleDateString('en-GB') : '', i.notes || ''])]));
    drawInventory();
  },
};

async function loadInventory() {
  const { data, error } = await sb.from('inventory_items').select('*').order('category').order('name');
  INV.ok = !error; INV.items = data || [];
  await staffNames().catch(() => {});
}

function drawInventory() {
  const box = $('inv-list'); if (!box) return;
  const live = INV.items.filter(i => i.condition !== 'retired' || INV.filter === 'all');
  $('inv-tiles').innerHTML = INV_FILTERS.map(([k, l, fn]) => {
    const n = (k === 'all' ? INV.items : live).filter(fn).length;
    return `<button class="inv-tile t-${k} ${INV.filter === k ? 'on' : ''}" data-f="${k}"><b>${n}</b><span>${l}</span></button>`;
  }).join('');
  $('inv-tiles').querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { INV.filter = b.dataset.f; drawInventory(); }));
  const f = INV_FILTERS.find(x => x[0] === INV.filter)[2];
  const list = INV.items.filter(i => f(i) && (INV.filter === 'all' || i.condition !== 'retired') && (!INV.cat || i.category === INV.cat)
    && (!INV.sec || !i.section || i.section === INV.sec)
    && (!INV.q || [i.name, i.brand, i.location, i.notes].some(v => (v || '').toLowerCase().includes(INV.q))));
  if (!INV.items.length) {
    box.innerHTML = `<div class="empty-big"><strong>No items yet</strong><span class="muted">Tap <b>Add common gym items</b> to tick what you have, or add them one by one.</span></div>`;
    return;
  }
  if (!list.length) { box.innerHTML = '<div class="empty-big"><strong>Nothing here</strong><span class="muted">All good in this list.</span></div>'; return; }
  const groups = {};
  list.forEach(i => (groups[i.category] = groups[i.category] || []).push(i));
  box.innerHTML = Object.keys(INV_CATS).filter(k => groups[k]).map(k => `
    <section class="inv-group"><h3 class="sub-h">${INV_CATS[k]} <span class="muted">${groups[k].length}</span></h3>
      <div class="inv-grid">${groups[k].map(invCard).join('')}</div></section>`).join('');
  wireInvCards(box);
}

function invCard(i) {
  const [cl, cc] = INV_COND[i.condition], cons = i.category === 'consumable' || i.min_quantity != null;
  const checked = i.last_checked_at ? Math.floor((Date.now() - new Date(i.last_checked_at)) / 864e5) : null;
  return `<article class="inv-card ${cc} ${i.needs_purchase ? 'buy' : ''}" data-id="${i.id}">
    <div class="inv-top">
      <div class="inv-name"><b>${esc(i.name)}</b><span class="muted small">${[i.brand, i.location, i.section ? SECTION_LABEL[i.section] : null].filter(Boolean).map(esc).join(' · ') || '&nbsp;'}</span></div>
      <span class="cond ${cc}">${cl}</span>
    </div>
    <div class="inv-mid">
      ${cons ? `<div class="inv-qty ${invLow(i) ? 'low' : ''}"><button data-dq="-1" aria-label="One less">−</button><span><b>${qtyTxt(i)}</b>${i.min_quantity != null ? `<small>buy more at ${+Number(i.min_quantity).toFixed(2)}</small>` : ''}</span><button data-dq="1" aria-label="One more">+</button></div>`
        : `<span class="inv-count">${qtyTxt(i)}</span>`}
      <span class="muted small inv-checked ${invStale(i) ? 'stale' : ''}">${checked === null ? 'Never checked' : checked === 0 ? 'Checked today' : `Checked ${checked} day${checked === 1 ? '' : 's'} ago`}</span>
    </div>
    ${i.needs_purchase ? `<p class="inv-buy">🛒 To buy${i.purchase_note ? `: ${esc(i.purchase_note)}` : ''}</p>` : ''}
    ${i.notes ? `<p class="inv-notes">${esc(i.notes)}</p>` : ''}
    <div class="inv-actions">
      <button class="btn btn-ghost sm" data-act="report">${invBroken(i) ? 'Update' : 'Report problem'}</button>
      ${i.needs_purchase ? '<button class="btn btn-primary sm" data-act="bought">Bought ✓</button>' : '<button class="btn btn-ghost sm" data-act="buy">Need to buy</button>'}
      <button class="btn btn-ghost sm" data-act="check" title="Mark as checked today">✓ Checked</button>
      <button class="btn btn-ghost sm" data-act="more" aria-label="More">⋯</button>
    </div>
  </article>`;
}

function wireInvCards(box) {
  box.querySelectorAll('.inv-card').forEach(card => {
    const i = INV.items.find(x => x.id === card.dataset.id);
    card.querySelectorAll('[data-dq]').forEach(b => b.addEventListener('click', () => invSave(i, { quantity: Math.max(0, Number(i.quantity) + Number(b.dataset.dq)) }, null, true)));
    card.querySelector('[data-act="report"]').addEventListener('click', () => invReport(i));
    card.querySelector('[data-act="buy"]')?.addEventListener('click', () => invBuy(i));
    card.querySelector('[data-act="bought"]')?.addEventListener('click', () => invBought(i));
    card.querySelector('[data-act="check"]').addEventListener('click', e => busy(e.currentTarget, '…', () => invSave(i, { checked: true }, null, false, 'Marked as checked ✓')));
    card.querySelector('[data-act="more"]').addEventListener('click', () => invDetail(i));
  });
}

// Save through inventory_update so the change goes into the history with its note
async function invSave(i, changes, note, quiet = false, msg = 'Saved') {
  const { error } = await sb.rpc('inventory_update', { p_item: i.id, p_changes: changes, p_note: note || null });
  if (error) { toast(errText(error), 'bad'); return false; }
  if ('quantity' in changes) i.quantity = changes.quantity;
  if ('condition' in changes) i.condition = changes.condition;
  if ('needs_purchase' in changes) i.needs_purchase = changes.needs_purchase;
  if ('purchase_note' in changes) i.purchase_note = changes.purchase_note || null;
  if (changes.checked) { i.last_checked_at = new Date().toISOString(); i.last_checked_by = ME.user.id; }
  if (!quiet) toast(msg, 'good');
  drawInventory(); invBadge();
  return true;
}

function condButtons(cur) {
  return `<div class="cond-pick" role="radiogroup" aria-label="Condition">${Object.entries(INV_COND).map(([k, [l, c]]) =>
    `<label class="cond-opt ${c}"><input type="radio" name="cond" value="${k}" ${k === cur ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
}

function invReport(i) {
  const body = openModal({ title: `${esc(i.name)}`, body: `
    <form id="ir-form" class="form" novalidate>
      <span class="lbl">Condition now</span>
      ${condButtons(i.condition)}
      <label>What’s wrong / what was done <span class="muted small">(goes into the history)</span><input name="note" maxlength="200" placeholder="e.g. Belt slipping, cable frayed, repaired by technician"></label>
      <div class="grid2">
        <label>Quantity<input name="qty" type="number" min="0" step="1" value="${+Number(i.quantity)}"></label>
        <label class="check" style="align-self:end"><input type="checkbox" name="buy" ${i.needs_purchase ? 'checked' : ''}> Needs a new one / to buy</label>
      </div>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="ir-save">Save</button></div>
    </form>` });
  body.querySelector('#ir-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target.elements, ch = {};
    const cond = body.querySelector('[name=cond]:checked').value;
    if (cond !== i.condition) ch.condition = cond;
    if (Number(f.qty.value) !== Number(i.quantity)) ch.quantity = Math.max(0, Number(f.qty.value || 0));
    if (f.buy.checked !== i.needs_purchase) { ch.needs_purchase = f.buy.checked; if (f.buy.checked && f.note.value.trim()) ch.purchase_note = f.note.value.trim(); }
    if ((cond === 'needs_repair' || cond === 'out_of_order') && !f.note.value.trim() && ch.condition) return toast('Write what’s wrong, so it can be fixed', 'bad');
    if (!Object.keys(ch).length && !f.note.value.trim()) return closeModal();
    if (!Object.keys(ch).length) ch.checked = true;
    await busy($('ir-save'), 'Saving…', async () => { if (await invSave(i, ch, f.note.value.trim(), false, ch.condition && invBroken({ condition: ch.condition }) ? 'Reported. The administrator is told.' : 'Saved')) closeModal(); });
  });
}

function invBuy(i) {
  const body = openModal({ title: `Need to buy · ${esc(i.name)}`, body: `
    <form id="ib-form" class="form" novalidate>
      <label>What to buy <span class="muted small">(how many, which kind)</span><input name="what" maxlength="160" placeholder="${i.category === 'consumable' ? 'e.g. 6 bottles' : 'e.g. New belt / a second one'}" autofocus></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="ib-save">Add to the buy list</button></div>
    </form>` });
  body.querySelector('#ib-form').addEventListener('submit', async e => {
    e.preventDefault();
    const what = e.target.elements.what.value.trim();
    await busy($('ib-save'), 'Saving…', async () => { if (await invSave(i, { needs_purchase: true, purchase_note: what }, what, false, 'Added to the buy list')) closeModal(); });
  });
}

function invBought(i) {
  const cons = i.category === 'consumable' || i.min_quantity != null;
  const body = openModal({ title: `Bought · ${esc(i.name)}`, body: `
    <form id="ibo-form" class="form" novalidate>
      ${i.purchase_note ? `<p class="muted">Asked for: ${esc(i.purchase_note)}</p>` : ''}
      <div class="grid2">
        <label>${cons ? 'How many came' : 'Extra units (if any)'}<input name="added" type="number" min="0" step="1" value="${cons ? '' : 0}"></label>
        <label>Price paid <span class="muted small">(Rs)</span><input name="cost" type="number" min="0" step="1"></label>
      </div>
      ${!cons ? `<span class="lbl">Condition now</span>${condButtons(i.condition === 'out_of_order' || i.condition === 'needs_repair' ? 'good' : i.condition)}` : ''}
      <label class="check"><input type="checkbox" name="expense" checked> Also add the price to Payments → Expenses</label>
      <label class="check"><input type="checkbox" name="drawer"> Paid from the desk cash drawer</label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="ibo-save">Save</button></div>
    </form>` });
  body.querySelector('#ibo-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target.elements, added = Number(f.added.value || 0), cost = Number(f.cost.value || 0);
    const ch = { needs_purchase: false, purchase_note: '', checked: true };
    if (added) ch.quantity = Number(i.quantity) + added;
    const cond = body.querySelector('[name=cond]:checked')?.value; if (cond && cond !== i.condition) ch.condition = cond;
    await busy($('ibo-save'), 'Saving…', async () => {
      if (f.expense.checked && cost > 0) {
        const cat = i.category === 'consumable' ? 'supplies' : i.condition === 'needs_repair' || i.condition === 'out_of_order' ? 'repairs' : 'equipment';
        const { error } = await sb.from('expenses').insert({ category: cat, amount: cost, spent_on: todayISO(), from_drawer: f.drawer.checked, method: 'cash',
          note: `${i.name}${i.purchase_note ? ' · ' + i.purchase_note : ''}`, section: i.section || ME.section || null, created_by: ME.user.id });
        if (error) toast(isSetupErr(error) ? 'Saved, but the expense needs 015_payments.sql run first.' : 'Saved, but the expense didn’t save: ' + errText(error), 'bad');
      }
      if (await invSave(i, ch, `Bought${added ? ` ${added} ${i.unit}` : ''}${cost ? ` for ${money(cost)}` : ''}`, false, 'Marked as bought ✓')) closeModal();
    });
  });
}

async function invDetail(i) {
  const boss = isBossRole(ME.role);
  const body = openModal({ title: esc(i.name), body: '<div class="charging"><span></span></div>', wide: true });
  const [{ data: log }, photo] = await Promise.all([
    sb.from('inventory_log').select('*').eq('item_id', i.id).order('at', { ascending: false }).limit(40),
    i.photo_path ? sb.storage.from('paper-forms').createSignedUrl(i.photo_path, 600) : Promise.resolve({ data: null }),
  ]);
  const line = l => {
    const who = nameOf(l.by_staff);
    const txt = { added: 'Added to the inventory', condition: `${INV_COND[l.old_val]?.[0] || l.old_val} → <b>${INV_COND[l.new_val]?.[0] || l.new_val}</b>`, quantity: `Quantity ${+l.old_val} → <b>${+l.new_val}</b>`,
      buy: `Asked to buy${l.new_val ? `: ${esc(l.new_val)}` : ''}`, bought: 'Bought ✓', checked: 'Checked', edited: 'Details edited' }[l.what] || esc(l.what);
    return `<li><span class="muted small">${new Date(l.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', hour: 'numeric', minute: '2-digit' })}</span><span>${txt}${l.note && l.what !== 'buy' ? ` · <i>${esc(l.note)}</i>` : ''} <span class="muted small">— ${esc(who)}</span></span></li>`;
  };
  setModal(esc(i.name), `
    <div class="inv-detail">
      ${photo.data?.signedUrl ? `<img class="proof-img" src="${esc(photo.data.signedUrl)}" alt="">` : ''}
      <dl class="inv-dl">
        <div><dt>Category</dt><dd>${INV_CATS[i.category]}</dd></div>
        <div><dt>Condition</dt><dd><span class="cond ${INV_COND[i.condition][1]}">${INV_COND[i.condition][0]}</span></dd></div>
        <div><dt>Quantity</dt><dd>${qtyTxt(i)}${i.min_quantity != null ? ` · buy more at ${+i.min_quantity}` : ''}</dd></div>
        <div><dt>Section</dt><dd>${SECTION_LABEL[i.section] || 'Both / shared'}</dd></div>
        ${i.location ? `<div><dt>Place</dt><dd>${esc(i.location)}</dd></div>` : ''}
        ${i.brand ? `<div><dt>Brand / model</dt><dd>${esc(i.brand)}</dd></div>` : ''}
        ${boss && (i.cost || i.bought_on) ? `<div><dt>Bought</dt><dd>${i.cost ? money(i.cost) : ''}${i.bought_on ? ` on ${fmtDay(i.bought_on)}` : ''}</dd></div>` : ''}
        ${i.notes ? `<div><dt>Notes</dt><dd>${esc(i.notes)}</dd></div>` : ''}
      </dl>
      <h3 class="sub-h">History</h3>
      ${log?.length ? `<ul class="inv-log">${log.map(line).join('')}</ul>` : '<p class="empty">No history yet.</p>'}
    </div>
    <div class="btn-row end">
      ${boss ? '<button class="btn btn-ghost danger" id="inv-del">Delete item</button>' : ''}
      <button class="btn btn-ghost" id="inv-edit">Edit details</button>
      <button class="btn btn-primary" data-close>Done</button>
    </div>`);
  $('inv-edit').addEventListener('click', () => invForm(i));
  $('inv-del')?.addEventListener('click', e => { if (!confirmInline(e.currentTarget, 'Tap again to delete')) return; busy(e.currentTarget, '…', async () => {
    const { error } = await sb.from('inventory_items').delete().eq('id', i.id);
    if (error) return toast(errText(error), 'bad');
    INV.items = INV.items.filter(x => x.id !== i.id); closeModal(); drawInventory(); toast('Item deleted'); invBadge();
  }); });
}

function invForm(i) {
  const boss = isBossRole(ME.role), edit = !!i;
  i = i || { category: INV.cat || 'machine', condition: 'good', quantity: 1, unit: 'pcs', section: ME.role === 'front_desk' ? null : null };
  const body = openModal({ title: edit ? `Edit · ${esc(i.name)}` : 'Add an item', body: `
    <form id="inv-form" class="form" novalidate autocomplete="off">
      <label>Name *<input name="name" maxlength="80" value="${esc(i.name || '')}" placeholder="e.g. Treadmill 2, 10 kg dumbbells (pair), Cleaning spray"></label>
      <div class="grid2">
        <label>Category<select name="cat">${Object.entries(INV_CATS).map(([k, l]) => `<option value="${k}" ${i.category === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Section<select name="sec"><option value="">Both / shared</option><option value="gents" ${i.section === 'gents' ? 'selected' : ''}>Gents</option><option value="ladies" ${i.section === 'ladies' ? 'selected' : ''}>Ladies</option></select></label>
      </div>
      <div class="grid3">
        <label>Quantity<input name="qty" type="number" min="0" step="1" value="${+Number(i.quantity)}"></label>
        <label>Unit<input name="unit" maxlength="20" value="${esc(i.unit || 'pcs')}" list="inv-units"></label>
        <label>Buy more at <span class="muted small">(optional)</span><input name="min" type="number" min="0" step="1" value="${i.min_quantity ?? ''}" placeholder="e.g. 2"></label>
      </div>
      <datalist id="inv-units"><option>pcs</option><option>pairs</option><option>sets</option><option>bottles</option><option>packs</option><option>rolls</option><option>kg</option><option>litres</option></datalist>
      <span class="lbl">Condition</span>${condButtons(i.condition)}
      <div class="grid2">
        <label>Place in the gym<input name="loc" maxlength="60" value="${esc(i.location || '')}" placeholder="e.g. Upstairs, cardio corner"></label>
        <label>Brand / model<input name="brand" maxlength="60" value="${esc(i.brand || '')}"></label>
      </div>
      ${boss ? `<div class="grid2"><label>Price paid (Rs)<input name="cost" type="number" min="0" step="1" value="${i.cost ?? ''}"></label><label>Bought on<input name="bought" type="date" value="${i.bought_on || ''}"></label></div>` : ''}
      <label>Notes<input name="notes" maxlength="200" value="${esc(i.notes || '')}" placeholder="e.g. Service every 6 months, warranty till 2027"></label>
      <label>Photo <span class="muted small">(optional)</span><input name="photo" type="file" accept="image/*"></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="inv-save">${edit ? 'Save changes' : 'Add item'}</button></div>
    </form>` });
  const f = body.querySelector('#inv-form');
  f.cat.addEventListener('change', () => { if (f.cat.value === 'consumable' && f.unit.value === 'pcs') f.unit.value = 'bottles'; });
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (!f.name.value.trim()) return toast('Write the item’s name', 'bad');
    await busy($('inv-save'), 'Saving…', async () => {
      let photo = null; if (f.photo.files[0]) { photo = await uploadPhoto(f.photo.files[0], 'inventory'); if (!photo) return; }
      const row = { name: f.name.value.trim(), category: f.cat.value, section: f.sec.value || null, unit: f.unit.value.trim() || 'pcs',
        min_quantity: f.min.value === '' ? null : Number(f.min.value), location: f.loc.value.trim() || null, brand: f.brand.value.trim() || null, notes: f.notes.value.trim() || null,
        ...(photo ? { photo_path: photo } : {}), ...(boss ? { cost: f.cost.value === '' ? null : Number(f.cost.value), bought_on: f.bought.value || null } : {}) };
      const cond = body.querySelector('[name=cond]:checked').value, qty = Math.max(0, Number(f.qty.value || 0));
      if (edit) {
        const { error } = await sb.from('inventory_items').update(row).eq('id', i.id);
        if (error) return toast(errText(error), 'bad');
        if (cond !== i.condition || qty !== Number(i.quantity)) await invSave(i, { condition: cond, quantity: qty }, 'Edited', true);
        Object.assign(i, row);
      } else {
        const { data, error } = await sb.from('inventory_items').insert({ ...row, condition: cond, quantity: qty, created_by: ME.user.id, last_checked_at: new Date().toISOString(), last_checked_by: ME.user.id }).select().single();
        if (error) return toast(/relation|does not exist|schema cache/i.test(error.message) ? 'Run 017_inventory.sql in Supabase first.' : errText(error), 'bad');
        INV.items.push(data);
      }
      closeModal(); toast(edit ? 'Saved' : 'Item added', 'good'); drawInventory(); invBadge();
    });
  });
}

// Tick what the gym has from a list of usual items, with how many
function invStarter() {
  const have = new Set(INV.items.map(i => i.name.toLowerCase()));
  const body = openModal({ title: 'Add common gym items', wide: true, body: `
    <form id="st-form" class="form" novalidate>
      <p class="muted" style="margin-top:0">Tick what you have and set how many. You can change names, condition and details later.</p>
      ${Object.entries(INV_STARTER).map(([cat, names]) => `
        <h3 class="sub-h">${INV_CATS[cat]}</h3>
        <div class="starter-grid">${names.map(n => `<label class="starter ${have.has(n.toLowerCase()) ? 'have' : ''}">
          <input type="checkbox" data-cat="${cat}" value="${esc(n)}" ${have.has(n.toLowerCase()) ? 'disabled' : ''}><span>${esc(n)}</span>
          <input type="number" min="1" value="1" aria-label="How many ${esc(n)}" class="starter-n"></label>`).join('')}</div>`).join('')}
      <div class="btn-row end sticky-foot"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="st-save">Add ticked items</button></div>
    </form>` });
  body.querySelector('#st-form').addEventListener('submit', async e => {
    e.preventDefault();
    const rows = [...body.querySelectorAll('input[type=checkbox]:checked')].map(c => {
      const cat = c.dataset.cat, n = Number(c.closest('label').querySelector('.starter-n').value || 1);
      return { name: c.value, category: cat, quantity: n, unit: cat === 'consumable' ? (/bottle|spray|sanitiser|wash/i.test(c.value) ? 'bottles' : /roll/i.test(c.value) ? 'rolls' : 'pcs') : cat === 'free_weights' && /set/i.test(c.value) ? 'sets' : 'pcs',
        min_quantity: cat === 'consumable' && n >= 3 ? Math.round(n / 3) : null, condition: 'good', created_by: ME.user.id, last_checked_at: new Date().toISOString(), last_checked_by: ME.user.id };
    });
    if (!rows.length) return toast('Tick at least one item', 'bad');
    await busy($('st-save'), 'Adding…', async () => {
      const { data, error } = await sb.from('inventory_items').insert(rows).select();
      if (error) return toast(/relation|does not exist|schema cache/i.test(error.message) ? 'Run 017_inventory.sql in Supabase first.' : errText(error), 'bad');
      INV.items.push(...(data || [])); closeModal(); toast(`${rows.length} item${rows.length === 1 ? '' : 's'} added`, 'good'); route(true);
    });
  });
}

// Red count on the menu: broken + low + to buy
async function invBadge() {
  const a = document.querySelector('.nav-item[data-view="inventory"]'); if (!a) return;
  let items = INV.items;
  if (!items.length && currentView !== 'inventory') {
    const { data, error } = await sb.from('inventory_items').select('condition, quantity, min_quantity, needs_purchase');
    if (error) return; items = data;
  }
  const n = items.filter(i => i.condition !== 'retired' && (invBroken(i) || invLow(i) || i.needs_purchase)).length;
  a.querySelector('.nav-badge')?.remove();
  if (n) a.insertAdjacentHTML('beforeend', `<span class="nav-badge" title="Items needing attention">${n}</span>`);
}

// For the dashboard's "Needs attention"
async function inventoryAttention() {
  const { data, error } = await sb.from('inventory_items').select('name, condition, quantity, min_quantity, needs_purchase');
  if (error || !data) return [];
  const live = data.filter(i => i.condition !== 'retired'), out = [];
  const broken = live.filter(invBroken), low = live.filter(invLow), buy = live.filter(i => i.needs_purchase);
  const names = l => l.slice(0, 2).map(i => i.name).join(', ') + (l.length > 2 ? ` +${l.length - 2}` : '');
  if (broken.length) out.push([`${broken.length === 1 ? '1 item needs repair or is out of order' : `${broken.length} items need repair or are out of order`}: ${names(broken)}`, '#inventory', "INV.filter='broken'"]);
  if (low.length) out.push([`${low.length === 1 ? '1 consumable is' : `${low.length} consumables are`} running low: ${names(low)}`, '#inventory', "INV.filter='low'"]);
  if (buy.length) out.push([`${buy.length} thing${buy.length === 1 ? '' : 's'} to buy: ${names(buy)}`, '#inventory', "INV.filter='buy'"]);
  return out;
}
