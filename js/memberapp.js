// Member app — staff side (039_member_app.sql + gym-member-admin function).
//   • Member card → "Member app" block: switch a member's login on/off, set a new PIN, send it on WhatsApp.
//   • Member requests inbox: renewals with payment screenshots, personal-training requests.
const MAPP = { show: 'new' };
const MEMBER_APP_URL = () => new URL('member.html', location.href).href.split('#')[0];
const newPin = () => { let p; do { p = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000); } while (/^(\d)\1{5}$/.test(p) || p === '123456'); return p; };
const METHOD_TXT = { cash: 'Cash at desk', jazzcash: 'JazzCash', easypaisa: 'Easypaisa', bank_transfer: 'Bank transfer', card: 'Card', other: 'Other' };

async function memberAdmin(payload) {
  if (ME.practice) {   // training account: no real login is made
    const { error } = await sb.rpc('practice_login', { p_member: payload.member_id });
    if (error) throw new Error(errText(error));
    return {};
  }
  const { data: { session } } = await sb.auth.getSession();
  const { data, error } = await sb.functions.invoke('gym-member-admin', { body: payload, headers: { Authorization: `Bearer ${session?.access_token}` } });
  if (error) {
    let msg = error.message;
    try { const j = await error.context?.json?.(); if (j?.error) msg = j.error; } catch (_) {}
    if (/Failed to send|not found|404|FunctionsFetchError|FunctionsRelayError/i.test(msg)) msg = 'Deploy the gym-member-admin function in Supabase first (Edge Functions).';
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

// Called by openMember() for the administrator and managers
async function memberAppBlock(mem, body) {
  const desk = ME.role === 'front_desk' && (!ME.section || !mem.section || ME.section === mem.section);
  if ((!isBossRole(ME.role) && !desk) || !mem.active) return;
  const { data: st, error } = await sb.rpc('member_app_status', { p_member: mem.id });
  if (!body.isConnected) return;
  const box = document.createElement('div');
  box.className = 'mapp-box';
  if (error) {
    if (!/member_app_status|schema cache|function/i.test(error.message)) return;
    box.innerHTML = '<span><strong>Member app</strong><br><span class="muted small">Run 039_member_app.sql in Supabase to give members their own login.</span></span>';
  } else {
    const on = st?.on;
    box.innerHTML = `
      <span><strong>Member app</strong> ${on ? '<span class="pill pill-green">Login on</span>' : '<span class="pill">Off</span>'}<br>
        <span class="muted small">${on ? `Signs in with ${esc(mem.phone || 'their phone')} + PIN${st.last_seen ? ` · last opened ${new Date(st.last_seen).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : ' · not opened yet'}` : 'They can see days left, receipts, visits and approved plans, and send requests.'}</span></span>
      <span class="btn-row">${on ? `<button class="btn btn-ghost sm" id="mapp-pin">New PIN</button>${isBossRole(ME.role) ? '<button class="btn btn-ghost sm danger" id="mapp-off">Turn off</button>' : ''}` : '<button class="btn btn-primary sm" id="mapp-on">Give login</button>'}</span>`;
  }
  const facts = body.querySelector('dl.facts');
  facts ? facts.before(box) : body.append(box);
  box.querySelector('#mapp-on')?.addEventListener('click', () => memberPinForm(mem, false));
  box.querySelector('#mapp-pin')?.addEventListener('click', () => memberPinForm(mem, true));
  box.querySelector('#mapp-off')?.addEventListener('click', async e => {
    if (!confirmInline(e.currentTarget, 'Turn off their login?')) return;
    try { await memberAdmin({ action: 'disable', member_id: mem.id }); toast('Member login turned off'); openMember(mem.id); }
    catch (err) { toast(err.message, 'bad'); }
  });
}

function memberPinForm(mem, reset, after) {
  if (!mem.phone) return toast('Add the member’s mobile number first (Fix details).', 'bad');
  const pin = newPin();
  const body = openModal({ title: reset ? 'New PIN' : 'Give member app login', body: `
    <form id="mapp-form" class="form" novalidate>
      <p class="muted small" style="margin-top:0"><b>${esc(mem.full_name)}</b> will sign in with their phone <b>${esc(mem.phone)}</b> and this 6-digit PIN. They can change it in the app.</p>
      <label>PIN<input name="pin" inputmode="numeric" maxlength="6" pattern="\\d{6}" value="${pin}" class="pin-input"></label>
      <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="mapp-save">${reset ? 'Set new PIN' : 'Give login'}</button></div>
    </form>` });
  body.querySelector('#mapp-form').addEventListener('submit', async e => {
    e.preventDefault();
    const p = e.target.pin.value.trim();
    if (!/^\d{6}$/.test(p)) return toast('The PIN must be 6 digits', 'bad');
    await busy($('mapp-save'), 'Saving…', async () => {
      try { await memberAdmin({ action: reset ? 'reset_pin' : 'enable', member_id: mem.id, pin: p }); }
      catch (err) { return toast(err.message, 'bad'); }
      closeModal();
      const msg = `Assalam-o-Alaikum ${mem.full_name.split(' ')[0]}! Your ${ME.gym?.name || 'Giants Gym'} member app is ready.\n\nOpen: ${MEMBER_APP_URL()}\nPhone: ${mem.phone}\nPIN: ${p}\n\nSee your days left, receipts and plans. Please keep your PIN private.`;
      const fake = /^0399/.test(mem.phone);   // made-up number of a test client
      const b2 = openModal({ title: 'Login ready', onClose: after || null, body: `
        ${fake ? `<p>Sign in at <b>${esc(MEMBER_APP_URL().replace(/^https?:\/\//, ''))}</b> with phone <b>${esc(mem.phone)}</b> and this PIN. Write it down: it is shown once.</p><p class="muted small">On a phone where you already use the member app, sign out there first, or use a private window.</p>` : `<p>Send ${esc(mem.full_name.split(' ')[0])} the link and PIN:</p>`}
        <div class="mapp-pin-show"><span class="muted small">PIN</span><b>${p}</b></div>
        <div class="btn-row wrap">${!fake && waTo(mem.phone, msg) ? `<a class="btn btn-primary wa" href="${esc(waTo(mem.phone, msg))}" target="_blank" rel="noopener">Send on WhatsApp</a>` : ''}
          <button class="btn btn-ghost" id="mapp-copy">Copy message</button><button class="btn btn-ghost" data-close>Done</button></div>` });
      b2.querySelector('#mapp-copy').addEventListener('click', async ev => { try { await navigator.clipboard.writeText(msg); ev.currentTarget.textContent = 'Copied ✓'; } catch (_) {} });
      if (!after) b2.addEventListener('click', ev => { if (ev.target.closest('[data-close]')) openMember(mem.id); });
    });
  });
}

/* ---------------- Member requests inbox ---------------- */
VIEWS.requests = {
  title: 'Member requests',
  async render(el) {
    const { data, error } = await sb.from('member_requests').select('*').order('created_at', { ascending: false }).limit(200);
    if (error) {
      el.innerHTML = /member_requests|schema cache|relation/i.test(error.message) ? '<div class="panel narrow"><h2>One-time setup needed</h2><p class="muted">Run <b>039_member_app.sql</b> in Supabase, then reload the app.</p></div>' : `<p class="error">${esc(errText(error))}</p>`;
      return;
    }
    const all = data || [];
    const ids = [...new Set(all.map(r => r.member_id))], planIds = [...new Set(all.map(r => r.plan_id).filter(Boolean))];
    const [mems, plans] = await Promise.all([
      ids.length ? sb.from('members').select('id, full_name, member_code, phone, section, app_login').in('id', ids) : { data: [] },
      planIds.length ? sb.from('plans').select('id, name').in('id', planIds) : { data: [] },
    ]);
    const M = Object.fromEntries((mems.data || []).map(m => [m.id, m])), P = Object.fromEntries((plans.data || []).map(p => [p.id, p.name]));
    const list = all.filter(r => MAPP.show === 'all' || r.status === MAPP.show);
    const n = s => all.filter(r => r.status === s).length;
    el.innerHTML = `
      ${isBossRole(ME.role) ? `<div class="mapp-bulk"><span><strong>Member app logins</strong><br><span class="muted small">Give every active member a login in one go, then send each one their PIN on WhatsApp.</span></span><button class="btn btn-ghost sm" id="mapp-bulk">Give logins to everyone…</button></div>` : ''}
      <div class="chips">${[['new', 'Waiting', n('new')], ['done', 'Done', n('done')], ['declined', 'Declined', n('declined')], ['all', 'All', all.length]]
        .map(([k, l, c]) => `<button class="chip ${MAPP.show === k ? 'on' : ''}" data-ms="${k}">${l} <b>${c}</b></button>`).join('')}</div>
      ${list.length ? `<div class="mreq-list">${list.map(r => {
        const m = M[r.member_id] || {};
        const KIND = { pt: ['Personal training', 'pill-blue'], renewal: ['Renewal', 'pill-yellow'], consult: ['Clinic consultation', 'pill-green'], plus: ['Giants Plus', 'pill-yellow'], online: ['Online package', 'pill-yellow'], login: ['App login', 'pill-blue'] }[r.kind] || [r.kind, ''];
        const about = { pt: 'personal training', renewal: 'renewal', consult: 'consultation', plus: 'Giants Plus', online: 'online coaching', login: 'member app login' }[r.kind] || 'request';
        return `<article class="mreq-card ${r.status}" data-mr="${r.id}">
          <div class="mreq-top"><span class="pill ${KIND[1]}">${KIND[0]}</span>
            ${r.status !== 'new' ? `<span class="pill ${r.status === 'done' ? 'pill-green' : 'pill-red'}">${r.status === 'done' ? 'Done' : 'Declined'}</span>` : ''}
            <span class="muted small">${new Date(r.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span></div>
          <h3><button class="linkish" data-open="${r.member_id}">${esc(m.full_name || 'Member')}</button> <span class="muted small">${memCode(m.member_code, r.member_id)}</span></h3>
          ${r.kind === 'renewal' ? `<p class="mreq-line"><b>${esc(P[r.plan_id] || 'Plan')}</b>${r.amount != null && canSeeMoney() ? ` · ${money(r.amount)}` : ''} · ${METHOD_TXT[r.method] || 'Cash at desk'}${r.txn_ref ? ` · Ref <b>${esc(r.txn_ref)}</b>` : ''}</p>` : ''}
          ${r.kind === 'plus' || r.kind === 'online' ? `<p class="mreq-line"><b>${r.kind === 'online' ? `${{ app: 'App only', coach: 'Online coaching', doctor: 'Coaching + doctor' }[r.package] || ''} · ` : ''}${r.months || 1} month${r.months === 1 ? '' : 's'}</b>${r.amount != null && canSeeMoney() ? ` · ${money(r.amount)}` : ''} · ${METHOD_TXT[r.method] || 'Cash at desk'}${r.txn_ref ? ` · Ref <b>${esc(r.txn_ref)}</b>` : ''}</p>` : ''}
          ${r.note ? `<p class="mreq-note" dir="auto">“${esc(r.note)}”</p>` : ''}
          ${r.proof_path ? '<button class="btn btn-ghost sm" data-proof>View payment screenshot</button><div class="mreq-proof" hidden></div>' : ''}
          ${r.reply ? `<p class="small"><span class="muted">Reply${r.kind === 'consult' && r.status !== 'new' && !r.handled_by ? ' from the clinic' : ''}:</span> ${esc(r.reply)}</p>` : ''}
          <div class="btn-row wrap">
            ${r.status === 'new' ? `${r.kind === 'online' && canWrite() ? '<button class="btn btn-primary sm" data-online>Confirm payment</button>' : ''}${r.kind === 'login' ? `<button class="btn btn-primary sm" data-login>${m.app_login ? 'Send a new PIN' : 'Give login'}</button>` : ''}${r.kind === 'renewal' && canWrite() ? '<button class="btn btn-primary sm" data-renew>Renew now</button>' : ''}${r.kind === 'plus' && canWrite() ? '<button class="btn btn-primary sm" data-plus>Add Giants Plus</button>' : ''}
              <button class="btn ${['renewal', 'plus', 'login', 'online'].includes(r.kind) ? 'btn-ghost' : 'btn-primary'} sm" data-done>Mark done</button><button class="btn btn-ghost sm danger" data-decline>Decline</button>`
              : '<button class="btn btn-ghost sm" data-reopen>Re-open</button>'}
            ${waTo(m.phone, '') ? `<a class="btn btn-ghost sm wa" href="${esc(waTo(m.phone, `Assalam-o-Alaikum ${(m.full_name || '').split(' ')[0]}, this is ${ME.gym?.name || 'Giants Gym'} about your ${about} request: `))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
          </div>
        </article>`; }).join('')}</div>`
      : `<div class="empty-big"><strong>${all.length ? 'Nothing here' : 'No requests yet'}</strong><span class="muted">When members ask to renew, for personal training, for Giants Plus or for a clinic consultation from their app, the requests appear here.</span></div>`}`;
    el.querySelectorAll('[data-ms]').forEach(b => b.addEventListener('click', () => { MAPP.show = b.dataset.ms; route(true); }));
    el.querySelector('#mapp-bulk')?.addEventListener('click', bulkLogins);
    el.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => openMember(b.dataset.open)));
    el.querySelectorAll('[data-mr]').forEach(c => {
      const r = all.find(x => x.id === c.dataset.mr);
      const set = async (status, reply) => {
        const { error } = await sb.rpc('member_request_handle', { p_id: r.id, p_status: status, p_reply: reply || null });
        if (error) return toast(errText(error), 'bad');
        toast(status === 'done' ? 'Marked done' : status === 'declined' ? 'Declined' : 'Re-opened'); route(true); mreqBadge();
      };
      c.querySelector('[data-done]')?.addEventListener('click', () => set('done', { renewal: 'Renewed. Thank you!', plus: 'Giants Plus added. Enjoy!', consult: 'We will contact you for your consultation.', login: 'PIN sent on WhatsApp.' }[r.kind] || 'We will contact you about personal training.'));
      c.querySelector('[data-login]')?.addEventListener('click', async () => {
        const { data: mem } = await sb.from('members').select('*').eq('id', r.member_id).single();
        if (!mem) return toast('Member not found', 'bad');
        memberPinForm(mem, !!mem.app_login, async () => { await sb.rpc('member_request_handle', { p_id: r.id, p_status: 'done', p_reply: 'PIN sent on WhatsApp.' }); route(true); mreqBadge(); });
      });
      c.querySelector('[data-reopen]')?.addEventListener('click', () => set('new'));
      c.querySelector('[data-decline]')?.addEventListener('click', () => {
        const b = openModal({ title: 'Decline request', body: `<form class="form" id="mr-dec"><label>Reason the member will see<input name="why" maxlength="300" placeholder="e.g. Payment not received yet. Please pay at the desk."></label>
          <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary">Decline</button></div></form>` });
        b.querySelector('#mr-dec').addEventListener('submit', e => { e.preventDefault(); closeModal(); set('declined', e.target.why.value.trim()); });
      });
      c.querySelector('[data-online]')?.addEventListener('click', async () => {
        try {
          const [x] = await onlLoad(r.member_id); if (!x) return toast('Client not found', 'bad');
          onlineSell({ id: x.id, full_name: x.name }, x.state, { package: r.package, months: r.months || 1, method: r.method, txn: r.txn_ref, requestId: r.id, done: () => { route(true); mreqBadge(); } });
        } catch (e) { toast(errText(e), 'bad'); }
      });
      c.querySelector('[data-plus]')?.addEventListener('click', async () => {
        const [{ data: mem }, { data: st, error: e2 }] = await Promise.all([sb.from('members').select('*').eq('id', r.member_id).single(), sb.rpc('plus_state', { p_member: r.member_id })]);
        if (!mem || e2) return toast(e2 ? errText(e2) : 'Member not found', 'bad');
        plusSellForm(mem, st, { months: r.months || 1, amount: r.amount, method: r.method, txn: r.txn_ref, requestId: r.id, done: () => { route(true); mreqBadge(); } });
      });
      c.querySelector('[data-renew]')?.addEventListener('click', async () => {
        const [{ data: mem }, { data: s }] = await Promise.all([
          sb.from('members').select('*').eq('id', r.member_id).single(),
          sb.from('member_status').select('*').eq('member_id', r.member_id).maybeSingle(),
        ]);
        if (!mem) return toast('Member not found', 'bad');
        await openRenewal(mem, s || {});
        toast('After saving the renewal, tap Mark done', 'good');
      });
      c.querySelector('[data-proof]')?.addEventListener('click', async e => {
        const box = c.querySelector('.mreq-proof');
        if (!box.hidden) { box.hidden = true; return; }
        const { data: u, error } = await sb.storage.from('member-proofs').createSignedUrl(r.proof_path, 600);
        if (error) return toast(errText(error), 'bad');
        box.innerHTML = /\.pdf$/i.test(r.proof_path) ? `<a href="${esc(u.signedUrl)}" target="_blank" rel="noopener">Open PDF</a>` : `<a href="${esc(u.signedUrl)}" target="_blank" rel="noopener"><img src="${esc(u.signedUrl)}" alt="Payment screenshot"></a>`;
        box.hidden = false;
      });
    });
  },
};
const canSeeMoney = () => ME.role !== 'trainer';

/* ---------------- logins for everyone (administrator / manager) ----------------
   Made in small batches by gym-member-admin; each PIN is shown here once, to send on WhatsApp. */
const BULK = { made: [] };
function bulkMsg(r) {
  return `Assalam-o-Alaikum ${r.name.split(' ')[0]}! Your ${ME.gym?.name || 'Giants Gym'} member app is ready.\n\nOpen: ${MEMBER_APP_URL()}\nPhone: ${r.phone}\nPIN: ${r.pin}\n\nSee your days left, receipts, workout plan and exercise videos. Please keep your PIN private.`;
}
function bulkLogins() {
  const body = openModal({ title: 'Give logins to everyone', wide: true, body: `
    <p class="muted small" style="margin-top:0">Makes logins for active members who have a mobile number and no login yet (test members are skipped), ${'25'} at a time.
      <b>Each PIN is shown only here.</b> Send them on WhatsApp before closing this window, or give a new PIN later from the member card.</p>
    <div class="btn-row wrap"><select id="bulk-sec"><option value="">Both sections</option><option value="gents">Gents</option><option value="ladies">Ladies</option></select>
      <button class="btn btn-primary" id="bulk-go">Make the next 25 logins</button><button class="btn btn-ghost" id="bulk-copy" ${BULK.made.length ? '' : 'disabled'}>Copy all messages</button></div>
    <p class="small" id="bulk-note"></p>
    <div id="bulk-list"></div>` });
  const draw = () => {
    const box = body.querySelector('#bulk-list');
    box.innerHTML = BULK.made.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Member</th><th>Mobile</th><th>PIN</th><th></th></tr></thead><tbody>
      ${BULK.made.map((r, i) => `<tr class="${r.sent ? 'muted' : ''}"><td><b>${esc(r.name)}</b>${r.section ? ` <span class="muted small">${SECTION_LABEL[r.section] || ''}</span>` : ''}</td><td>${esc(r.phone)}</td><td><b class="mapp-pin-inline">${r.pin}</b></td>
        <td>${waTo(r.phone, bulkMsg(r)) ? `<a class="btn ${r.sent ? 'btn-ghost' : 'btn-primary'} sm" data-bsend="${i}" href="${esc(waTo(r.phone, bulkMsg(r)))}" target="_blank" rel="noopener">${r.sent ? 'Sent ✓' : 'Send'}</a>` : ''}</td></tr>`).join('')}
    </tbody></table></div>` : '';
    box.querySelectorAll('[data-bsend]').forEach(a => a.addEventListener('click', () => { BULK.made[a.dataset.bsend].sent = true; setTimeout(draw, 300); }));
    body.querySelector('#bulk-copy').disabled = !BULK.made.length;
  };
  draw();
  body.querySelector('#bulk-go').addEventListener('click', async e => {
    await busy(e.currentTarget, 'Making logins…', async () => {
      let res;
      try { res = await memberAdmin({ action: 'bulk_enable', limit: 25, section: body.querySelector('#bulk-sec').value || null }); }
      catch (err) { return toast(/Unknown request|Member not found/i.test(err.message) ? 'Update the gym-member-admin function in Supabase first (see the steps).' : err.message, 'bad'); }
      BULK.made.push(...(res.done || []));
      body.querySelector('#bulk-note').innerHTML = `${(res.done || []).length} login${(res.done || []).length === 1 ? '' : 's'} made.${(res.skipped || []).length ? ` Skipped ${(res.skipped || []).length}: ${res.skipped.slice(0, 6).map(x => `${esc(x.name)} (${esc(x.why)})`).join(', ')}${res.skipped.length > 6 ? '…' : ''}.` : ''} <b>${res.left}</b> still without a login.`;
      draw();
    });
  });
  body.querySelector('#bulk-copy').addEventListener('click', async ev => {
    try { await navigator.clipboard.writeText(BULK.made.map(r => `To ${r.phone}:\n${bulkMsg(r)}`).join('\n\n----\n\n')); ev.currentTarget.textContent = 'Copied ✓'; } catch (_) {}
  });
}

async function mreqBadge() {
  const a = document.querySelector('#nav [data-view="requests"]'); if (!a) return;
  const { count, error } = await sb.from('member_requests').select('id', { count: 'exact', head: true }).eq('status', 'new');
  a.querySelector('.nav-badge')?.remove();
  if (!error && count) a.insertAdjacentHTML('beforeend', `<span class="nav-badge">${count}</span>`);
}
