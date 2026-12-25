
-- ===== made-up plans, members, payments and shop items =====
do $$
declare g uuid; own uuid; pin text; r record; s uuid; p plans; wp uuid; ex record; d int; ali uuid;
begin
  select id into g from gyms limit 1;
  select id into own from staff where role = 'owner' limit 1;
  update push_config set function_url = '';
  update gyms set phone = null, whatsapp_community_url = null, address = 'TEST VERSION', admission_fee = 1000,
    gents_open = '06:00', gents_close = '23:00', ladies_open = '14:00', ladies_close = '18:00' where id = g;

  insert into staff (id, gym_id, full_name, role, section)
  values (pg_temp.make_login('desk@test.giantsgym.app', 'x'), g, 'Test Receptionist', 'front_desk', 'gents');
  pin := 'desk-' || encode(extensions.gen_random_bytes(5), 'hex');
  update auth.users set encrypted_password = extensions.crypt(pin, extensions.gen_salt('bf')) where email = 'desk@test.giantsgym.app';
  insert into test_logins values (2, 'Staff app: gents receptionist', 'desk@test.giantsgym.app', pin);

  insert into plans (gym_id, name, duration_days, duration_months, price, section, includes_pt)
  select g, x.n, x.m * 30, x.m, x.pr, sec.s::gym_section, false
    from (values ('Monthly', 1, 3000), ('3 Months', 3, 8000), ('6 Months', 6, 15000), ('12 Months', 12, 28000)) x(n, m, pr), (values ('gents'), ('ladies')) sec(s);

  -- name, section, phone, days since start, plan, share paid, has a login
  for r in select * from (values
      (1, 'Ali Test (active)',        'gents',  '03000000001',  10, '3 Months', 1.0, true),
      (2, 'Sara Test (ends soon)',    'ladies', '03000000002',  27, 'Monthly',  1.0, true),
      (3, 'Usman Test (expired)',     'gents',  '03000000003',  40, 'Monthly',  1.0, true),
      (4, 'Bilal Test (owes money)',  'gents',  '03000000004',   5, '6 Months', 0.5, false),
      (5, 'Hina Test',                'ladies', '03000000005',  12, '12 Months', 1.0, false),
      (6, 'Kamran Test',              'gents',  '03000000006',   2, 'Monthly',  1.0, false),
      (7, 'Zara Test (owes money)',   'ladies', '03000000007',   8, '3 Months', 0.25, false),
      (8, 'Hamza Test (expired)',     'gents',  '03000000008',  60, 'Monthly',  1.0, false)) v(i, n, sec, ph, ago, pl, paid, has_login)
  loop
    insert into members (gym_id, full_name, phone, section, gender, join_date, approved_at)
    values (g, r.n, r.ph, r.sec::gym_section, case r.sec when 'gents' then 'male' else 'female' end, current_date - r.ago - 60, now()) returning id into s;
    if r.i = 1 then ali := s; end if;
    if r.has_login then
      loop
        pin := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
        exit when pin !~ '^(\d)\1{5}$' and pin <> '123456' and pin >= '100000';
      end loop;
      update members set app_login = true, app_access = '{"workout": true, "diet": true, "health": true, "progress": true}', user_id = pg_temp.make_login('92' || substr(r.ph, 2) || '@member.giantsgym.app', 'gg#' || pin || '#member') where id = s;
      insert into test_logins values (2 + r.i, 'Member app: ' || r.n, r.ph, pin);
    end if;
    select * into p from plans where gym_id = g and section = r.sec::gym_section and name = r.pl;
    with sub as (
      insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, created_by)
      values (g, s, p.id, current_date - r.ago, (current_date - r.ago + make_interval(months => p.duration_months) - interval '1 day')::date, p.price, own) returning id)
    insert into payments (gym_id, member_id, subscription_id, amount, method, received_by, paid_at)
    select g, s, sub.id, round(p.price * r.paid), 'cash', own, now() - make_interval(days => r.ago) from sub;
    insert into attendance (gym_id, member_id, checked_in_at, method)
    select g, s, now() - make_interval(days => k, hours => 2), 'manual' from generate_series(r.ago - least(r.ago, 25), r.ago, 2) k;
  end loop;

  -- Ali: an approved three-day plan with four weeks of sets, body measurements and some food
  insert into workout_plans (gym_id, member_id, name, status, active, goal, level, split, days_per_week, weeks, day_names, created_by, reviewed_by, reviewed_at)
  values (g, ali, 'Test muscle plan', 'approved', true, 'Muscle gain', 'Beginner', 'Push / Pull / Legs', 3, 8, '{Push,Pull,Legs}', own, own, now()) returning id into wp;
  for ex in select e.id, v.* from (values (1, 1, 'Barbell Bench Press', 40), (1, 2, 'Lateral Raise', 8), (1, 3, 'Triceps Pushdown', 20), (2, 1, 'Lat Pulldown', 45),
      (2, 2, 'Seated Cable Row', 40), (2, 3, 'Barbell Curl', 20), (3, 1, 'Leg Press', 80), (3, 2, 'Leg extension', 35), (3, 3, 'Standing calf raise', 40)) v(dn, so, nm, kg)
      join lateral (select id from exercises where name = v.nm order by gym_id nulls first limit 1) e on true
  loop
    insert into workout_plan_items (gym_id, plan_id, day_number, exercise_id, sets, reps, rest_seconds, sort_order) values (g, wp, ex.dn, ex.id, 3, '8-12', 90, ex.so);
    for d in 0..3 loop
      insert into workout_logs (gym_id, member_id, exercise_id, logged_on, set_number, reps, weight_kg)
      select g, ali, ex.id, current_date - 28 + d * 7 + ex.dn * 2 - 1, n, 11 - n, ex.kg + d * 2.5 from generate_series(1, 3) n;
    end loop;
  end loop;
  insert into measurements (gym_id, member_id, measured_on, weight_kg, height_cm, waist_cm)
  select g, ali, current_date - 28 + k * 7, 82 - k * 0.6, 175, 94 - k * 0.5 from generate_series(0, 4) k;
  insert into food_log (gym_id, member_id, day, meal, name, serving, qty, kcal, protein, carbs, fat)
  select g, ali, current_date - k, v.m, v.n, v.s, 1, v.kc, v.pr, v.cb, v.ft from generate_series(1, 5) k,
    (values ('breakfast', '2 eggs and roti', '1 plate', 340, 18, 32, 15), ('lunch', 'Chicken and rice', '1 plate', 560, 40, 62, 14), ('dinner', 'Daal and roti', '1 plate', 430, 19, 66, 9)) v(m, n, s, kc, pr, cb, ft);

  insert into shop_items (gym_id, name, category, price, stock, low_at, created_by) values
    (g, 'Test lifting belt', 'accessory', 3500, 6, 2, own), (g, 'Test gym gloves', 'accessory', 1200, 10, 3, own),
    (g, 'Test shaker bottle', 'accessory', 900, 1, 3, own), (g, 'Test protein bar', 'supplement', 450, 0, 5, own);
  insert into lockers (gym_id, section, number, rent)
  select g, 'gents'::gym_section, 'G' || n, 500 from generate_series(1, 6) n union all select g, 'ladies'::gym_section, 'L' || n, 500 from generate_series(1, 4) n;
end $$;
