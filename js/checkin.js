// Check-in: member visits for a day — from the fingerprint machine (044_member_biometric.sql) or checked in by hand
const CHK = { day: null, sec: 'all', q: '', timer: null };
const CHK_METHOD = { biometric: ['Fingerprint', 'pill-green'], manual: ['By hand', ''], qr: ['QR', 'pill-blue'] };
const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const chkToday = () => isoDay(new Date());

VIEWS.attendance = {
  title: 'Check-in',
  async render(el) {
    clearTimeout(CHK.timer);
    if (!CHK.day) CHK.day = chkToday();
    const [y, mo, d] = CHK.day.split('-').map(Number);
    const from = new Date(y, mo - 1, d), to = new Date(y, mo - 1, d + 1);
    const today = CHK.day === chkToday();
    const [att, fp] = await Promise.all([
      sb.from('attendance').select('id, member_id, checked_in_at, method, recorded_by, members(full_name, member_code, section, bio_id)')
        .gte('checked_in_at', from.toISOString()).lt('checked_in_at', to.toISOString()).order('checked_in_at', { ascending: false }).limit(2000),
      sb.rpc('bio_fp_status').then(r => r, () => ({})),
    ]);
    if (att.error) { el.innerHTML = `<p class="error">${esc(errText(att.error))}</p>`; return; }
    const rows = (att.data || []).filter(a => CHK.sec === 'all' || a.members?.section === CHK.sec);
    const ids = [...new Set(rows.map(a => a.member_id))];
    const st = new Map();
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await sb.from('member_status').select('member_id, status, days_left, balance, total_owed, plan_name').in('member_id', ids.slice(i, i + 200));
      (data || []).forEach(s => st.set(s.member_id, s));
    }
    const bad = r => ['expired', 'no_plan'].includes(st.get(r.member_id)?.status);
    const owes = r => Number(st.get(r.member_id)?.total_owed || st.get(r.member_id)?.balance || 0) > 0;
    const real = rows.filter(r => !isTestId(r.member_id)), nTest = rows.length - real.length;   // test members (065) don't count
    const nFp = real.filter(r => r.method === 'biometric').length;
    const hours = real.reduce((m, r) => { const h = new Date(r.checked_in_at).getHours(); m[h] = (m[h] || 0) + 1; return m; }, {});
    const busiest = Object.entries(hours).sort((a, b) => b[1] - a[1])[0];
    const hourLabel = h => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
    const fpMap = fp?.data?.fp || null;
    const secs = mySections();
    const dayLabel = today ? 'Today' : new Date(y, mo - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

    el.innerHTML = `
      <div class="chk-bar">
        <div class="chk-day">
          <button class="btn btn-ghost sm" id="chk-prev" aria-label="Previous day">‹</button>
          <input type="date" id="chk-date" value="${CHK.day}" max="${chkToday()}" aria-label="Day">
          <button class="btn btn-ghost sm" id="chk-next" aria-label="Next day" ${today ? 'disabled' : ''}>›</button>
          ${today ? '' : '<button class="btn btn-ghost sm" id="chk-today">Today</button>'}
        </div>
        ${secs.length > 1 ? `<div class="chips">${[['all', 'All'], ...secs.map(s => [s, SECTION_LABEL[s]])].map(([k, l]) => `<button class="chip ${CHK.sec === k ? 'on' : ''}" data-cs="${k}">${l}</button>`).join('')}</div>` : ''}
      </div>
      <div class="stats chk-stats">
        <div class="stat"><span class="stat-label">${esc(dayLabel)}</span><span class="stat-value">${real.length}</span><span class="stat-note">check-in${real.length === 1 ? '' : 's'}${nTest ? ` · ${nTest} test not counted` : ''}</span></div>
        <div class="stat"><span class="stat-label">By fingerprint</span><span class="stat-value">${nFp}</span><span class="stat-note">${real.length - nFp} by hand</span></div>
        <div class="stat ${real.some(bad) ? 'tone-bad' : ''}"><span class="stat-label">Expired / no plan</span><span class="stat-value">${real.filter(bad).length}</span><span class="stat-note">came in anyway</span></div>
        <div class="stat"><span class="stat-label">Busiest hour</span><span class="stat-value">${busiest ? hourLabel(Number(busiest[0])) : '–'}</span><span class="stat-note">${busiest ? `${busiest[1]} check-in${busiest[1] === 1 ? '' : 's'}` : ''}</span></div>
      </div>
      ${today ? `<div class="panel chk-hand">
        <h2>Check in by hand</h2>
        <p class="muted small">For a member whose finger isn't scanned yet, or when the machine is off.</p>
        <input type="search" id="chk-q" placeholder="Name, member code, phone or receipt no." autocomplete="off" value="${esc(CHK.q)}">
        <div id="chk-found"></div>
      </div>` : ''}
      ${rows.length ? `<div class="panel chk-list-wrap"><ul class="chk-list">${rows.map(r => {
        const s = st.get(r.member_id), m = r.members || {}, [ml, mc] = CHK_METHOD[r.method] || [r.method, ''];
        const noFp = fpMap && m.bio_id != null && fpMap[String(m.bio_id)] === 0;
        return `<li class="${bad(r) ? 'chk-bad' : ''}">
          <span class="chk-time">${new Date(r.checked_in_at).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })}</span>
          <button class="chk-who" data-chk-open="${r.member_id}"><strong>${esc(m.full_name || 'Member')}</strong>
            <span class="muted small">${testPill(r.member_id)}${memCode(m.member_code, r.member_id)}${secs.length > 1 && m.section ? ' · ' + SECTION_LABEL[m.section] : ''}${s?.plan_name ? ' · ' + esc(s.plan_name) : ''}</span></button>
          <span class="chk-tags"><span class="pill ${mc}">${ml}</span>${s ? statusPill(s.status, s.days_left) : ''}${owes(r) && ME.role !== 'trainer' ? `<span class="pill pill-red">Owes ${money(s.total_owed || s.balance)}</span>` : ''}${noFp && r.method !== 'biometric' ? '<span class="pill pill-yellow">Finger not scanned</span>' : ''}</span>
          ${isBossRole(ME.role) ? `<button class="btn btn-ghost sm danger chk-del" data-chk-del="${r.id}" title="Remove this check-in">✕</button>` : ''}
        </li>`; }).join('')}</ul></div>`
      : `<div class="panel"><p class="muted">${today ? 'No check-ins yet today.' : 'No check-ins on this day.'} ${fp?.data?.connected ? 'Fingerprint punches show here within about 2 minutes.' : ''}</p></div>`}`;

    const go = day => { CHK.day = day; route(true); };
    const shift = n => { const t = new Date(y, mo - 1, d + n); go(isoDay(t)); };
    el.querySelector('#chk-prev').addEventListener('click', () => shift(-1));
    el.querySelector('#chk-next').addEventListener('click', () => shift(1));
    el.querySelector('#chk-today')?.addEventListener('click', () => go(chkToday()));
    el.querySelector('#chk-date').addEventListener('change', e => e.target.value && go(e.target.value));
    el.querySelectorAll('[data-cs]').forEach(b => b.addEventListener('click', () => { CHK.sec = b.dataset.cs; route(true); }));
    el.querySelectorAll('[data-chk-open]').forEach(b => b.addEventListener('click', () => openMember(b.dataset.chkOpen)));
    el.querySelectorAll('[data-chk-del]').forEach(b => b.addEventListener('click', async e => {
      if (!confirmInline(e.currentTarget, 'Remove?')) return;
      const { error } = await sb.from('attendance').delete().eq('id', b.dataset.chkDel);
      if (error) return toast(errText(error), 'bad');
      toast('Check-in removed'); route(true);
    }));

    const q = el.querySelector('#chk-q');
    if (q) {
      const found = el.querySelector('#chk-found');
      const search = debounce(async () => {
        CHK.q = q.value.trim();
        const t = CHK.q.replace(/[%,()]/g, ' ').trim();
        if (t.length < 2) { found.innerHTML = ''; return; }
        const digits = t.replace(/\D/g, '');
        let qb = sb.from('member_status').select('member_id, full_name, member_code, phone, section, status, days_left, plan_name').neq('status', 'rejected').limit(8);
        qb = qb.or([`full_name.ilike.%${t}%`, `member_code.ilike.%${t}%`, digits.length >= 4 ? `phone.ilike.%${digits.slice(-7)}%` : null].filter(Boolean).join(','));
        // receipt number: the gym (paper) receipt on the member or on any payment, or the app receipt no.
        const rno = /^[A-Za-z]{0,3}[-\s]?\d{1,10}$/.test(t) ? t.replace(/\s/g, '') : '', rdig = rno.replace(/\D/g, '');
        const rcpt = new Map();   // member_id -> receipt shown
        const [res, byMem, byPay, byApp] = await Promise.all([qb,
          rno ? sb.from('members').select('id, paper_receipt_no').ilike('paper_receipt_no', rno).limit(8) : null,
          rno ? sb.from('payments').select('member_id, paper_receipt_no, paid_at').ilike('paper_receipt_no', rno).order('paid_at', { ascending: false }).limit(8) : null,
          rdig && rdig === rno ? sb.from('payments').select('member_id, receipt_no, paid_at').eq('receipt_no', Number(rdig)).limit(4) : null]);
        let { data, error } = res;
        if (error) { found.innerHTML = `<p class="error small">${esc(errText(error))}</p>`; return; }
        (byMem?.data || []).forEach(x => rcpt.set(x.id, `Gym receipt ${x.paper_receipt_no}`));
        (byPay?.data || []).forEach(x => x.member_id && !rcpt.has(x.member_id) && rcpt.set(x.member_id, `Gym receipt ${x.paper_receipt_no}`));
        (byApp?.data || []).forEach(x => x.member_id && !rcpt.has(x.member_id) && rcpt.set(x.member_id, `App receipt ${x.receipt_no}`));
        const more = [...rcpt.keys()].filter(id => !(data || []).some(m => m.member_id === id));
        if (more.length) {
          const r2 = await sb.from('member_status').select('member_id, full_name, member_code, phone, section, status, days_left, plan_name').in('member_id', more).neq('status', 'rejected');
          data = [...(r2.data || []), ...(data || [])];
        }
        data = (data || []).filter(m => !isSelfId(m.member_id));
        const inToday = new Set((att.data || []).filter(a => Date.now() - new Date(a.checked_in_at) < 3 * 3600e3).map(a => a.member_id));
        found.innerHTML = (data || []).length ? `<ul class="chk-found">${data.map(m => `<li>
            <span><strong>${esc(m.full_name)}</strong> <span class="muted small">${memCode(m.member_code, m.member_id)}${m.plan_name ? ' · ' + esc(m.plan_name) : ''}</span>${rcpt.has(m.member_id) ? ` <span class="pill">${esc(rcpt.get(m.member_id))}</span>` : ''}<br>${statusPill(m.status, m.days_left)}</span>
            ${inToday.has(m.member_id) ? '<span class="muted small">Checked in</span>' : `<button class="btn ${['expired', 'no_plan'].includes(m.status) ? 'btn-ghost' : 'btn-primary'} sm" data-chk-in="${m.member_id}" data-bad="${['expired', 'no_plan'].includes(m.status) ? 1 : ''}">Check in</button>`}
          </li>`).join('')}</ul>` : '<p class="muted small">No member found.</p>';
        found.querySelectorAll('[data-chk-in]').forEach(b => b.addEventListener('click', async e => {
          if (b.dataset.bad && !confirmInline(e.currentTarget, 'Membership ended. Check in?')) return;
          const m = data.find(x => x.member_id === b.dataset.chkIn);
          await busy(b, '…', async () => {
            const { error: e2 } = await sb.from('attendance').insert({ gym_id: ME.staff.gym_id, member_id: m.member_id, method: 'manual', recorded_by: ME.user.id });
            if (e2) return toast(errText(e2), 'bad');
            toast(`${m.full_name} checked in`, 'good'); CHK.q = ''; route(true);
          });
        }));
      }, 250);
      q.addEventListener('input', search);
      if (CHK.q) search();
    }
    // today's list refreshes by itself (fingerprint punches arrive every ~2 minutes)
    if (today) CHK.timer = setTimeout(() => { if (currentView === 'attendance' && el.isConnected && !$('modal') && document.activeElement?.id !== 'chk-q') route(true); }, 60000);
  },
};
