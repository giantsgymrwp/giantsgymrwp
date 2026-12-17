// Giants Plus: paid extras in the member app (exercise videos, workout plan, clinic consultation).
// Free for everyone to start (marketing); later sold at reception per month. Needs 048_member_plus.sql.
const PLUS_BENEFITS = [
  ['videos', 'Exercise videos', 'The Training tab’s exercise videos (English & اردو)'],
  ['workout', 'Workout plan in the app', 'Their workout plan from the trainer (members on personal training always keep theirs)'],
  ['consult', 'Clinic consultation', 'Ask the clinic for nutrition and training advice from the app'],
];
const PLUS_MONTHS = [1, 3, 6, 12];
const plusName = g => (g?.plus?.name || 'Giants Plus');

// ---------- Settings > Giants Plus ----------
async function drawPlusPanel(box) {
  const { data: g, error } = await sb.from('gyms').select('plus').eq('id', ME.gym.id).single();
  if (error || !g || !('plus' in g)) { box.innerHTML = `<div class="panel"><h2>Giants Plus</h2><p class="hint">Run <b>048_member_plus.sql</b> in Supabase to set up Giants Plus.</p></div>`; return; }
  const c = g.plus || {};
  const { count: paidN } = await sb.from('member_plus').select('id', { count: 'exact', head: true }).gte('end_date', todayISO()).then(r => r, () => ({}));
  box.innerHTML = `<form class="panel plus-set" id="plus-form" novalidate>
    <h2>${esc(plusName(g))} <span class="muted small">extras in the member app</span></h2>
    <p class="muted small">One package members can pay for monthly. Choose what's in it, set the price, and keep it free while you're launching.</p>
    <label class="switch plus-free"><input type="checkbox" name="free" ${c.free !== false ? 'checked' : ''}><span class="track"></span>
      <span><strong>Free for everyone</strong> <span class="pill pill-green">launch offer</span><br>
      <span class="muted small">Every member with the app gets the extras below for free. Turn this off to start charging.</span></span></label>
    <label class="plus-until">Free offer ends on <span class="muted small">(optional; after this date it's paid automatically)</span>
      <input type="date" name="free_until" value="${esc(c.free_until || '')}" min="${todayISO()}"></label>
    <h3 class="sub-h">What's in the package</h3>
    <div class="plus-benefits">${PLUS_BENEFITS.map(([k, l, d]) => `<label class="check plus-b"><input type="checkbox" name="b_${k}" ${c[k] !== false ? 'checked' : ''}>
      <span><b>${l}</b><br><span class="muted small">${d}</span></span></label>`).join('')}</div>
    <p class="muted small">Anything you untick stays free for everyone.</p>
    <div class="grid2">
      <label>Package name<input name="name" maxlength="40" value="${esc(c.name || 'Giants Plus')}"></label>
      <label>Price per month (Rs)<input name="price" type="number" inputmode="numeric" min="0" step="50" value="${Number(c.price || 0) || ''}" placeholder="e.g. 1000"></label>
    </div>
    <p class="muted small plus-prices"></p>
    ${paidN ? `<p class="small">${paidN} member${paidN === 1 ? ' has' : 's have'} a paid ${esc(plusName(g))} running.</p>` : ''}
    <div class="btn-row end"><button class="btn btn-primary" id="plus-save">Save</button></div>
  </form>`;
  const f = box.querySelector('#plus-form');
  const prices = () => {
    const p = Number(f.price.value || 0);
    f.querySelector('.plus-prices').textContent = p ? `Members pay ${PLUS_MONTHS.map(m => `${m} month${m === 1 ? '' : 's'} Rs ${(p * m).toLocaleString('en-PK')}`).join(' · ')} (reception can change the amount, e.g. for a discount).` : 'Set a price for when the free offer ends.';
    f.querySelector('.plus-until').hidden = !f.free.checked;
  };
  f.price.addEventListener('input', prices); f.free.addEventListener('change', prices); prices();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const v = { name: f.name.value.trim(), free: f.free.checked, free_until: f.free.checked ? (f.free_until.value || null) : null, price: Number(f.price.value || 0) };
    PLUS_BENEFITS.forEach(([k]) => { v[k] = f['b_' + k].checked; });
    await busy($('plus-save'), 'Saving…', async () => {
      const { error: e2 } = await sb.rpc('plus_settings', { p: v });
      if (e2) return toast(errText(e2), 'bad');
      toast(v.free ? `${v.name || 'Giants Plus'} is free for everyone${v.free_until ? ' until ' + fmtDay(v.free_until) : ''}` : `${v.name || 'Giants Plus'} is now a paid extra`, 'good');
      drawPlusPanel(box);
    });
  });
}

