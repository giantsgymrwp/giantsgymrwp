-- =====================================================================
-- Giants Gym: Nutrition (food diary like MyFitnessPal) for Giants Plus members
--   • Built-in list of 211 Pakistani and everyday foods (calories, protein, carbs, fat,
--     fibre, sugar, sodium per serving). Values are typical home / restaurant portions:
--     a guide, not a lab measurement.
--   • Members log Breakfast / Lunch / Dinner / Snacks, water, and set daily goals
--     (or the gym sets them). They can add their own foods.
--   • The administrator, managers and trainers see every member's diary and goals, set goals
--     and add foods to the gym's list. Receptionists don't see it.
--   • Part of Giants Plus (Settings > Giants Plus > "Food diary & nutrition").
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 039 and 048 first. Safe to run again: the built-in food list is updated, not duplicated.)
-- =====================================================================

-- ---------- foods ----------
create table if not exists public.foods (
  id         uuid primary key default gen_random_uuid(),
  code       text unique,                                             -- built-in foods only
  gym_id     uuid references public.gyms(id) on delete cascade,      -- null = built-in list
  member_id  uuid references public.members(id) on delete cascade,   -- a member's own food
  name       text not null check (length(trim(name)) between 1 and 80),
  name_ur    text,
  category   text not null default 'Other',
  serving    text not null default '1 serving',
  grams      numeric check (grams is null or grams > 0),
  kcal       numeric not null check (kcal >= 0 and kcal < 5000),
  protein    numeric not null default 0 check (protein >= 0),
  carbs      numeric not null default 0 check (carbs >= 0),
  fat        numeric not null default 0 check (fat >= 0),
  fiber      numeric check (fiber >= 0),
  sugar      numeric check (sugar >= 0),
  sodium_mg  numeric check (sodium_mg >= 0),
  active     boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists foods_gym_idx on public.foods (gym_id);
create index if not exists foods_member_idx on public.foods (member_id);

-- ---------- diary ----------
create table if not exists public.food_log (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  member_id  uuid not null references public.members(id) on delete cascade,
  day        date not null,
  meal       text not null check (meal in ('breakfast', 'lunch', 'dinner', 'snacks')),
  food_id    uuid references public.foods(id) on delete set null,
  name       text not null,
  serving    text,
  qty        numeric not null default 1 check (qty > 0 and qty <= 50),
  -- totals for this entry (qty x one serving), kept so old days don't change if a food is edited
  kcal       numeric not null default 0, protein numeric not null default 0, carbs numeric not null default 0,
  fat        numeric not null default 0, fiber numeric, sugar numeric, sodium_mg numeric,
  created_at timestamptz not null default now()
);
create index if not exists food_log_member_day_idx on public.food_log (member_id, day);

create table if not exists public.water_log (
  member_id uuid not null references public.members(id) on delete cascade,
  day       date not null,
  glasses   integer not null default 0 check (glasses between 0 and 40),
  primary key (member_id, day)
);

create table if not exists public.nutrition_goals (
  member_id   uuid primary key references public.members(id) on delete cascade,
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  kcal        integer not null check (kcal between 800 and 6000),
  protein_g   integer not null check (protein_g between 0 and 500),
  carbs_g     integer not null check (carbs_g between 0 and 900),
  fat_g       integer not null check (fat_g between 0 and 400),
  water       integer not null default 8 check (water between 1 and 30),
  profile     jsonb,                               -- sex, age, height, weight, activity, aim (for the calculator)
  set_by      text not null default 'member' check (set_by in ('member', 'staff')),
  set_by_name text,
  note        text,                                -- a note from the trainer / nutritionist
  updated_at  timestamptz not null default now()
);

-- ---------- who may use it ----------
-- staff who see nutrition: administrator, manager, trainer
create or replace function public.nutrition_staff() returns boolean
language sql stable security definer set search_path = public as $$ select is_coach() $$;
grant execute on function public.nutrition_staff() to authenticated;
-- the logged-in member's gym: my_member_gym() from 041 (my_gym_id() is for staff only)
-- the logged-in member, if Giants Plus allows the food diary
create or replace function public.nutrition_member_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select my_member_id() is not null and plus_allows(my_member_id(), 'nutrition')
$$;
grant execute on function public.nutrition_member_ok() to authenticated;

alter table public.foods enable row level security;
alter table public.food_log enable row level security;
alter table public.water_log enable row level security;
alter table public.nutrition_goals enable row level security;

drop policy if exists foods_read on public.foods;
create policy foods_read on public.foods for select to authenticated using (
  (gym_id is null and member_id is null)
  or (gym_id = my_gym_id() and member_id is null)
  or (gym_id::text = my_member_gym() and (member_id is null or member_id = my_member_id()))
  or (gym_id = my_gym_id() and nutrition_staff()));
drop policy if exists foods_staff_write on public.foods;
create policy foods_staff_write on public.foods for all to authenticated
  using (gym_id = my_gym_id() and member_id is null and nutrition_staff())
  with check (gym_id = my_gym_id() and member_id is null and nutrition_staff());
drop policy if exists foods_member_write on public.foods;
create policy foods_member_write on public.foods for all to authenticated
  using (member_id = my_member_id())
  with check (member_id = my_member_id() and gym_id::text = my_member_gym() and nutrition_member_ok());

drop policy if exists food_log_member on public.food_log;
create policy food_log_member on public.food_log for all to authenticated
  using (member_id = my_member_id())
  with check (member_id = my_member_id() and gym_id::text = my_member_gym() and nutrition_member_ok());
drop policy if exists food_log_staff on public.food_log;
create policy food_log_staff on public.food_log for select to authenticated using (gym_id = my_gym_id() and nutrition_staff());

drop policy if exists water_member on public.water_log;
create policy water_member on public.water_log for all to authenticated
  using (member_id = my_member_id()) with check (member_id = my_member_id() and nutrition_member_ok());
drop policy if exists water_staff on public.water_log;
create policy water_staff on public.water_log for select to authenticated
  using (nutrition_staff() and exists (select 1 from members m where m.id = member_id and m.gym_id = my_gym_id()));

drop policy if exists goals_member on public.nutrition_goals;
create policy goals_member on public.nutrition_goals for all to authenticated
  using (member_id = my_member_id())
  with check (member_id = my_member_id() and gym_id::text = my_member_gym() and nutrition_member_ok());
drop policy if exists goals_staff on public.nutrition_goals;
create policy goals_staff on public.nutrition_goals for all to authenticated
  using (gym_id = my_gym_id() and nutrition_staff())
  with check (gym_id = my_gym_id() and nutrition_staff() and exists (select 1 from members m where m.id = member_id and m.gym_id = my_gym_id()));

grant select, insert, update, delete on public.foods, public.food_log, public.water_log, public.nutrition_goals to authenticated;

-- gym filled in from the member (the app doesn't need to send it)
create or replace function public.nutri_gym_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.member_id is not null then new.gym_id := (select gym_id from members where id = new.member_id);
  elsif new.gym_id is null then new.gym_id := my_gym_id(); end if;
  return new;
end $$;
drop trigger if exists foods_gym_fill on public.foods;
create trigger foods_gym_fill before insert on public.foods for each row when (new.code is null) execute function public.nutri_gym_fill();
drop trigger if exists goals_gym_fill on public.nutrition_goals;
create trigger goals_gym_fill before insert or update on public.nutrition_goals for each row execute function public.nutri_gym_fill();

-- a food logged gets its gym from the member, and its totals from the food (qty x serving)
create or replace function public.food_log_fill() returns trigger
language plpgsql security definer set search_path = public as $$
declare f foods;
begin
  new.gym_id := (select gym_id from members where id = new.member_id);
  if new.food_id is not null and (tg_op = 'INSERT' or new.qty is distinct from old.qty or new.food_id is distinct from old.food_id) then
    select * into f from foods where id = new.food_id
      and ((gym_id is null and member_id is null) or (gym_id = new.gym_id and (member_id is null or member_id = new.member_id)));
    if not found then raise exception 'That food isn''t available'; end if;
    if found then
      new.name := f.name; new.serving := f.serving;
      new.kcal := round(f.kcal * new.qty, 1); new.protein := round(f.protein * new.qty, 1);
      new.carbs := round(f.carbs * new.qty, 1); new.fat := round(f.fat * new.qty, 1);
      new.fiber := round(f.fiber * new.qty, 1); new.sugar := round(f.sugar * new.qty, 1);
      new.sodium_mg := round(f.sodium_mg * new.qty);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists food_log_fill on public.food_log;
create trigger food_log_fill before insert or update on public.food_log for each row execute function public.food_log_fill();

-- staff: members' food diary summary (last N days)
create or replace function public.nutrition_overview(p_days integer default 7)
returns table (member_id uuid, full_name text, member_code text, section text, days_logged integer, last_day date,
               avg_kcal numeric, avg_protein numeric, goal_kcal integer, goal_protein integer)
language sql stable security definer set search_path = public as $$
  with d as (select gym_today() - greatest(1, least(p_days, 90)) + 1 as since),
  per as (
    select l.member_id, l.day, sum(l.kcal) kcal, sum(l.protein) protein
    from food_log l, d where l.gym_id = my_gym_id() and l.day >= d.since and l.day <= gym_today()
    group by 1, 2)
  select m.id, m.full_name, m.member_code, to_jsonb(m)->>'section', count(per.day)::int,
         (select max(day) from food_log x where x.member_id = m.id),
         round(avg(per.kcal)), round(avg(per.protein)), g.kcal, g.protein_g
  from members m
  left join per on per.member_id = m.id
  left join nutrition_goals g on g.member_id = m.id
  where m.gym_id = my_gym_id() and nutrition_staff()
    and (exists (select 1 from food_log x where x.member_id = m.id) or g.member_id is not null)
  group by m.id, g.kcal, g.protein_g
  order by max(per.day) desc nulls last, m.full_name
$$;
revoke all on function public.nutrition_overview(integer) from public, anon;
grant execute on function public.nutrition_overview(integer) to authenticated;

-- ---------- Giants Plus: the food diary is one of the extras ----------
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (select * from members where id = p_member),
       cfg as (select g.plus as c, (now() at time zone g.timezone)::date as today from gyms g join m on g.id = m.gym_id),
       paid as (select max(end_date) as until from member_plus where member_id = p_member and start_date <= (select today from cfg)),
       next as (select max(end_date) as until from member_plus where member_id = p_member)
  select jsonb_build_object(
    'name', coalesce(cfg.c->>'name', 'Giants Plus'),
    'free', coalesce((cfg.c->>'free')::boolean, true) and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today),
    'free_until', nullif(cfg.c->>'free_until', ''),
    'price', coalesce((cfg.c->>'price')::numeric, 0),
    'videos', coalesce((cfg.c->>'videos')::boolean, true),
    'workout', coalesce((cfg.c->>'workout')::boolean, true),
    'consult', coalesce((cfg.c->>'consult')::boolean, true),
    'nutrition', coalesce((cfg.c->>'nutrition')::boolean, true),
    'paid_until', case when paid.until >= cfg.today then paid.until end,
    'last_until', next.until,
    'on', (coalesce((cfg.c->>'free')::boolean, true) and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today))
          or coalesce(paid.until >= cfg.today, false))
  from cfg, paid, next
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;

