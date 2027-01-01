// Giants Plus: paid extras in the member app (exercise videos, workout plan, clinic consultation).
// Free for everyone to start (marketing); later sold at reception per month. Needs 048_member_plus.sql.
const PLUS_BENEFITS = [
  ['videos', 'Exercise videos', 'The Training tab’s exercise videos (English & اردو)'],
  ['workout', 'Workout plan in the app', 'Their workout plan from the trainer (members on personal training always keep theirs)'],
  ['consult', 'Clinic consultation', 'Ask the clinic for nutrition and training advice from the app'],
  ['nutrition', 'Food diary & nutrition', 'Log meals from the Pakistani food list, calories, protein and water against daily goals'],
  ['diet', 'Diet plan', 'Their diet plan in the Food tab, with “I ate this” for each meal (members on personal training can always read theirs)'],
  ['coach', 'Messages with the trainer', 'Members ask their trainer about their workout or diet plan, and get the answer in the app'],
  ['desk', 'Messages with reception', 'Members write to Gym Reception (gents to the gents’ desk, ladies to the ladies’) and get the answer in the app'],
  ['lifts', 'Workout log & best lifts', 'Members log their sets (kilos, or the plate number on machines) and see their best lifts grow'],
];
// the launch offer, section by section (095); older settings count for both
const PLUS_SECS = [['gents', 'Gents'], ['ladies', 'Ladies']];
const plusFree = (c, k) => (c['free_' + k] ?? c.free) !== false, plusUntil = (c, k) => ('free_until_' + k in c ? c['free_until_' + k] : c.free_until) || '';
const PLUS_MONTHS = [1, 3, 6, 12];
// what a number of months costs (109): a lower price for 3 months, and 6 and 12 months count as 2 and 4 of those
const plusCost = (p, p3, m) => p3 > 0 && m >= 3 ? Math.floor(m / 3) * p3 + (m % 3) * p : p * m;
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
    <h3 class="sub-h">Launch offer</h3>
    <p class="muted small">Members with the app get the extras below for free. Turn it on or off for each section.</p>
    <div class="plus-launch">${PLUS_SECS.map(([k, l]) => `<div class="plus-sec"><label class="switch plus-free"><input type="checkbox" name="free_${k}" ${plusFree(c, k) ? 'checked' : ''}><span class="track"></span>
      <span><strong>Free for ${l}</strong><br><span class="muted small" data-pl="${k}"></span></span></label>
      <label class="plus-until">Ends on <span class="muted small">(optional; paid after this date)</span><input type="date" name="until_${k}" value="${esc(plusUntil(c, k))}" min="${todayISO()}"></label></div>`).join('')}</div>
    <h3 class="sub-h">What's in the package</h3>
    <div class="plus-benefits">${PLUS_BENEFITS.map(([k, l, d]) => `<label class="check plus-b"><input type="checkbox" name="b_${k}" ${c[k] !== false ? 'checked' : ''}>
      <span><b>${l}</b><br><span class="muted small">${d}</span></span></label>`).join('')}</div>
    <p class="muted small">Anything you untick stays free for everyone. <b>Home workouts</b> are always part of the package; the two 15-minute programs are free to try.</p>
    <div class="grid2">
      <label>Package name<input name="name" maxlength="40" value="${esc(c.name || 'Giants Plus')}"></label>
      <label>Price per month (Rs)<input name="price" type="number" inputmode="numeric" min="0" step="50" value="${Number(c.price || 0) || ''}" placeholder="e.g. 1000"></label>
      <label>Price for 3 months (Rs) <span class="muted small">(optional)</span><input name="price3" type="number" inputmode="numeric" min="0" step="1" value="${Number(c.price_3 || 0) || ''}" placeholder="Lower than 3 single months"></label>
    </div>
    <p class="muted small plus-prices"></p>
    ${paidN ? `<p class="small">${paidN} member${paidN === 1 ? ' has' : 's have'} a paid ${esc(plusName(g))} running.</p>` : ''}
    <div class="btn-row end"><button class="btn btn-primary" id="plus-save">Save</button></div>
  </form>
  ${ME.role === 'owner' ? '<div class="panel" id="plus-pay"></div><div class="panel" id="plus-trial"></div><div class="panel" id="plus-block"></div>' : ''}
  <div class="panel" id="clinic-link"></div>`;
  if (ME.role === 'owner') drawPlusPay(box.querySelector('#plus-pay'));
  if (ME.role === 'owner') drawPlusTrial(box.querySelector('#plus-trial'));
  if (ME.role === 'owner') drawPlusBlock(box.querySelector('#plus-block'), plusName(g));
  drawClinicLink(box.querySelector('#clinic-link'));
  const f = box.querySelector('#plus-form');
  const prices = () => {
    const p = Number(f.price.value || 0), p3 = Number(f.price3.value || 0);
    f.querySelector('.plus-prices').textContent = p ? `Members pay ${PLUS_MONTHS.map(m => `${m} month${m === 1 ? '' : 's'} Rs ${plusCost(p, p3, m).toLocaleString('en-PK')}`).join(' · ')} (reception can change the amount, e.g. for a discount).` : 'Set a price for when the free offer ends.';
    PLUS_SECS.forEach(([k]) => { const on = f['free_' + k].checked, d = f['until_' + k].value; f['until_' + k].closest('label').hidden = !on; f.querySelector(`[data-pl="${k}"]`).textContent = !on ? 'Off: they pay for it' : d && d < todayISO() ? `Ended ${fmtDay(d)}: they pay for it` : d ? `On until ${fmtDay(d)}` : 'On'; });
  };
  f.price.addEventListener('input', prices); f.price3.addEventListener('input', prices); PLUS_SECS.forEach(([k]) => { f['free_' + k].addEventListener('change', prices); f['until_' + k].addEventListener('change', prices); }); prices();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const v = { name: f.name.value.trim(), price: Number(f.price.value || 0), price_3: Number(f.price3.value || 0) || null };
    if (v.price_3 > v.price * 3) return toast('The 3-month price is more than 3 single months', 'bad');
    PLUS_SECS.forEach(([k]) => { v['free_' + k] = f['free_' + k].checked; v['free_until_' + k] = v['free_' + k] ? f['until_' + k].value || null : null; });
    const same = v.free_gents === v.free_ladies && v.free_until_gents === v.free_until_ladies;
    Object.assign(v, { free: v.free_gents && v.free_ladies, free_until: same ? v.free_until_gents : null });
    PLUS_BENEFITS.forEach(([k]) => { v[k] = f['b_' + k].checked; });
    await busy($('plus-save'), 'Saving…', async () => {
      if (!same && (await sb.rpc('plus_by_section').then(x => x.error, x => x))) return toast('Run 095_launch_and_app_usage.sql in Supabase first, to set Gents and Ladies separately.', 'bad');
      const { data: saved, error: e2 } = await sb.rpc('plus_settings', { p: v });
      if (e2) return toast(errText(e2), 'bad');
      if (v.price_3 && !saved?.price_3) return toast('Saved, but not the 3-month price. Run 109_plus_three_months.sql in Supabase first.', 'bad');
      const on = PLUS_SECS.filter(([k]) => v['free_' + k]).map(x => x[1]); toast(on.length ? `Launch offer on for ${on.join(' and ')}` : 'Launch offer off. It’s now a paid extra', 'good');
      drawPlusPanel(box);
    });
  });
}

// ---------- where Giants Plus payments go (110): only the administrator can change it ----------
const PLUS_PAY = [['jazzcash', 'JazzCash', '03001234567'], ['easypaisa', 'Easypaisa', '03001234567'], ['bank_transfer', 'Bank', 'Account number or IBAN']];
const payNumber = n => /^03\d{9}$/.test(n) ? `${n.slice(0, 4)} ${n.slice(4)}` : String(n).replace(/(.{4})(?=.)/g, '$1 ');
async function drawPlusPay(box) {
  const name = plusName(ME.gym), { data, error } = await sb.rpc('plus_pay_info');
  if (error) { box.innerHTML = `<h2>${esc(name)} accounts</h2><p class="hint">Run <b>110_plus_trial_and_accounts.sql</b> in Supabase to use this.</p>`; return; }
  const c = data || {};
  box.innerHTML = `<form id="plus-pay-form" class="form" novalidate><h2>${esc(name)} accounts</h2>
    <p class="muted small">Members send ${esc(name)} payments here, not to the membership fee account. They see it when they pay, and reception sees it too. Only you, the administrator, can change it. Leave a part empty to hide it.</p>
    ${PLUS_PAY.map(([k, l, ph]) => `<h3 class="sub-h">${l}</h3><div class="grid2">${k === 'bank_transfer' ? `<label>Bank name<input name="${k}_bank" maxlength="60" value="${esc(c[k]?.bank || '')}" placeholder="e.g. Meezan Bank"></label>` : ''}
      <label>Account name<input name="${k}_title" maxlength="60" value="${esc(c[k]?.title || '')}" autocomplete="off"></label>
      <label>Number<input name="${k}_number" maxlength="40" ${k === 'bank_transfer' ? '' : 'inputmode="numeric"'} value="${esc(c[k]?.number || '')}" placeholder="${ph}" autocomplete="off"></label></div>`).join('')}
    <div class="btn-row end"><button class="btn btn-primary" id="plus-pay-save">Save accounts</button></div></form>`;
  const f = box.querySelector('#plus-pay-form');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const v = {}; PLUS_PAY.forEach(([k]) => { v[k] = { title: f[k + '_title'].value.trim(), number: f[k + '_number'].value.trim(), ...(k === 'bank_transfer' && { bank: f[k + '_bank'].value.trim() }) }; });
    await busy($('plus-pay-save'), 'Saving…', async () => {
      const { data: s, error: e2 } = await sb.rpc('plus_pay_set', { p: v });
      if (e2) return toast(errText(e2), 'bad');
      const on = PLUS_PAY.filter(([k]) => s[k]).map(x => x[1]);
      toast(on.length ? `Saved: ${on.join(', ')}. Check the numbers once more.` : 'No accounts shown. Members will be told to ask reception.', 'good'); drawPlusPay(box);
    });
  });
}

// ---------- 7-day free trial of the workout log (110): only the administrator sees this ----------
async function drawPlusTrial(box) {
  const { data: d, error } = await sb.rpc('plus_trial_stats');
  if (error) { box.innerHTML = '<h2>7-day free trial</h2><p class="hint">Run <b>110_plus_trial_and_accounts.sql</b> in Supabase to use this.</p>'; return; }
  const row = ([k, l]) => { const r = d.rows?.[k] || {}; return `<tr><th scope="row">${l}</th><td>${r.started || 0}</td><td>${r.running || 0}</td><td>${r.logged || 0}</td><td><b>${r.paid || 0}</b></td></tr>`; };
  box.innerHTML = `<h2>7-day free trial</h2>
    <p class="muted small">Members without ${esc(plusName(ME.gym))} can use the workout log free for 7 days, once. The rest stays paid. Only you, the administrator, can see and change this.</p>
    <div class="plus-launch">${PLUS_SECS.map(([k, l]) => `<div class="plus-sec"><label class="switch plus-free"><input type="checkbox" data-trial="${k}" ${d.set?.[k] ? 'checked' : ''}><span class="track"></span><span><strong>Free trial for ${l}</strong></span></label></div>`).join('')}</div>
    <div class="table-wrap"><table class="trial-tab"><thead><tr><th></th><th>Started</th><th>Running</th><th>Logged a lift</th><th>Paid after</th></tr></thead><tbody>${PLUS_SECS.map(row).join('')}</tbody></table></div>
    <p class="muted small">While the launch offer is free for a section, its members don’t see the trial. Turning it off here doesn’t stop trials that have started.</p>`;
  box.querySelectorAll('[data-trial]').forEach(i => i.addEventListener('change', async () => {
    const v = k => box.querySelector(`[data-trial="${k}"]`).checked;
    const { error: e } = await sb.rpc('plus_trial_set', { p_gents: v('gents'), p_ladies: v('ladies') });
    if (e) { i.checked = !i.checked; return toast(errText(e), 'bad'); }
    toast(`Free trial ${i.checked ? 'on' : 'off'} for ${i.dataset.trial === 'gents' ? 'Gents' : 'Ladies'}`, 'good');
  }));
}

// ---------- Block Giants Plus (084): only the administrator sees this ----------
const PLUS_BLOCK_WHO = [['', 'Nobody'], ['all', 'Everyone'], ['gents', 'Gents'], ['ladies', 'Ladies']];
async function drawPlusBlock(box, name) {
  const [{ data: g, error }, { data: mem, error: e85 }] = await Promise.all([
    sb.from('gyms').select('plus_block').eq('id', ME.gym.id).single(),
    sb.from('members').select('id, full_name, member_code, plus_blocked, plus_off_at').or('plus_blocked.eq.true,plus_off_at.not.is.null').order('full_name'),
  ]);
  if (error) { box.innerHTML = `<h2>Block ${esc(name)}</h2><p class="hint">Run <b>084_plus_block.sql</b> and <b>085_plus_off.sql</b> in Supabase to use this.</p>`; return; }
  const cur = g.plus_block || '', list = mem || [];
  box.innerHTML = `<h2>Turn off or hide ${esc(name)}</h2>
    <p class="muted small">Only you, the administrator, can see and use this.</p>
    <span class="lbl">Hide it completely from</span>
    <div class="seg plus-block-seg" role="radiogroup" aria-label="Hide ${esc(name)} from">${PLUS_BLOCK_WHO.map(([k, l]) => `<label><input type="radio" name="plus-block" value="${k}" ${k === cur ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <button type="button" class="btn btn-ghost" id="plus-block-save" hidden></button>
    ${cur ? `<p class="small plus-block-on"><b>${esc(name)} is hidden from ${cur === 'all' ? 'everyone' : 'all ' + cur}.</b> They can’t see it, use it or buy it.</p>` : ''}
    <h3 class="sub-h">One member at a time</h3>
    <p class="muted small">Open their card in Members and tap <b>On / Off</b> next to ${esc(name)}.</p>
    ${e85 ? '<p class="hint small">Run <b>085_plus_off.sql</b> in Supabase to turn it off for one member.</p>' : ''}
    ${list.length ? `<ul class="plus-block-list">${list.map(m => `<li><span><b>${esc(m.full_name)}</b> <span class="muted small">${esc(m.member_code || '')} · ${m.plus_blocked ? 'hidden' : `turned off ${fmtDay(String(m.plus_off_at).slice(0, 10))}`}</span></span><button type="button" class="btn btn-ghost sm" data-plus-allow="${m.id}">Turn on</button></li>`).join('')}</ul>` : ''}`;
  const save = box.querySelector('#plus-block-save'), pick = () => box.querySelector('[name=plus-block]:checked').value;
  box.querySelectorAll('[name=plus-block]').forEach(r => r.addEventListener('change', () => {
    const v = pick(); save.hidden = v === cur; save.classList.toggle('danger', !!v);
    save.textContent = v ? `Hide from ${v === 'all' ? 'everyone' : 'all ' + v}` : 'Show it again';
  }));
  save.addEventListener('click', () => busy(save, 'Saving…', async () => {
    const v = pick(), { error: e } = await sb.rpc('plus_block_group', { p_who: v || null });
    if (e) return toast(errText(e), 'bad');
    toast(v ? `${name} hidden from ${v === 'all' ? 'everyone' : 'all ' + v}` : `${name} is showing again`, 'good');
    drawPlusBlock(box, name);
  }));
  box.querySelectorAll('[data-plus-allow]').forEach(b => b.addEventListener('click', () => busy(b, 'Saving…', async () => {
    const { error: e } = await sb.rpc('plus_set_member', { p_member: b.dataset.plusAllow, p_mode: 'on' });
    if (e) return toast(errText(e), 'bad');
    toast(`${name} is on again`, 'good'); drawPlusBlock(box, name);
  })));
}

// ---------- Member card: status + sell ----------
async function memberPlusBlock(mem, body) {
  if (!mem.active || ME.role === 'trainer') return;
  const { data: s, error } = await sb.rpc('plus_state', { p_member: mem.id });
  if (error || !s || !body.isConnected) return;
  const any = s.videos || s.workout || s.consult || s.nutrition;
  if (!any) return;
  const box = document.createElement('div');
  box.className = 'mapp-box plus-mem';
  const owner = ME.role === 'owner';
  const state = s.blocked ? `<span class="bio-need">Hidden</span> <span class="muted small">${s.blocked === 'group' ? (owner ? 'from a whole group: change it in Settings → ' + esc(s.name) : 'by the administrator') : `${owner ? 'by you' : 'by the administrator'}: they can’t see it or buy it`}</span>`
    : s.paid_until ? `<span class="bio-ok">Paid until ${fmtDay(s.paid_until)}</span>`
    : s.off ? `<span class="bio-need">Off</span> <span class="muted small">${owner ? '' : 'by the administrator. '}They can still ask for it or buy it</span>`
    : s.free ? `<span class="bio-ok">Free for now</span> <span class="muted small">(launch offer${s.free_until ? ' until ' + fmtDay(s.free_until) : ''})</span>`
    : s.last_until && s.last_until > todayISO() ? `<span class="muted small">Starts later, runs until ${fmtDay(s.last_until)}</span>`
    : s.trial?.on ? `<span class="bio-ok">Free trial</span> <span class="muted small">(workout log only, until ${fmtDay(s.trial.ends)})</span>`
    : `<span class="bio-need">Not active</span>${s.last_until ? ` <span class="muted small">(ended ${fmtDay(s.last_until)})</span>` : ''}`;
  box.innerHTML = `<span><strong>${esc(s.name)}</strong> <span class="muted small">${PLUS_BENEFITS.filter(([k]) => s[k]).map(([, l]) => l.toLowerCase()).join(', ')}</span><br>${state}</span>
    <span class="btn-row">${s.blocked ? '' : `<button class="btn btn-ghost sm" id="plus-sell">${s.paid_until ? 'Add months' : 'Add ' + esc(s.name)}</button>`}${owner && 'off' in s && s.blocked !== 'group' ? '<button class="btn btn-ghost sm" id="plus-blk">On / Off</button>' : ''}</span>`;
  const anchor = body.querySelector('.bio-mem') || body.querySelector('dl.facts');
  anchor ? anchor.before(box) : body.append(box);
  box.querySelector('#plus-sell')?.addEventListener('click', () => plusSellForm(mem, s));
  box.querySelector('#plus-blk')?.addEventListener('click', () => plusModeForm(mem, s));
}

// On / Off / Hidden for one member (085), administrator only
function plusModeForm(mem, s) {
  const cur = s.blocked === 'member' ? 'hidden' : s.off && !s.paid_until ? 'off' : 'on', n = esc(s.name);
  const opts = [
    ['on', 'On', s.off || s.blocked ? 'Back to normal: the free offer if it’s running, and any paid days still left.' : 'Normal: the free offer if it’s running, or the days they paid for.'],
    ['off', 'Off', `Locked, but they still see ${n} and can ask for it or buy it. Buying it turns it on.`],
    ['hidden', 'Hidden', `They don’t see ${n} at all, and reception can’t sell it to them.`],
  ];
  const body = openModal({ title: `${n} · ${esc(mem.full_name)}`, body: `
    <form id="plus-mode" class="form" novalidate>
      <div class="plus-modes" role="radiogroup" aria-label="${n}">${opts.map(([k, l, d]) => `<label class="check plus-b"><input type="radio" name="mode" value="${k}" ${k === cur ? 'checked' : ''}><span><b>${l}</b><br><span class="muted small">${d}</span></span></label>`).join('')}</div>
      ${s.paid_until ? `<p class="hint small" id="plus-mode-paid" hidden>They have paid until ${fmtDay(s.paid_until)}. This stops it now. The receipt stays, so give any refund yourself.</p>` : ''}
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="plus-mode-go" disabled>Save</button></div>
    </form>` });
  const f = body.querySelector('#plus-mode'), go = body.querySelector('#plus-mode-go');
  f.addEventListener('change', () => { go.disabled = f.mode.value === cur; const w = body.querySelector('#plus-mode-paid'); if (w) w.hidden = f.mode.value === 'on'; });
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const m = f.mode.value;
    await busy(go, 'Saving…', async () => {
      const { error } = await sb.rpc('plus_set_member', { p_member: mem.id, p_mode: m });
      if (error) return toast(errText(error), 'bad');
      toast(`${s.name} is ${m === 'hidden' ? 'hidden from' : m + ' for'} ${mem.full_name}`, 'good');
      closeModal(); if (typeof openMember === 'function') openMember(mem.id);
    });
  });
}

