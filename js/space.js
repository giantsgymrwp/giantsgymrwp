// Settings > Space used (111_space_used.sql): how full the database and the file store are. Administrator only.
const SP_LIM = { free: { db: 500, f: 1024 }, pro: { db: 8192, f: 102400 } };      // MB, Supabase's plans
const SP_BUCKET = { 'chat-photos': 'Chat photos and voice notes', 'member-proofs': 'Payment screenshots', 'member-videos': 'Videos from members', 'paper-forms': 'Scanned paper forms', 'shop-photos': 'Shop and website photos', training: 'Exercise videos' };
const SP_TABLE = [
  ['Attendance and fingerprints', /^(attendance|bio_|staff_attendance)/], ['Workouts and exercises', /^(workout_|exercise|home_)/], ['Food diaries and diet plans', /^(food|water_|nutrition|diet_)/],
  ['Chats and tasks', /^(coach_messages|desk_messages|staff_messages|staff_reads|chat_|task)/], ['Notifications', /^(notif|member_notif|push_|app_|net_)/],
  ['Payments and packages', /^(payment|subscriptions|plans|fee_|expenses|sales|shift_|online_|member_plus|plus_|pt_|member_requests|admission)/], ['Members', /^(members|health_|measurements|paper_|whatsapp|member_videos|clinic_|gym_feedback)/],
  ['Shop and lockers', /^(shop_|inventory|locker)/], ['Staff', /^(staff|practice|phone_)/]];
const spSize = b => b >= 1073741824 ? (b / 1073741824).toFixed(1).replace(/\.0$/, '') + ' GB' : b >= 104857600 ? Math.round(b / 1048576) + ' MB' : b >= 1048576 ? (b / 1048576).toFixed(1).replace(/\.0$/, '') + ' MB' : b > 0 ? Math.max(1, Math.round(b / 1024)) + ' KB' : '0 MB';
function spGroups(tables, total) {
  const g = {}; let sum = 0; for (const { t, b } of tables || []) { const k = (SP_TABLE.find(x => x[1].test(t)) || ['Other'])[0]; g[k] = (g[k] || 0) + b; sum += b; }
  return [...Object.entries(g).filter(([, b]) => b > 0), ['The system itself (always there)', Math.max(0, total - sum)]].sort((a, b) => b[1] - a[1]);
}
// how long until it is full, at the speed of the last weeks (needs two weeks of days to say anything)
function spGrowth(log, key, now, lim) {
  const a = (log || [])[0], z = (log || []).at(-1); if (!a || !z) return 'The app notes the size once a day. In two weeks you will see here how fast it grows.';
  const days = Math.round((new Date(z.d) - new Date(a.d)) / 864e5); if (days < 14) return 'The app notes the size once a day. After two weeks you will see here how fast it grows.';
  const month = (z[key] - a[key]) / days * 30; if (month < 1048576 / 2) return 'Hardly growing.';
  const left = Math.max(0, lim - now) / month; return `Grows about ${spSize(month)} a month. ${left > 60 ? 'Enough for more than 5 years.' : left >= 24 ? `Enough for about ${Math.floor(left / 12)} years.` : left >= 2 ? `Enough for about ${Math.floor(left)} months.` : 'Enough for less than 2 months.'}`;
}
async function drawSpacePanel(box) {
  box.innerHTML = '<div class="panel settings"><h2>Space used</h2><p class="muted">Checking…</p></div>';
  const { data: d, error } = await sb.rpc('space_usage');
  if (error) { box.innerHTML = `<div class="panel settings"><h2>Space used</h2>${/space_usage|schema cache/i.test(error.message) ? '<p class="muted">Run <b>111_space_used.sql</b> in Supabase, then reload the app.</p>' : `<p class="error">${esc(errText(error))}</p>`}</div>`; return; }
  const L = SP_LIM[d.plan] || SP_LIM.free;
  const meter = (title, used, limMB, key, rows, what) => { const lim = limMB * 1048576, pc = used / lim * 100, tone = pc >= 95 ? 'bad' : pc >= 80 ? 'warn' : 'ok', top = Math.max(1, ...rows.map(r => r[1]));
    return `<div class="panel sp"><div class="sp-h"><h2>${title}</h2><span class="pill ${{ ok: 'pill-green', warn: 'pill-amber', bad: 'pill-red' }[tone]}">${{ ok: 'Enough space', warn: 'Almost full', bad: pc >= 100 ? 'Full' : 'Nearly full' }[tone]}</span></div>
      <p class="sp-n"><b>${spSize(used)}</b> of ${spSize(lim)} <span class="muted">(${pc < 1 && used ? 'less than 1' : Math.round(pc)}%)</span></p>
      <div class="sp-bar ${tone}" role="img" aria-label="${Math.round(pc)}% used"><i style="width:${Math.max(used ? 1.5 : 0, Math.min(100, pc))}%"></i></div>
      <p class="muted small">${what} ${spGrowth(d.log, key, used, lim)}</p>
      ${pc >= 80 ? `<p class="hint small">${key === 'db' ? 'When the database is full, nothing new can be saved: no payments, no attendance. Move to the Pro plan in Supabase before that.' : 'When it is full, new photos, videos and voice notes cannot be uploaded. Delete old files or move to the Pro plan in Supabase.'}</p>` : ''}
      <details><summary>What takes the space</summary><ul class="sp-list">${rows.filter(r => r[1] > 0).map(([n, b, c]) => `<li><span>${esc(n)}${c ? ` <span class="muted small">${c.toLocaleString('en')} file${c === 1 ? '' : 's'}</span>` : ''}</span><b>${spSize(b)}</b><i style="width:${Math.max(1, b / top * 100)}%"></i></li>`).join('') || '<li><span class="muted">Nothing yet</span></li>'}</ul></details></div>`; };
  box.innerHTML = `${meter('Database', d.db, L.db, 'db', spGroups(d.tables, d.db), 'Members, payments, attendance, workouts and messages.')}
    ${meter('Photos, videos and files', d.files, L.f, 'f', (d.buckets || []).map(x => [SP_BUCKET[x.k] || x.k, x.b, x.n]), 'Uploaded files only. The exercise pictures in the app are not counted.')}
    <div class="panel settings"><h2>Your Supabase plan</h2><div class="seg sp-plan">${[['free', 'Free'], ['pro', 'Pro']].map(([k, l]) => `<label><input type="radio" name="spplan" value="${k}" ${d.plan === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <p class="muted small">This only tells the app which limits to use. Free has 500 MB for the database and 1 GB for files. Pro has 8 GB and 100 GB. You change the plan itself in Supabase. You get a notification at 80% and at 95%.</p>
      <button type="button" class="btn btn-ghost" id="sp-again">Check again</button></div>`;
  box.querySelector('#sp-again').addEventListener('click', () => drawSpacePanel(box));
  box.querySelectorAll('[name="spplan"]').forEach(r => r.addEventListener('change', async () => { const { error } = await sb.rpc('space_plan_set', { p_plan: r.value }); if (error) toast(errText(error), 'bad'); drawSpacePanel(box); }));
}