create or replace function public.plus_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); v jsonb;
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  if coalesce((p->>'price')::numeric, 0) < 0 then raise exception 'The price can''t be below zero'; end if;
  v := jsonb_build_object(
    'name', left(coalesce(nullif(trim(p->>'name'), ''), 'Giants Plus'), 40),
    'free', coalesce((p->>'free')::boolean, true),
    'free_until', nullif(p->>'free_until', ''),
    'price', round(coalesce((p->>'price')::numeric, 0)),
    'videos', coalesce((p->>'videos')::boolean, true),
    'workout', coalesce((p->>'workout')::boolean, true),
    'consult', coalesce((p->>'consult')::boolean, true),
    'nutrition', coalesce((p->>'nutrition')::boolean, true));
  if v->>'free_until' is not null then perform (v->>'free_until')::date; end if;
  if not (v->>'free')::boolean and (v->>'price')::numeric <= 0 then raise exception 'Set a monthly price before turning off "free for everyone"'; end if;
  update gyms set plus = v where id = g;
  return v;
end $$;
revoke all on function public.plus_settings(jsonb) from public, anon;
grant execute on function public.plus_settings(jsonb) to authenticated;

-- ---------- the built-in food list ----------
insert into public.foods (code, name, name_ur, category, serving, grams, kcal, protein, carbs, fat, fiber, sugar, sodium_mg) values
('pk-chapati-roti', 'Chapati / roti', 'چپاتی / روٹی', 'Breads', '1 medium roti', 40, 101, 3.5, 20, 0.8, 2.5, 0.3, 120),
('pk-roti-with-ghee', 'Roti with ghee', 'گھی والی روٹی', 'Breads', '1 roti', 45, 134, 3.5, 20, 4.5, 2.5, 0.3, 120),
('pk-tandoori-roti', 'Tandoori roti', 'تندوری روٹی', 'Breads', '1 roti', 90, 238, 8, 48, 1.5, 3, 1, 350),
('pk-naan-plain', 'Naan (plain)', 'نان', 'Breads', '1 naan', 100, 279, 8.5, 50, 5, 2, 3, 420),
('pk-roghni-naan', 'Roghni naan', 'روغنی نان', 'Breads', '1 naan', 110, 325, 9, 52, 9, 2, 4, 450),
('pk-garlic-naan', 'Garlic naan', 'لہسن نان', 'Breads', '1 naan', 110, 334, 9, 52, 10, 2, 3, 480),
('pk-kulcha', 'Kulcha', 'کلچہ', 'Breads', '1 kulcha', 90, 249, 7, 44, 5, 1.5, 3, 380),
('pk-sheermal', 'Sheermal', 'شیرمال', 'Breads', '1 piece', 90, 298, 7, 45, 10, 1.5, 8, 300),
('pk-paratha-plain', 'Paratha (plain)', 'پراٹھا', 'Breads', '1 paratha', 80, 274, 5.5, 36, 12, 2.5, 0.5, 280),
('pk-aloo-paratha', 'Aloo paratha', 'آلو پراٹھا', 'Breads', '1 paratha', 130, 334, 7, 45, 14, 3.5, 1, 380),
('pk-anda-paratha-egg-paratha', 'Anda paratha (egg paratha)', 'انڈا پراٹھا', 'Breads', '1 paratha', 150, 358, 13, 36, 18, 2.5, 1, 420),
('pk-lachha-paratha', 'Lachha paratha', 'لچھا پراٹھا', 'Breads', '1 paratha', 90, 320, 6, 38, 16, 2, 0.5, 300),
('pk-puri', 'Puri', 'پوری', 'Breads', '1 puri', 30, 123, 2, 13, 7, 0.8, 0.2, 90),
('pk-bhatura', 'Bhatura', 'بھٹورا', 'Breads', '1 bhatura', 70, 239, 5, 30, 11, 1, 1, 250),
('pk-bread-slice-white', 'Bread slice (white)', 'ڈبل روٹی', 'Breads', '1 slice', 28, 73, 2.5, 13.5, 1, 0.7, 1.5, 140),
('pk-bread-slice-brown', 'Bread slice (brown)', 'براؤن بریڈ', 'Breads', '1 slice', 30, 73, 3.5, 12, 1.2, 2, 1.5, 130),
('pk-bun', 'Bun', 'بن', 'Breads', '1 bun', 50, 144, 4.5, 26, 2.5, 1, 4, 200),
('pk-rusk', 'Rusk', 'رس', 'Breads', '2 pieces', 25, 106, 3, 18, 2.5, 0.8, 4, 80),
('pk-boiled-rice', 'Boiled rice', 'سادہ چاول', 'Rice', '1 cup cooked', 160, 201, 4.3, 45, 0.4, 0.6, 0.1, 5),
('pk-brown-rice', 'Brown rice', 'براؤن چاول', 'Rice', '1 cup cooked', 195, 216, 5, 45, 1.8, 3.5, 0.7, 10),
('pk-chicken-biryani', 'Chicken biryani', 'چکن بریانی', 'Rice', '1 plate', 350, 590, 28, 70, 22, 3, 3, 1100),
('pk-beef-biryani', 'Beef biryani', 'بیف بریانی', 'Rice', '1 plate', 350, 634, 30, 70, 26, 3, 3, 1100),
('pk-mutton-biryani', 'Mutton biryani', 'مٹن بریانی', 'Rice', '1 plate', 350, 644, 28, 70, 28, 3, 3, 1100),
('pk-chicken-pulao', 'Chicken pulao', 'چکن پلاؤ', 'Rice', '1 plate', 300, 488, 24, 62, 16, 2, 2, 900),
('pk-beef-yakhni-pulao', 'Beef / yakhni pulao', 'یخنی پلاؤ', 'Rice', '1 plate', 300, 514, 26, 62, 18, 2, 2, 900),
('pk-matar-pulao', 'Matar pulao', 'مٹر پلاؤ', 'Rice', '1 plate', 250, 370, 8, 62, 10, 4, 3, 700),
('pk-daal-chawal', 'Daal chawal', 'دال چاول', 'Rice', '1 plate', 300, 426, 14, 70, 10, 7, 2, 700),
('pk-khichri', 'Khichri', 'کھچڑی', 'Rice', '1 bowl', 250, 283, 10, 45, 7, 4, 1, 500),
('pk-zarda-sweet-rice', 'Zarda (sweet rice)', 'زردہ', 'Rice', '1 bowl', 150, 333, 3, 60, 9, 1, 28, 40),
('pk-egg-chicken-fried-rice', 'Egg / chicken fried rice', 'فرائیڈ رائس', 'Rice', '1 plate', 300, 458, 18, 65, 14, 2, 2, 1000),
('pk-daal-masoor', 'Daal masoor', 'دال مسور', 'Daal & beans', '1 bowl', 200, 223, 12, 28, 7, 6, 2, 500),
('pk-daal-mash', 'Daal mash', 'دال ماش', 'Daal & beans', '1 bowl', 200, 237, 13, 26, 9, 6, 1, 500),
('pk-daal-chana', 'Daal chana', 'دال چنا', 'Daal & beans', '1 bowl', 200, 252, 13, 32, 8, 9, 3, 500),
('pk-daal-moong', 'Daal moong', 'دال مونگ', 'Daal & beans', '1 bowl', 200, 206, 12, 26, 6, 6, 2, 450),
('pk-daal-makhni', 'Daal makhni', 'دال مکھنی', 'Daal & beans', '1 bowl', 200, 282, 11, 28, 14, 7, 2, 550),
('pk-chanay-cholay', 'Chanay (cholay)', 'چنے', 'Daal & beans', '1 bowl', 200, 289, 12, 40, 9, 10, 4, 600),
('pk-lobia', 'Lobia', 'لوبیا', 'Daal & beans', '1 bowl', 200, 256, 12, 34, 8, 9, 3, 500),
('pk-rajma', 'Rajma', 'راجما', 'Daal & beans', '1 bowl', 200, 259, 13, 36, 7, 10, 3, 500),
('pk-haleem', 'Haleem', 'حلیم', 'Daal & beans', '1 bowl', 250, 352, 22, 30, 16, 6, 2, 800),
('pk-boiled-chickpeas', 'Boiled chickpeas', 'ابلے چنے', 'Daal & beans', '1 cup', 160, 272, 14, 45, 4, 12, 8, 10),
('pk-chicken-karahi', 'Chicken karahi', 'چکن کڑاہی', 'Chicken dishes', '1 bowl', 200, 342, 28, 8, 22, 2, 3, 800),
('pk-chicken-white-karahi', 'Chicken white karahi', 'سفید کڑاہی', 'Chicken dishes', '1 bowl', 200, 384, 27, 6, 28, 1, 2, 750),
('pk-chicken-handi', 'Chicken handi', 'چکن ہانڈی', 'Chicken dishes', '1 bowl', 200, 370, 26, 8, 26, 2, 3, 800),
('pk-chicken-qorma', 'Chicken qorma', 'چکن قورمہ', 'Chicken dishes', '1 bowl', 200, 360, 26, 10, 24, 2, 3, 800),
('pk-chicken-jalfrezi', 'Chicken jalfrezi', 'چکن جلفریزی', 'Chicken dishes', '1 bowl', 200, 288, 26, 10, 16, 3, 4, 750),
('pk-chicken-tikka-masala', 'Chicken tikka masala', 'چکن تکہ مصالحہ', 'Chicken dishes', '1 bowl', 200, 324, 26, 10, 20, 2, 4, 800),
('pk-butter-chicken', 'Butter chicken', 'بٹر چکن', 'Chicken dishes', '1 bowl', 200, 370, 24, 10, 26, 2, 5, 800),
('pk-chicken-salan-shorba', 'Chicken salan (shorba)', 'چکن سالن', 'Chicken dishes', '1 bowl', 250, 246, 22, 8, 14, 2, 3, 750),
('pk-aloo-chicken', 'Aloo chicken', 'آلو چکن', 'Chicken dishes', '1 bowl', 250, 278, 20, 18, 14, 3, 3, 750),
('pk-grilled-chicken-breast', 'Grilled chicken breast', 'گرلڈ چکن بریسٹ', 'Chicken dishes', '1 breast', 150, 229, 46, 0, 5, 0, 0, 110),
('pk-chicken-breast-boiled-grilled', 'Chicken breast (boiled / grilled)', 'چکن بریسٹ', 'Chicken dishes', '100 g', 100, 156, 31, 0, 3.6, 0, 0, 75),
('pk-beef-nihari', 'Beef nihari', 'نہاری', 'Beef, mutton & fish', '1 bowl', 250, 430, 30, 10, 30, 1, 2, 1000),
('pk-beef-qorma', 'Beef qorma', 'بیف قورمہ', 'Beef, mutton & fish', '1 bowl', 200, 396, 28, 8, 28, 1, 3, 800),
('pk-mutton-karahi', 'Mutton karahi', 'مٹن کڑاہی', 'Beef, mutton & fish', '1 bowl', 200, 388, 26, 8, 28, 2, 3, 800),
('pk-mutton-qorma', 'Mutton qorma', 'مٹن قورمہ', 'Beef, mutton & fish', '1 bowl', 200, 410, 26, 9, 30, 1, 3, 800),
('pk-paya', 'Paya', 'پائے', 'Beef, mutton & fish', '1 bowl', 250, 338, 20, 6, 26, 1, 1, 900),
('pk-keema-beef-mince', 'Keema (beef mince)', 'قیمہ', 'Beef, mutton & fish', '1 bowl', 200, 334, 26, 8, 22, 2, 3, 700),
('pk-aloo-keema', 'Aloo keema', 'آلو قیمہ', 'Beef, mutton & fish', '1 bowl', 200, 314, 20, 18, 18, 3, 3, 700),
('pk-matar-keema', 'Matar keema', 'مٹر قیمہ', 'Beef, mutton & fish', '1 bowl', 200, 306, 22, 14, 18, 4, 4, 700),
('pk-kofta-curry', 'Kofta curry', 'کوفتے', 'Beef, mutton & fish', '4 koftay with gravy', 220, 378, 24, 12, 26, 2, 3, 850),
('pk-daal-gosht', 'Daal gosht', 'دال گوشت', 'Beef, mutton & fish', '1 bowl', 250, 346, 22, 24, 18, 6, 2, 750),
('pk-palak-gosht', 'Palak gosht', 'پالک گوشت', 'Beef, mutton & fish', '1 bowl', 200, 326, 24, 8, 22, 3, 2, 700),
('pk-karela-gosht', 'Karela gosht', 'کریلا گوشت', 'Beef, mutton & fish', '1 bowl', 200, 326, 22, 10, 22, 3, 3, 700),
('pk-namkeen-gosht-shinwari', 'Namkeen gosht (Shinwari)', 'نمکین گوشت', 'Beef, mutton & fish', '1 bowl', 200, 362, 30, 2, 26, 0, 0, 900),
('pk-beef-steak-lean-cooked', 'Beef steak (lean, cooked)', 'بیف اسٹیک', 'Beef, mutton & fish', '100 g', 100, 202, 28, 0, 10, 0, 0, 60),
('pk-fish-curry', 'Fish curry', 'مچھلی کا سالن', 'Beef, mutton & fish', '1 bowl', 200, 254, 24, 8, 14, 1, 2, 700),
('pk-fried-fish-lahori', 'Fried fish (Lahori)', 'فرائیڈ فش', 'Beef, mutton & fish', '1 serving', 150, 322, 26, 14, 18, 1, 1, 650),
('pk-grilled-fish', 'Grilled fish', 'گرلڈ فش', 'Beef, mutton & fish', '1 serving', 150, 200, 32, 0, 8, 0, 0, 200),
('pk-prawns-masala', 'Prawns masala', 'جھینگا مصالحہ', 'Beef, mutton & fish', '1 bowl', 200, 244, 26, 8, 12, 1, 2, 800),
('pk-tuna-canned-in-water', 'Tuna (canned in water)', 'ٹونا', 'Beef, mutton & fish', '100 g', 100, 109, 25, 0, 1, 0, 0, 300),
('pk-aloo-sabzi-bhujia', 'Aloo sabzi / bhujia', 'آلو کی سبزی', 'Vegetables', '1 bowl', 150, 205, 3, 28, 9, 3, 2, 400),
('pk-aloo-gobi', 'Aloo gobi', 'آلو گوبھی', 'Vegetables', '1 bowl', 150, 178, 4, 18, 10, 4, 3, 400),
('pk-aloo-matar', 'Aloo matar', 'آلو مٹر', 'Vegetables', '1 bowl', 150, 189, 5, 22, 9, 5, 3, 400),
('pk-bhindi-masala', 'Bhindi masala', 'بھنڈی', 'Vegetables', '1 bowl', 150, 168, 3, 12, 12, 4, 3, 350),
('pk-karela-fry', 'Karela fry', 'کریلے', 'Vegetables', '1 bowl', 150, 160, 3, 10, 12, 4, 3, 350),
('pk-sarson-ka-saag', 'Sarson ka saag', 'ساگ', 'Vegetables', '1 bowl', 200, 198, 6, 12, 14, 6, 2, 450),
('pk-palak-paneer', 'Palak paneer', 'پالک پنیر', 'Vegetables', '1 bowl', 200, 294, 14, 10, 22, 3, 3, 550),
('pk-mixed-vegetables', 'Mixed vegetables', 'مکس سبزی', 'Vegetables', '1 bowl', 150, 170, 4, 16, 10, 5, 4, 400),
('pk-baingan-bharta', 'Baingan bharta', 'بینگن کا بھرتا', 'Vegetables', '1 bowl', 150, 167, 3, 14, 11, 6, 6, 350),
('pk-lauki-tinda', 'Lauki / tinda', 'لوکی / ٹنڈا', 'Vegetables', '1 bowl', 150, 120, 2, 10, 8, 3, 3, 300),
('pk-shimla-mirch-aloo', 'Shimla mirch aloo', 'شملہ مرچ آلو', 'Vegetables', '1 bowl', 150, 165, 3, 18, 9, 3, 3, 350),
('pk-arvi', 'Arvi', 'اروی', 'Vegetables', '1 bowl', 150, 188, 3, 26, 8, 4, 1, 350),
('pk-kadhi-pakora', 'Kadhi pakora', 'کڑھی پکوڑا', 'Vegetables', '1 bowl', 250, 246, 8, 22, 14, 2, 4, 700),
('pk-green-salad', 'Green salad', 'سلاد', 'Vegetables', '1 bowl', 150, 43, 2, 8, 0.3, 3, 4, 20),
('pk-kachumber-salad', 'Kachumber salad', 'کچومر', 'Vegetables', '1 bowl', 150, 37, 1.5, 7, 0.3, 2, 4, 150),
('pk-boiled-potato', 'Boiled potato', 'ابلا آلو', 'Vegetables', '1 medium', 150, 133, 2.9, 30, 0.2, 2.7, 1.3, 10),
('pk-sweet-potato-shakarkandi', 'Sweet potato (shakarkandi)', 'شکرقندی', 'Vegetables', '1 medium', 150, 135, 2.3, 31, 0.2, 4, 10, 60),
('pk-corn-on-the-cob-bhutta', 'Corn on the cob (bhutta)', 'بھٹہ', 'Vegetables', '1 cob', 100, 138, 4, 27, 1.5, 3, 5, 15),
('pk-chicken-tikka', 'Chicken tikka', 'چکن تکہ', 'BBQ & kebabs', '1 leg piece', 120, 222, 30, 3, 10, 0.5, 1, 600),
('pk-chicken-boti', 'Chicken boti', 'چکن بوٹی', 'BBQ & kebabs', '8 pieces', 150, 250, 36, 4, 10, 0.5, 1, 650),
('pk-malai-boti', 'Malai boti', 'ملائی بوٹی', 'BBQ & kebabs', '8 pieces', 150, 288, 32, 4, 16, 0, 2, 600),
('pk-tandoori-chicken', 'Tandoori chicken', 'تندوری چکن', 'BBQ & kebabs', '1 quarter', 150, 294, 38, 4, 14, 0.5, 1, 700),
('pk-seekh-kebab-beef', 'Seekh kebab (beef)', 'سیخ کباب', 'BBQ & kebabs', '1 kebab', 50, 121, 8, 2, 9, 0.3, 0.3, 250),
('pk-chicken-seekh-kebab', 'Chicken seekh kebab', 'چکن سیخ کباب', 'BBQ & kebabs', '1 kebab', 50, 89, 9, 2, 5, 0.3, 0.3, 230),
('pk-chapli-kebab', 'Chapli kebab', 'چپلی کباب', 'BBQ & kebabs', '1 kebab', 100, 254, 17, 6, 18, 1, 1, 450),
('pk-shami-kebab', 'Shami kebab', 'شامی کباب', 'BBQ & kebabs', '1 kebab', 50, 119, 7, 7, 7, 1.5, 0.5, 200),
('pk-reshmi-kebab', 'Reshmi kebab', 'ریشمی کباب', 'BBQ & kebabs', '1 kebab', 60, 120, 10, 2, 8, 0, 1, 250),
('pk-tikka-boti-beef', 'Tikka boti (beef)', 'بیف تکہ بوٹی', 'BBQ & kebabs', '8 pieces', 150, 274, 34, 3, 14, 0.5, 1, 650),
('pk-mutton-chops', 'Mutton chops', 'مٹن چانپ', 'BBQ & kebabs', '2 chops', 120, 324, 26, 1, 24, 0, 0, 350),
('pk-chicken-broast', 'Chicken broast', 'چکن بروسٹ', 'BBQ & kebabs', '1 quarter', 220, 486, 34, 20, 30, 1, 1, 1100),
('pk-zinger-burger', 'Zinger burger', 'زنگر برگر', 'Fast food', '1 burger', 230, 556, 26, 50, 28, 2, 6, 1200),
('pk-beef-burger', 'Beef burger', 'بیف برگر', 'Fast food', '1 burger', 200, 454, 24, 40, 22, 2, 7, 900),
('pk-chicken-shawarma', 'Chicken shawarma', 'شوارما', 'Fast food', '1 shawarma', 200, 420, 24, 45, 16, 2, 4, 900),
('pk-pizza-medium-slice', 'Pizza (medium slice)', 'پیزا', 'Fast food', '1 slice', 110, 279, 12, 33, 11, 2, 4, 640),
('pk-french-fries', 'French fries', 'فرنچ فرائز', 'Fast food', '1 medium', 117, 361, 4, 48, 17, 4, 0.3, 280),
('pk-loaded-fries', 'Loaded fries', 'لوڈڈ فرائز', 'Fast food', '1 serving', 250, 546, 14, 55, 30, 4, 3, 900),
('pk-club-sandwich', 'Club sandwich', 'کلب سینڈوچ', 'Fast food', '1 sandwich', 220, 436, 24, 40, 20, 2, 5, 1000),
('pk-bun-kebab', 'Bun kebab', 'بن کباب', 'Fast food', '1 bun kebab', 180, 334, 14, 38, 14, 2, 5, 700),
('pk-chicken-roll-paratha', 'Chicken roll paratha', 'چکن رول', 'Fast food', '1 roll', 220, 478, 22, 48, 22, 2, 3, 900),
('pk-chicken-nuggets', 'Chicken nuggets', 'نگٹس', 'Fast food', '6 pieces', 100, 286, 15, 16, 18, 1, 0, 500),
('pk-pasta-white-sauce', 'Pasta (white sauce)', 'پاستا', 'Fast food', '1 plate', 300, 528, 18, 60, 24, 3, 5, 900),
('pk-chow-mein', 'Chow mein', 'چاؤمین', 'Fast food', '1 plate', 300, 430, 16, 60, 14, 3, 4, 1200),
('pk-samosa-aloo', 'Samosa (aloo)', 'سموسہ', 'Street food & snacks', '1 samosa', 60, 173, 3, 20, 9, 2, 1, 250),
('pk-chicken-samosa', 'Chicken samosa', 'چکن سموسہ', 'Street food & snacks', '1 samosa', 50, 148, 5, 14, 8, 1, 0.5, 220),
('pk-pakoray', 'Pakoray', 'پکوڑے', 'Street food & snacks', '5 pieces', 75, 200, 5, 18, 12, 2, 1, 300),
('pk-spring-roll', 'Spring roll', 'اسپرنگ رول', 'Street food & snacks', '1 roll', 50, 123, 3, 12, 7, 1, 1, 200),
('pk-chana-chaat', 'Chana chaat', 'چنا چاٹ', 'Street food & snacks', '1 plate', 200, 237, 10, 38, 5, 9, 8, 500),
('pk-fruit-chaat', 'Fruit chaat', 'فروٹ چاٹ', 'Street food & snacks', '1 bowl', 200, 178, 1.5, 42, 0.5, 4, 32, 150),
('pk-dahi-bhallay', 'Dahi bhallay', 'دہی بھلے', 'Street food & snacks', '1 plate', 200, 252, 9, 36, 8, 4, 10, 500),
('pk-gol-gappay', 'Gol gappay', 'گول گپے', 'Street food & snacks', '6 pieces', 120, 208, 4, 30, 8, 2, 4, 400),
('pk-papri-chaat', 'Papri chaat', 'پاپڑی چاٹ', 'Street food & snacks', '1 plate', 200, 300, 8, 40, 12, 3, 8, 550),
('pk-halwa-puri-full-plate', 'Halwa puri (full plate)', 'حلوہ پوری', 'Street food & snacks', '2 puri + halwa + cholay', 400, 944, 18, 110, 48, 9, 30, 900),
('pk-nimko', 'Nimko', 'نمکو', 'Street food & snacks', '1 handful', 30, 170, 5, 15, 10, 2, 1, 250),
('pk-chips-crisps', 'Chips (crisps)', 'چپس', 'Street food & snacks', '1 small pack', 30, 162, 2, 16, 10, 1, 0.3, 170),
('pk-biscuits-plain', 'Biscuits (plain)', 'بسکٹ', 'Street food & snacks', '4 biscuits', 30, 132, 2, 22, 4, 0.5, 7, 100),
('pk-cake-rusk', 'Cake rusk', 'کیک رس', 'Street food & snacks', '2 pieces', 40, 179, 3, 26, 7, 0.5, 10, 90),
('pk-gulab-jamun', 'Gulab jamun', 'گلاب جامن', 'Sweets & desserts', '1 piece', 40, 150, 2, 22, 6, 0, 18, 20),
('pk-jalebi', 'Jalebi', 'جلیبی', 'Sweets & desserts', '100 g', 100, 383, 2, 60, 15, 0.5, 45, 30),
('pk-rasmalai', 'Rasmalai', 'رس ملائی', 'Sweets & desserts', '1 piece', 80, 163, 5, 20, 7, 0, 18, 40),
('pk-kheer', 'Kheer', 'کھیر', 'Sweets & desserts', '1 bowl', 150, 215, 6, 32, 7, 0.5, 22, 80),
('pk-firni', 'Firni', 'فیرنی', 'Sweets & desserts', '1 bowl', 120, 165, 4, 26, 5, 0.3, 18, 60),
('pk-gajar-halwa', 'Gajar halwa', 'گاجر کا حلوہ', 'Sweets & desserts', '1 bowl', 120, 282, 5, 34, 14, 2, 28, 70),
('pk-suji-halwa', 'Suji halwa', 'سوجی کا حلوہ', 'Sweets & desserts', '1 serving', 100, 298, 3, 40, 14, 1, 22, 20),
('pk-barfi', 'Barfi', 'برفی', 'Sweets & desserts', '1 piece', 30, 125, 3, 17, 5, 0, 15, 20),
('pk-laddu', 'Laddu', 'لڈو', 'Sweets & desserts', '1 laddu', 40, 176, 2, 24, 8, 0.5, 18, 15),
('pk-sheer-khurma', 'Sheer khurma', 'شیر خرمہ', 'Sweets & desserts', '1 bowl', 200, 322, 9, 40, 14, 1, 30, 100),
('pk-falooda', 'Falooda', 'فالودہ', 'Sweets & desserts', '1 glass', 300, 400, 8, 65, 12, 1, 50, 120),
('pk-kulfi', 'Kulfi', 'قلفی', 'Sweets & desserts', '1 kulfi', 70, 168, 4, 20, 8, 0, 17, 50),
('pk-ice-cream', 'Ice cream', 'آئس کریم', 'Sweets & desserts', '1 scoop', 65, 137, 2.5, 16, 7, 0.5, 14, 50),
('pk-custard', 'Custard', 'کسٹرڈ', 'Sweets & desserts', '1 bowl', 150, 161, 5, 24, 5, 0, 18, 90),
('pk-nan-khatai', 'Nan khatai', 'نان خطائی', 'Sweets & desserts', '1 piece', 25, 125, 1.5, 14, 7, 0.3, 6, 30),
('pk-chocolate-bar-small', 'Chocolate bar (small)', 'چاکلیٹ', 'Sweets & desserts', '1 bar', 40, 216, 3, 24, 12, 1, 22, 30),
('pk-boiled-egg', 'Boiled egg', 'ابلا انڈا', 'Eggs & dairy', '1 egg', 50, 75, 6.3, 0.6, 5.3, 0, 0.6, 62),
('pk-fried-egg', 'Fried egg', 'فرائی انڈا', 'Eggs & dairy', '1 egg', 50, 95, 6.3, 0.6, 7.5, 0, 0.4, 95),
('pk-egg-white', 'Egg white', 'انڈے کی سفیدی', 'Eggs & dairy', '1 egg white', 33, 15, 3.6, 0.2, 0, 0, 0.2, 55),
('pk-omelette-2-eggs', 'Omelette (2 eggs)', 'آملیٹ', 'Eggs & dairy', '2-egg omelette', 120, 199, 13, 3, 15, 0.5, 1.5, 350),
('pk-anda-bhurji', 'Anda bhurji', 'انڈا بھرجی', 'Eggs & dairy', '2 eggs', 130, 212, 13, 4, 16, 1, 2, 350),
('pk-milk-full-cream', 'Milk (full cream)', 'دودھ', 'Eggs & dairy', '1 glass (250 ml)', 250, 156, 8, 12, 8.5, 0, 12, 105),
('pk-milk-skimmed-low-fat', 'Milk (skimmed / low fat)', 'کم چکنائی دودھ', 'Eggs & dairy', '1 glass (250 ml)', 250, 88, 8.5, 12.5, 0.5, 0, 12.5, 105),
('pk-dahi-yogurt', 'Dahi (yogurt)', 'دہی', 'Eggs & dairy', '1 cup', 200, 127, 7, 9, 7, 0, 9, 90),
('pk-greek-yogurt', 'Greek yogurt', 'گریک یوگرٹ', 'Eggs & dairy', '150 g', 150, 89, 15, 6, 0.6, 0, 5, 55),
('pk-raita', 'Raita', 'رائتہ', 'Eggs & dairy', '1 bowl', 150, 97, 5, 8, 5, 0.5, 6, 250),
('pk-paneer', 'Paneer', 'پنیر', 'Eggs & dairy', '100 g', 100, 264, 18, 3, 20, 0, 2, 20),
('pk-cheese-slice', 'Cheese slice', 'چیز سلائس', 'Eggs & dairy', '1 slice', 20, 70, 4, 1, 5.5, 0, 0.5, 250),
('pk-oats-porridge-with-milk', 'Oats porridge with milk', 'دلیہ', 'Eggs & dairy', '1 bowl', 240, 277, 13, 36, 9, 4, 10, 120),
('pk-cornflakes-with-milk', 'Cornflakes with milk', 'کارن فلیکس', 'Eggs & dairy', '1 bowl', 230, 217, 8, 35, 5, 1, 13, 300),
('pk-doodh-patti-chai-with-sugar', 'Doodh patti chai (with sugar)', 'دودھ پتی چائے', 'Drinks', '1 cup', 200, 100, 3, 14, 3.5, 0, 13, 50),
('pk-chai-no-sugar', 'Chai (no sugar)', 'چائے بغیر چینی', 'Drinks', '1 cup', 200, 68, 3, 6, 3.5, 0, 6, 50),
('pk-green-tea-qehwa', 'Green tea / qehwa', 'سبز چائے / قہوہ', 'Drinks', '1 cup', 240, 2, 0, 0.5, 0, 0, 0, 2),
('pk-coffee-with-milk-sugar', 'Coffee with milk & sugar', 'کافی', 'Drinks', '1 cup', 200, 87, 3, 12, 3, 0, 11, 50),
('pk-black-coffee', 'Black coffee', 'بلیک کافی', 'Drinks', '1 cup', 240, 1, 0.3, 0, 0, 0, 0, 5),
('pk-lassi-sweet', 'Lassi (sweet)', 'میٹھی لسی', 'Drinks', '1 glass', 300, 268, 9, 40, 8, 0, 36, 130),
('pk-lassi-salty', 'Lassi (salty)', 'نمکین لسی', 'Drinks', '1 glass', 300, 156, 9, 12, 8, 0, 12, 450),
('pk-soft-drink-regular', 'Soft drink (regular)', 'کولڈ ڈرنک', 'Drinks', '1 can (330 ml)', 330, 140, 0, 35, 0, 0, 35, 15),
('pk-soft-drink-diet', 'Soft drink (diet)', 'ڈائٹ ڈرنک', 'Drinks', '1 can (330 ml)', 330, 1, 0, 0.3, 0, 0, 0, 40),
('pk-orange-juice-fresh', 'Orange juice (fresh)', 'مالٹے کا جوس', 'Drinks', '1 glass (250 ml)', 250, 115, 1.7, 26, 0.5, 0.5, 21, 2),
('pk-mango-shake', 'Mango shake', 'مینگو شیک', 'Drinks', '1 glass', 300, 324, 8, 55, 8, 2, 48, 120),
('pk-banana-shake', 'Banana shake', 'کیلے کا شیک', 'Drinks', '1 glass', 300, 308, 9, 50, 8, 3, 38, 120),
('pk-sugarcane-juice', 'Sugarcane juice', 'گنے کا رس', 'Drinks', '1 glass (250 ml)', 250, 200, 0, 50, 0, 0, 48, 20),
('pk-rooh-afza-with-milk', 'Rooh Afza with milk', 'روح افزا دودھ', 'Drinks', '1 glass', 250, 244, 8, 35, 8, 0, 33, 105),
('pk-sharbat-rooh-afza-in-water', 'Sharbat (Rooh Afza in water)', 'شربت', 'Drinks', '1 glass', 250, 100, 0, 25, 0, 0, 25, 10),
('pk-coconut-water', 'Coconut water', 'ناریل پانی', 'Drinks', '1 glass (250 ml)', 250, 47, 1.7, 9, 0.5, 2.5, 6, 250),
('pk-banana', 'Banana', 'کیلا', 'Fruits', '1 medium', 118, 117, 1.3, 27, 0.4, 3, 14, 1),
('pk-apple', 'Apple', 'سیب', 'Fruits', '1 medium', 180, 105, 0.5, 25, 0.3, 4.4, 19, 2),
('pk-mango', 'Mango', 'آم', 'Fruits', '1 medium', 200, 134, 1.6, 30, 0.8, 3.2, 27, 2),
('pk-kinnow-orange', 'Kinnow / orange', 'کینو / مالٹا', 'Fruits', '1 fruit', 130, 67, 1.2, 15, 0.2, 2.5, 12, 0),
('pk-guava-amrood', 'Guava (amrood)', 'امرود', 'Fruits', '1 fruit', 100, 75, 2.6, 14, 1, 5.4, 9, 2),
('pk-dates-khajoor', 'Dates (khajoor)', 'کھجور', 'Fruits', '3 dates', 24, 74, 0.6, 18, 0, 1.6, 16, 0),
('pk-watermelon', 'Watermelon', 'تربوز', 'Fruits', '1 cup', 150, 51, 0.9, 11.5, 0.2, 0.6, 9.4, 2),
('pk-melon-kharbooza', 'Melon (kharbooza)', 'خربوزہ', 'Fruits', '1 cup', 160, 60, 1.3, 13, 0.3, 1.4, 12, 25),
('pk-grapes', 'Grapes', 'انگور', 'Fruits', '1 cup', 150, 115, 1, 27, 0.3, 1.4, 23, 3),
('pk-pomegranate-anar', 'Pomegranate (anar)', 'انار', 'Fruits', '1/2 fruit', 140, 128, 2.3, 26, 1.6, 5.6, 19, 4),
('pk-papaya', 'Papaya', 'پپیتا', 'Fruits', '1 cup', 145, 70, 0.7, 16, 0.4, 2.5, 11, 12),
('pk-strawberries', 'Strawberries', 'اسٹرابیری', 'Fruits', '1 cup', 150, 54, 1, 11.5, 0.5, 3, 7, 2),
('pk-peach-aaru', 'Peach (aaru)', 'آڑو', 'Fruits', '1 fruit', 150, 65, 1.4, 14, 0.4, 2.3, 12, 0),
('pk-chikoo', 'Chikoo', 'چیکو', 'Fruits', '1 fruit', 100, 92, 0.4, 20, 1.1, 5.3, 14, 12),
('pk-almonds-badam', 'Almonds (badam)', 'بادام', 'Nuts & seeds', '10 almonds', 12, 74, 2.5, 2.6, 6, 1.5, 0.5, 0),
('pk-walnuts-akhrot', 'Walnuts (akhrot)', 'اخروٹ', 'Nuts & seeds', '5 halves', 10, 70, 1.5, 1.4, 6.5, 0.7, 0.3, 0),
('pk-peanuts-mong-phali', 'Peanuts (mong phali)', 'مونگ پھلی', 'Nuts & seeds', '1 handful', 30, 180, 7.5, 4.8, 14.5, 2.5, 1.2, 5),
('pk-peanut-butter', 'Peanut butter', 'پینٹ بٹر', 'Nuts & seeds', '1 tablespoon', 16, 101, 4, 3.2, 8, 1, 1.5, 70),
('pk-pistachios-pista', 'Pistachios (pista)', 'پستہ', 'Nuts & seeds', '20 pistachios', 16, 95, 3.2, 4.4, 7.2, 1.6, 1.2, 0),
('pk-cashews-kaju', 'Cashews (kaju)', 'کاجو', 'Nuts & seeds', '10 cashews', 16, 94, 2.9, 4.8, 7, 0.5, 1, 2),
('pk-raisins-kishmish', 'Raisins (kishmish)', 'کشمش', 'Nuts & seeds', '1 tablespoon', 10, 33, 0.3, 8, 0, 0.4, 6, 1),
('pk-chia-seeds', 'Chia seeds', 'چیا سیڈز', 'Nuts & seeds', '1 tablespoon', 12, 61, 2, 5, 3.7, 4, 0, 2),
('pk-whey-protein-in-water', 'Whey protein (in water)', 'وے پروٹین', 'Gym & protein', '1 scoop (30 g)', 30, 122, 24, 3, 1.5, 0, 2, 100),
('pk-whey-protein-with-milk', 'Whey protein with milk', 'وے پروٹین دودھ کے ساتھ', 'Gym & protein', '1 scoop + 250 ml milk', 280, 278, 32, 15, 10, 0, 14, 200),
('pk-mass-gainer', 'Mass gainer', 'ماس گینر', 'Gym & protein', '1 scoop (75 g)', 75, 298, 15, 55, 2, 1, 10, 150),
('pk-oats-dry', 'Oats (dry)', 'جو', 'Gym & protein', '40 g', 40, 153, 5, 27, 2.8, 4, 0.4, 2),
('pk-protein-bar', 'Protein bar', 'پروٹین بار', 'Gym & protein', '1 bar', 60, 231, 20, 22, 7, 3, 5, 150),
('pk-cooking-oil', 'Cooking oil', 'تیل', 'Oils, spreads & extras', '1 tablespoon', 14, 126, 0, 0, 14, 0, 0, 0),
('pk-ghee', 'Ghee', 'گھی', 'Oils, spreads & extras', '1 tablespoon', 14, 126, 0, 0, 14, 0, 0, 0),
('pk-butter', 'Butter', 'مکھن', 'Oils, spreads & extras', '1 tablespoon', 14, 104, 0.1, 0, 11.5, 0, 0, 90),
('pk-cream-malai', 'Cream (malai)', 'ملائی', 'Oils, spreads & extras', '1 tablespoon', 15, 52, 0.3, 0.4, 5.5, 0, 0.4, 5),
('pk-sugar', 'Sugar', 'چینی', 'Oils, spreads & extras', '1 teaspoon', 4, 16, 0, 4, 0, 0, 4, 0),
('pk-honey', 'Honey', 'شہد', 'Oils, spreads & extras', '1 tablespoon', 21, 68, 0, 17, 0, 0, 17, 1),
('pk-jam', 'Jam', 'جام', 'Oils, spreads & extras', '1 tablespoon', 20, 52, 0, 13, 0, 0.2, 10, 6),
('pk-ketchup', 'Ketchup', 'کیچپ', 'Oils, spreads & extras', '1 tablespoon', 17, 21, 0.2, 5, 0, 0, 4, 150),
('pk-mayonnaise', 'Mayonnaise', 'میونیز', 'Oils, spreads & extras', '1 tablespoon', 14, 91, 0.1, 0.1, 10, 0, 0.1, 90),
('pk-imli-chutney', 'Imli chutney', 'املی کی چٹنی', 'Oils, spreads & extras', '1 tablespoon', 20, 36, 0.1, 9, 0, 0.3, 8, 60),
('pk-green-chutney', 'Green chutney', 'ہری چٹنی', 'Oils, spreads & extras', '1 tablespoon', 15, 9, 0.4, 1.5, 0.2, 0.5, 0.5, 100),
('pk-achar-pickle', 'Achar (pickle)', 'اچار', 'Oils, spreads & extras', '1 tablespoon', 15, 50, 0.2, 1, 5, 0.5, 0.2, 400)
on conflict (code) do update set name = excluded.name, name_ur = excluded.name_ur, category = excluded.category, serving = excluded.serving,
  grams = excluded.grams, kcal = excluded.kcal, protein = excluded.protein, carbs = excluded.carbs, fat = excluded.fat,
  fiber = excluded.fiber, sugar = excluded.sugar, sodium_mg = excluded.sodium_mg, active = true;

notify pgrst, 'reload schema';