function plusSellForm(mem, s, opts = {}) {
  const price = m => plusCost(Number(s.price || 0), Number(s.price_3 || 0), m), m0 = opts.months || 1;
  const body = openModal({ title: `${esc(s.name)} · ${esc(mem.full_name)}`, body: `
    <form id="plus-sell-form" class="form" novalidate>
      ${s.free ? `<p class="hint small">${esc(s.name)} is free for ${mem.section ? SECTION_LABEL[mem.section] : 'everyone'} right now${s.free_until ? ' until ' + fmtDay(s.free_until) : ''}. A paid period you add now starts today and carries on after the free offer ends.</p>` : ''}
      <div><span class="lbl">How long</span><div class="seg">${PLUS_MONTHS.map(m => `<label><input type="radio" name="months" value="${m}" ${m === m0 ? 'checked' : ''}><span>${m} month${m === 1 ? '' : 's'}</span></label>`).join('')}</div></div>
      <div class="grid2">
        <label>Amount (Rs)<input name="amount" type="number" inputmode="numeric" min="0" step="50" value="${opts.amount ?? price(m0)}"></label>
        <label>Paid by<select name="method">${Object.entries(METHOD_LABEL).map(([k, l]) => `<option value="${k}" ${k === (opts.method || 'cash') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <p class="hint small" id="plus-acc" hidden></p>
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
  f.querySelectorAll('[name=months]').forEach(r => r.addEventListener('change', () => { f.amount.value = price(Number(f.months.value)); when(); }));
  when();
  // Giants Plus has its own accounts: show reception where this payment should have arrived
  sb.rpc('plus_pay_info').then(({ data: acc }) => {
    const el = body.querySelector('#plus-acc'), show = () => { const a = acc?.[f.method.value]; el.hidden = !a?.number; if (a?.number) el.innerHTML = `${esc(s.name)} account: <b>${esc(a.bank || METHOD_LABEL[f.method.value])} ${esc(payNumber(a.number))}</b>, ${esc(a.title)}. Check the payment arrived there.`; };
    f.method.addEventListener('change', show); show();
  }, () => {});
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

// ---------- Clinic app link (049_clinic_link.sql): consultation requests go to Dr Rasheed Wellness Clinic's app ----------
async function drawClinicLink(box) {
  const { data: st, error } = await sb.rpc('clinic_link_status');
  const owner = ME.role === 'owner';
  if (error) { box.innerHTML = `<h2>Clinic app link</h2><p class="hint">Run <b>049_clinic_link.sql</b> in Supabase to send consultation requests to the clinic app.</p>`; return; }
  const seen = st?.last_seen ? new Date(st.last_seen).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : null;
  box.innerHTML = `<h2>Clinic app link</h2>
    <p class="muted small">Members' <b>Clinic consultation</b> requests also appear in the clinic app (Dr Rasheed Wellness Clinic → <b>Gym clients</b>), with their age, membership, latest weight and health notes. Replies from the clinic reach the member's app.</p>
    ${st?.linked ? `<p class="small"><span class="bio-ok">● Linked</span> · key ending <b>${esc(st.hint || '')}</b> · ${seen ? `clinic app last checked ${seen}` : '<span class="muted">the clinic app hasn\'t connected yet</span>'}</p>` : '<p class="small muted">Not linked yet.</p>'}
    ${owner ? `<div class="btn-row wrap"><button class="btn ${st?.linked ? 'btn-ghost' : 'btn-primary'}" id="cl-new">${st?.linked ? 'Make a new key' : 'Link the clinic app'}</button>${st?.linked ? '<button class="btn btn-ghost danger" id="cl-off">Unlink</button>' : ''}</div>` : '<p class="muted small">Only the administrator can link or unlink the clinic app.</p>'}`;
  box.querySelector('#cl-new')?.addEventListener('click', async e => {
    if (st?.linked && !confirmInline(e.currentTarget, 'The old key stops working. Continue?')) return;
    const { data: k, error: e2 } = await sb.rpc('clinic_link_new');
    if (e2) return toast(errText(e2), 'bad');
    const body = openModal({ title: 'Clinic app link key', body: `
      <p>Copy this key and paste it in the <b>clinic app → Settings → Giants Gym link</b>. It's shown only once.</p>
      <div class="key-box"><code id="cl-key">${esc(k)}</code></div>
      <div class="btn-row end"><button class="btn btn-ghost" id="cl-copy">Copy</button><button class="btn btn-primary" data-close>Done</button></div>` });
    body.querySelector('#cl-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(k); toast('Copied', 'good'); } catch (_) { toast('Select the key and copy it', 'bad'); } });
    drawClinicLink(box);
  });
  box.querySelector('#cl-off')?.addEventListener('click', async e => {
    if (!confirmInline(e.currentTarget, 'Unlink?')) return;
    const { error: e2 } = await sb.rpc('clinic_link_off');
    if (e2) return toast(errText(e2), 'bad');
    toast('Clinic app unlinked'); drawClinicLink(box);
  });
}