// ---------- Member card: status + sell ----------
async function memberPlusBlock(mem, body) {
  if (!mem.active || ME.role === 'trainer') return;
  const { data: s, error } = await sb.rpc('plus_state', { p_member: mem.id });
  if (error || !s || !body.isConnected) return;
  const any = s.videos || s.workout || s.consult;
  if (!any) return;
  const box = document.createElement('div');
  box.className = 'mapp-box plus-mem';
  const state = s.paid_until ? `<span class="bio-ok">Paid until ${fmtDay(s.paid_until)}</span>`
    : s.free ? `<span class="bio-ok">Free for now</span> <span class="muted small">(launch offer${s.free_until ? ' until ' + fmtDay(s.free_until) : ''})</span>`
    : s.last_until && s.last_until > todayISO() ? `<span class="muted small">Starts later, runs until ${fmtDay(s.last_until)}</span>`
    : `<span class="bio-need">Not active</span>${s.last_until ? ` <span class="muted small">(ended ${fmtDay(s.last_until)})</span>` : ''}`;
  box.innerHTML = `<span><strong>${esc(s.name)}</strong> <span class="muted small">${PLUS_BENEFITS.filter(([k]) => s[k]).map(([, l]) => l.toLowerCase()).join(', ')}</span><br>${state}</span>
    <span class="btn-row"><button class="btn btn-ghost sm" id="plus-sell">${s.paid_until ? 'Add months' : 'Add ' + esc(s.name)}</button></span>`;
  const anchor = body.querySelector('.bio-mem') || body.querySelector('dl.facts');
  anchor ? anchor.before(box) : body.append(box);
  box.querySelector('#plus-sell').addEventListener('click', () => plusSellForm(mem, s));
}

function plusSellForm(mem, s, opts = {}) {
  const price = Number(s.price || 0), m0 = opts.months || 1;
  const body = openModal({ title: `${esc(s.name)} · ${esc(mem.full_name)}`, body: `
    <form id="plus-sell-form" class="form" novalidate>
      ${s.free ? `<p class="hint small">${esc(s.name)} is free for everyone right now${s.free_until ? ' until ' + fmtDay(s.free_until) : ''}. A paid period you add now starts today and carries on after the free offer ends.</p>` : ''}
      <div><span class="lbl">How long</span><div class="seg">${PLUS_MONTHS.map(m => `<label><input type="radio" name="months" value="${m}" ${m === m0 ? 'checked' : ''}><span>${m} month${m === 1 ? '' : 's'}</span></label>`).join('')}</div></div>
      <div class="grid2">
        <label>Amount (Rs)<input name="amount" type="number" inputmode="numeric" min="0" step="50" value="${opts.amount ?? price * m0}"></label>
        <label>Paid by<select name="method">${Object.entries(METHOD_LABEL).map(([k, l]) => `<option value="${k}" ${k === (opts.method || 'cash') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <label>Transaction ID <span class="muted small">(JazzCash / Easypaisa / bank)</span><input name="txn" maxlength="60" value="${esc(opts.txn || '')}"></label>
      <p class="muted small" id="plus-when"></p>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="plus-go">Add ${esc(s.name)}</button></div>
    </form>` });
  const f = body.querySelector('#plus-sell-form');
  const when = () => {
    const m = Number(f.months.value), st = s.last_until && s.last_until >= todayISO() ? addDaysISO(s.last_until, 1) : todayISO();
    const d = new Date(st + 'T00:00:00'); d.setMonth(d.getMonth() + m); d.setDate(d.getDate() - 1);
    body.querySelector('#plus-when').textContent = `Runs ${fmtDay(st)} – ${fmtDay(d.toLocaleDateString('en-CA'))}. Shows in Other income as ${s.name}.`;
  };
  f.querySelectorAll('[name=months]').forEach(r => r.addEventListener('change', () => { f.amount.value = price * Number(f.months.value); when(); }));
  when();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const amount = Number(f.amount.value);
    if (!(amount >= 0)) return toast('Enter the amount', 'bad');
    await busy(body.querySelector('#plus-go'), 'Saving…', async () => {
      const { data, error } = await sb.rpc('plus_sell', { p_member: mem.id, p_months: Number(f.months.value), p_amount: amount, p_method: f.method.value, p_txn: f.txn.value.trim() || null });
      if (error) return toast(/plus_sell|schema cache/i.test(error.message) ? 'Run 048_member_plus.sql in Supabase first.' : errText(error), 'bad');
      if (opts.requestId) await sb.rpc('member_request_handle', { p_id: opts.requestId, p_status: 'done', p_reply: `${data.name} added until ${fmtDay(data.end)}` });
      toast(`${data.name} added until ${fmtDay(data.end)}${data.receipt_no ? ` · receipt ${data.receipt_no}` : ''}`, 'good');
      closeModal(); opts.done ? opts.done() : (typeof openMember === 'function' && openMember(mem.id));
    });
  });
}
