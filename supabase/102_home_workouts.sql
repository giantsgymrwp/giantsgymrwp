-- 102: Home workouts (part of Giants Plus and of every online package)
--   • New home exercises with key points, an easier and a harder version; and the same added to the ones we already had.
--   • Ready-made home programs, with a section of their own for ladies. The two 15-minute ones are free to try.
--   • Nobody sees a program until the administrator (medical supervisor) approves it in Workout Plans → Home programs.
--   • Finished home workouts are saved; the trainer and the medical supervisor can see them.
--   • The public website can show the approved ladies programs (names and descriptions only).
-- Run after 101. Safe to run more than once: programs you changed or approved are left as they are.
do $$ begin if to_regprocedure('public.online_state(uuid)') is null then raise exception 'Run 101_online_clients.sql first, then this file.'; end if; end $$;

-- ---------- Exercises ----------
alter table public.exercises add column if not exists easier text;
alter table public.exercises add column if not exists harder text;
insert into public.exercises as e (gym_id, name, muscle_group, equipment, category, level, tags, cues, easier, harder, load_type)
select null, v.n, v.m, v.e, v.c, 'beginner', v.t, v.k, v.ea, v.ha, case when v.c = 'cardio' or v.e = 'Dumbbells' then null else 'body' end from (values
  ('Bodyweight squat', 'Quads', 'Bodyweight', 'strength', array['home']::text[], array['Feet shoulder width, toes slightly out','Sit back and down, chest up','Push the floor away through your whole foot']::text[], 'Hold a door frame or table and go halfway down', 'Pause for 3 seconds at the bottom'),
  ('Chair squat', 'Quads', 'Chair', 'strength', array['home']::text[], array['Chair against a wall','Lower slowly until you touch the seat','Lean forward a little and stand up without using your hands']::text[], 'Use your hands on your thighs, or a higher seat', 'Take 4 seconds to sit down'),
  ('Reverse lunge', 'Quads', 'Bodyweight', 'strength', array['home']::text[], array['Step one foot back and lower gently','Front heel stays down','Push through the front foot to stand']::text[], 'Hold a wall and make a smaller step', 'Hold water bottles or a backpack'),
  ('Split squat', 'Quads', 'Bodyweight', 'strength', array['home']::text[], array['One foot in front, one behind, stay in that position','Lower straight down','Keep your body tall']::text[], 'Hold a wall and go halfway down', 'Lower for 4 seconds each time'),
  ('Wall sit', 'Quads', 'Bodyweight', 'strength', array['home']::text[], array['Back flat on the wall','Slide down as far as is comfortable','Keep breathing, never hold your breath']::text[], 'Stay higher on the wall', 'Slide lower, thighs level with the floor'),
  ('Single-leg glute bridge', 'Glutes', 'Bodyweight', 'strength', array['home']::text[], array['Lie on your back, one foot down, other leg lifted','Push through the heel and lift your hips','Keep both hips level']::text[], 'Do it with both feet on the floor', 'Hold the top for 3 seconds'),
  ('Bodyweight calf raise', 'Calves', 'Bodyweight', 'strength', array['home']::text[], array['Hold a wall for balance','Rise as high as you can','Lower slowly']::text[], 'Use both hands on the wall', 'One leg at a time'),
  ('Side-lying leg raise', 'Glutes', 'Bodyweight', 'strength', array['home']::text[], array['Lie on your side in a straight line','Lift the top leg with the toes facing forward','Lower slowly, do not swing']::text[], 'Bend the bottom knee and lift less', 'Hold the top for 3 seconds'),
  ('Donkey kick', 'Glutes', 'Bodyweight', 'strength', array['home']::text[], array['On hands and knees, back flat','Push one heel up to the ceiling, knee bent','Do not let your lower back sag']::text[], 'Lift less, and rest on your forearms', 'Hold the top for 3 seconds'),
  ('Fire hydrant', 'Glutes', 'Bodyweight', 'strength', array['home']::text[], array['On hands and knees, back flat','Lift one bent knee out to the side','Keep your weight even on both hands']::text[], 'Lift only as far as you can without leaning', 'Hold the top for 3 seconds'),
  ('Hip hinge', 'Hamstrings', 'Bodyweight', 'strength', array['home']::text[], array['Soft knees, hands on hips','Push your hips back with a flat back','Squeeze your glutes to stand tall']::text[], 'Stand a foot from a wall and touch it with your hips', 'Hold a backpack close to your body'),
  ('Wall push-up', 'Chest', 'Bodyweight', 'strength', array['home']::text[], array['Hands on the wall at chest height','Body in one straight line','Bring your chest to the wall, then push away']::text[], 'Stand closer to the wall', 'Step further back'),
  ('Table push-up', 'Chest', 'Table', 'strength', array['home']::text[], array['Use a heavy table or counter that cannot slide','Body straight from head to heels','Lower your chest to the edge, elbows not flared']::text[], 'Do it on a wall', 'Use a lower, solid surface'),
  ('Knee push-up', 'Chest', 'Bodyweight', 'strength', array['home']::text[], array['Knees down, body straight from head to knees','Hands slightly wider than shoulders','Lower with control, then push up']::text[], 'Do it on a table or wall', 'Lower for 4 seconds, or do full push-ups'),
  ('Pike push-up', 'Shoulders', 'Bodyweight', 'strength', array['home']::text[], array['Hips high, like an upside-down V','Bend your elbows and lower the top of your head towards the floor','Push back up']::text[], 'Do a table push-up instead', 'Put your feet on a low step'),
  ('Backpack row', 'Back', 'Backpack', 'strength', array['home']::text[], array['Fill a backpack with books or water bottles','Hinge at the hips with a flat back','Pull your elbows back to your pockets']::text[], 'Use a lighter bag and rest one hand on a chair', 'Hold the top for 2 seconds, or add weight'),
  ('Face-down Y raise', 'Back', 'Bodyweight', 'strength', array['home']::text[], array['Lie on your front, arms up in a Y','Lift your arms, thumbs up','Keep your neck long, eyes on the floor']::text[], 'Do one arm at a time', 'Hold the top for 3 seconds'),
  ('Superman hold', 'Lower back', 'Bodyweight', 'core', array['home']::text[], array['Lie on your front, arms forward','Lift arms and legs a little','Breathe, do not throw your head back']::text[], 'Lift one arm and the opposite leg', 'Hold for longer each time'),
  ('Heel taps', 'Core', 'Bodyweight', 'core', array['home']::text[], array['Lie on your back, knees bent','Lower back stays gently on the floor','Reach side to side to touch your heels']::text[], 'Keep your head on the floor', 'Slow down and hold each side'),
  ('Lying toe tap', 'Core', 'Bodyweight', 'core', array['home']::text[], array['Lie on your back, knees above your hips','Lower one foot to tap the floor','Lower back stays still']::text[], 'Keep one foot on the floor', 'Straighten the leg a little more'),
  ('Standing cross crunch', 'Core', 'Bodyweight', 'core', array['home']::text[], array['Stand tall, hands by your head','Bring one knee up towards the opposite elbow','Stand tall again before you change sides']::text[], 'Hold a wall and lift the knee lower', 'Slow it down and hold each side'),
  ('Slow mountain climber', 'Core', 'Bodyweight', 'core', array['home']::text[], array['Strong plank on your hands','Step one knee in, then change','Hips stay low and still']::text[], 'Put your hands on a table', 'Go faster, but keep your hips still'),
  ('Standing knee drive', 'Full body', 'Bodyweight', 'cardio', array['home']::text[], array['Lean slightly forward, arms up','Pull your arms down as one knee comes up','Same side first, then change']::text[], 'Slower, and lift the knee lower', 'Go faster'),
  ('March in place', 'Full body', 'Bodyweight', 'cardio', array['home']::text[], array['Stand tall','Lift your knees and swing your arms','Land softly']::text[], 'Small steps', 'Knees to hip height'),
  ('High knees', 'Full body', 'Bodyweight', 'cardio', array['home','impact']::text[], array['Run on the spot, knees up','Land softly on the front of your feet','Stand tall']::text[], 'March in place', 'Go faster'),
  ('Step jack', 'Full body', 'Bodyweight', 'cardio', array['home']::text[], array['Step one foot out as your arms go up','Step back in, change sides','No jumping']::text[], 'Arms only to shoulder height', 'Add a small squat with each step'),
  ('Squat jump', 'Quads', 'Bodyweight', 'cardio', array['home','impact']::text[], array['Squat halfway down','Jump up, land softly','Settle before the next one']::text[], 'Bodyweight squat without the jump', 'Jump higher'),
  ('Skater step', 'Glutes', 'Bodyweight', 'cardio', array['home']::text[], array['Take a wide step to the side','Other foot crosses behind','Stay low and change sides']::text[], 'Smaller steps', 'Go lower and faster'),
  ('Shadow boxing', 'Full body', 'Bodyweight', 'cardio', array['home']::text[], array['Soft knees, hands up by your face','Punch and turn your hips','Bring the hand straight back']::text[], 'Slower punches', 'Add a small squat after every 4 punches'),
  ('Band row', 'Back', 'Band', 'strength', array['home']::text[], array['Sit with legs forward, band round your feet','Sit tall and pull your elbows back','Let it go back slowly']::text[], 'Use a lighter band', 'Hold the end for 2 seconds'),
  ('Band squat', 'Quads', 'Band', 'strength', array['home']::text[], array['Stand on the band, hold it at your shoulders','Sit back and down','Push up against the band']::text[], 'Use a lighter band', 'Pause for 2 seconds at the bottom'),
  ('Band chest press', 'Chest', 'Band', 'strength', array['home']::text[], array['Band across your upper back, one end in each hand','Push forward until your arms are straight','Come back slowly']::text[], 'Use a lighter band', 'Take 3 seconds to come back'),
  ('Band overhead press', 'Shoulders', 'Band', 'strength', array['home']::text[], array['Stand on the band','Push up from your shoulders','Keep your ribs down, do not lean back']::text[], 'One arm at a time', 'Take 3 seconds to come down'),
  ('Band side step', 'Glutes', 'Band', 'strength', array['home']::text[], array['Short band above your knees','Small squat, step to the side','Keep the band tight']::text[], 'Stand taller', 'Put the band at your ankles'),
  ('Dumbbell floor press', 'Chest', 'Dumbbells', 'strength', array['home']::text[], array['Lie on the floor, knees bent','Lower until your upper arms touch the floor','Push up, then lower slowly']::text[], 'Use lighter weights', 'Pause for 2 seconds on the floor'),
  ('Standing dumbbell press', 'Shoulders', 'Dumbbells', 'strength', array['home']::text[], array['Feet hip width, stomach tight','Push up from your shoulders','Do not lean back']::text[], 'Sit on a chair, or one arm at a time', 'Take 3 seconds to come down'),
  ('Arm circles', 'Shoulders', 'Bodyweight', 'mobility', array['home']::text[], array['Arms out to the sides','Small circles, then bigger','Change direction halfway']::text[], 'Lower your arms a little', null),
  ('Hip circles', 'Hips', 'Bodyweight', 'mobility', array['home']::text[], array['Hands on hips, feet apart','Slow, wide circles','Change direction halfway']::text[], 'Smaller circles', null),
  ('Child''s pose', 'Spine', 'Bodyweight', 'mobility', array['home']::text[], array['Kneel and sit back towards your heels','Reach your arms forward','Breathe slowly']::text[], 'Put a pillow under your hips', null),
  ('Hamstring stretch', 'Hamstrings', 'Bodyweight', 'mobility', array['home']::text[], array['One heel forward, that knee almost straight','Lean from the hips with a flat back','Gentle stretch, no bouncing']::text[], 'Bend the knee more', null),
  ('Calf stretch', 'Calves', 'Bodyweight', 'mobility', array['home']::text[], array['Hands on a wall, one foot back','Back heel down, knee straight','Lean in gently']::text[], 'Bring the back foot closer', null),
  ('Doorway chest stretch', 'Chest', 'Bodyweight', 'mobility', array['home']::text[], array['Forearm on a door frame, elbow at shoulder height','Turn gently away','Stop if the shoulder hurts']::text[], 'Lower your elbow', null)
) v(n, m, e, c, t, k, ea, ha)
on conflict (lower(name)) where gym_id is null do update set easier = coalesce(e.easier, excluded.easier), harder = coalesce(e.harder, excluded.harder),
  cues = case when cardinality(e.cues) = 0 then excluded.cues else e.cues end;
update public.exercises e set easier = coalesce(e.easier, v.ea), harder = coalesce(e.harder, v.ha), cues = case when cardinality(e.cues) = 0 then v.k else e.cues end
from (values
  ('Glute bridge', array['Lie on your back, feet close to your hips','Push through your heels and lift','Squeeze at the top, do not arch your back']::text[], 'Lift halfway', 'One leg at a time'),
  ('Dead bug', array['Lower back stays on the floor','Reach the opposite arm and leg away','Breathe out as you reach']::text[], 'Move only the legs', 'Move slower and reach further'),
  ('Bird dog', array['Hands under shoulders, knees under hips','Reach the opposite arm and leg','Hold for 2 seconds, hips level']::text[], 'Move only the leg', 'Hold for 5 seconds'),
  ('Plank', array['Forearms down, body in one straight line','Squeeze your glutes and stomach','Keep breathing']::text[], 'Put your knees down, or forearms on a table', 'Lift one foot for a few seconds'),
  ('Side plank', array['Elbow under your shoulder','Lift your hips into a straight line','Keep breathing']::text[], 'Bend your knees and keep them down', 'Lift the top leg'),
  ('Push-up', array['Hands slightly wider than your shoulders','Body in one straight line','Chest close to the floor, then push up']::text[], 'Knees down, or hands on a table', 'Lower for 4 seconds'),
  ('Cat-camel', array['On hands and knees','Round your back slowly, then let it dip','Move only as far as is comfortable']::text[], 'Smaller movement', null),
  ('Clamshell', array['Lie on your side, knees bent, feet together','Open the top knee','Hips stay still']::text[], 'Do it without a band', 'Hold the top for 3 seconds'),
  ('Wall slide', array['Back and arms on the wall','Slide your arms up, then down','Ribs stay down']::text[], 'Slide less high', 'Take 4 seconds each way'),
  ('Thoracic rotation', array['On hands and knees, one hand behind your head','Turn your elbow up to the ceiling','Eyes follow the elbow']::text[], 'Turn less', null),
  ('Hip flexor stretch', array['One knee on a cushion, other foot in front','Tuck your hips under and lean forward','Stretch in the front of the hip']::text[], 'Do it standing, with one foot back', null),
  ('Jumping jacks', array['Soft knees','Jump the feet out as the arms go up','Land softly']::text[], 'Step jack, without jumping', 'Go faster'),
  ('Step-up', array['Use a strong, steady step','Whole foot on the step','Stand up tall, then lower slowly']::text[], 'Lower step, hold a wall', 'Hold weights or a backpack'),
  ('Goblet squat', array['Hold one weight at your chest','Sit down between your knees','Stand tall']::text[], 'Use no weight', 'Pause for 3 seconds at the bottom'),
  ('Dumbbell Romanian deadlift', array['Soft knees, flat back','Push your hips back, weights close to your legs','Stand tall']::text[], 'Use lighter weights', 'Take 4 seconds to go down'),
  ('One-arm dumbbell row', array['One hand on a chair, back flat','Pull your elbow to your pocket','Lower slowly']::text[], 'Use a lighter weight', 'Hold the top for 2 seconds'),
  ('Dumbbell curl', '{}'::text[], 'Use lighter weights, or one arm at a time', 'Take 4 seconds to lower'),
  ('Hammer curl', array['Palms face each other','Elbows by your sides','Lower slowly']::text[], 'Use lighter weights', 'Take 4 seconds to lower'),
  ('Lateral raise', array['Small bend in your elbows','Lift to shoulder height, no higher','Lower slowly']::text[], 'Use lighter weights or water bottles', 'Hold the top for 2 seconds'),
  ('Band pull-apart', array['Arms straight in front at chest height','Pull the band apart','Shoulders down']::text[], 'Use a lighter band', 'Hold for 2 seconds')
) v(n, k, ea, ha) where e.gym_id is null and lower(e.name) = lower(v.n);

-- ---------- Programs ----------
create table if not exists public.home_programs (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  key         text not null,
  name        text not null check (length(name) between 3 and 60),
  about       text check (length(about) <= 240),
  audience    text not null default 'all' check (audience in ('all', 'ladies')),
  need        text not null default 'none' check (need in ('none', 'bands', 'dumbbells')),
  level       text, goal text,
  per_week    integer not null default 3 check (per_week between 1 and 7),
  weeks       integer not null default 6 check (weeks between 1 and 24),
  free        boolean not null default false,        -- open to members without Giants Plus
  days        jsonb not null,                        -- [{name, warm:[], items:[{x: exercise, t: seconds | r: reps, s: each side, rest, low: no-jump version}], cool:[]}]
  sort        integer not null default 1,
  approved    boolean not null default false,
  approved_by uuid references public.staff(id) on delete set null,
  approved_at timestamptz,
  unique (gym_id, key)
);
alter table public.home_programs enable row level security;
drop policy if exists home_programs_read on public.home_programs;
create policy home_programs_read on public.home_programs for select to authenticated using (gym_id = my_gym_id() and is_staff());
revoke all on public.home_programs from anon, authenticated;
grant select on public.home_programs to authenticated;
grant all on public.home_programs to service_role;
insert into public.home_programs (gym_id, key, name, about, audience, need, level, goal, per_week, weeks, free, sort, days)
select g.id, v.* from public.gyms g cross join (values
  ('start', 'Start at home', 'New to exercise, or back after a break. Simple moves with a chair and a wall.', 'all', 'none', 'Beginner', 'General fitness', 3, 6, false, 1, '[{"name":"Day A","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Chair squat","r":10,"rest":30},{"x":"Wall push-up","r":10,"rest":30},{"x":"Glute bridge","r":12,"rest":30},{"x":"Bird dog","r":8,"rest":30,"s":1},{"x":"March in place","t":40,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Day B","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Hip hinge","r":12,"rest":30},{"x":"Table push-up","r":8,"rest":30},{"x":"Bodyweight calf raise","r":12,"rest":30},{"x":"Lying toe tap","r":10,"rest":30,"s":1},{"x":"Step jack","t":40,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('quick', '15-minute workout', 'Short on time? Two full-body workouts you can fit in anywhere.', 'all', 'none', 'All levels', 'General fitness', 3, 4, true, 2, '[{"name":"Full body 1","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Bodyweight squat","t":40,"rest":20},{"x":"Knee push-up","t":30,"rest":20},{"x":"Jumping jacks","t":30,"rest":20,"low":"Step jack"},{"x":"Plank","t":30,"rest":20}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Full body 2","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Reverse lunge","t":40,"rest":20,"s":1},{"x":"Glute bridge","t":40,"rest":20},{"x":"High knees","t":30,"rest":20,"low":"March in place"},{"x":"Dead bug","t":40,"rest":20}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('fatloss', 'Fat loss at home', 'Keeps you moving and builds muscle at the same time. Works best with your diet plan.', 'all', 'none', 'All levels', 'Fat loss', 4, 8, false, 3, '[{"name":"Legs and heart","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Bodyweight squat","t":40,"rest":20},{"x":"Jumping jacks","t":40,"rest":20,"low":"Step jack"},{"x":"Reverse lunge","t":40,"rest":20,"s":1},{"x":"Skater step","t":40,"rest":20},{"x":"Glute bridge","t":40,"rest":20},{"x":"Shadow boxing","t":40,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Upper body and core","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Knee push-up","t":30,"rest":20},{"x":"High knees","t":30,"rest":20,"low":"March in place"},{"x":"Backpack row","t":40,"rest":20},{"x":"Standing knee drive","t":40,"rest":20,"s":1},{"x":"Slow mountain climber","t":30,"rest":20},{"x":"Plank","t":30,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]},{"name":"Whole body","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Squat jump","t":30,"rest":25,"low":"Bodyweight squat"},{"x":"Table push-up","t":30,"rest":20},{"x":"Standing cross crunch","t":40,"rest":20},{"x":"Hip hinge","t":40,"rest":20},{"x":"Step jack","t":40,"rest":20},{"x":"Side plank","t":40,"rest":30,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('strength', 'Strong without equipment', 'Harder bodyweight work for people who already train.', 'all', 'none', 'Intermediate', 'Muscle gain', 3, 8, false, 4, '[{"name":"Push","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Push-up","r":10,"rest":60},{"x":"Pike push-up","r":8,"rest":60},{"x":"Knee push-up","r":12,"rest":45},{"x":"Heel taps","r":12,"rest":45,"s":1},{"x":"Plank","t":45,"rest":45}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]},{"name":"Legs","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Split squat","r":10,"rest":60,"s":1},{"x":"Single-leg glute bridge","r":10,"rest":45,"s":1},{"x":"Bodyweight squat","r":15,"rest":60},{"x":"Bodyweight calf raise","r":20,"rest":45},{"x":"Wall sit","t":40,"rest":45}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Pull and core","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Backpack row","r":12,"rest":60},{"x":"Face-down Y raise","r":12,"rest":45},{"x":"Superman hold","t":30,"rest":40},{"x":"Dead bug","r":10,"rest":45,"s":1},{"x":"Side plank","t":50,"rest":45,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('dumbbell', 'Dumbbells at home', 'One pair of dumbbells, whole body, three days a week.', 'all', 'dumbbells', 'All levels', 'Muscle gain', 3, 8, false, 5, '[{"name":"Full body A","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Goblet squat","r":10,"rest":75},{"x":"Dumbbell floor press","r":10,"rest":75},{"x":"One-arm dumbbell row","r":10,"rest":60,"s":1},{"x":"Lateral raise","r":12,"rest":45},{"x":"Plank","t":30,"rest":45}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Full body B","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Dumbbell Romanian deadlift","r":10,"rest":75},{"x":"Standing dumbbell press","r":10,"rest":75},{"x":"Reverse lunge","r":8,"rest":60,"s":1},{"x":"Dumbbell curl","r":12,"rest":45},{"x":"Dead bug","r":8,"rest":45,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('bands', 'Bands at home', 'Light, easy to travel with, and kind to the joints.', 'all', 'bands', 'All levels', 'General fitness', 3, 6, false, 6, '[{"name":"Full body A","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Band squat","r":12,"rest":45},{"x":"Band row","r":12,"rest":45},{"x":"Band chest press","r":12,"rest":45},{"x":"Clamshell","r":12,"rest":30,"s":1},{"x":"Dead bug","r":8,"rest":40,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Full body B","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Band side step","r":10,"rest":45,"s":1},{"x":"Band overhead press","r":10,"rest":45},{"x":"Band pull-apart","r":12,"rest":40},{"x":"Glute bridge","r":15,"rest":40},{"x":"Side plank","t":40,"rest":40,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('back', 'Back and posture', 'Gentle strength for people who sit for long hours. Not a treatment for back pain.', 'all', 'none', 'Beginner', 'General fitness', 3, 6, false, 7, '[{"name":"Core and hips","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Bird dog","r":8,"rest":30,"s":1},{"x":"Glute bridge","r":12,"rest":30},{"x":"Dead bug","r":8,"rest":30,"s":1},{"x":"Side plank","t":30,"rest":30,"s":1},{"x":"Hip hinge","r":12,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Upper back","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Wall slide","r":10,"rest":30},{"x":"Face-down Y raise","r":10,"rest":30},{"x":"Thoracic rotation","r":8,"rest":30,"s":1},{"x":"Backpack row","r":12,"rest":40},{"x":"Plank","t":25,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('l_start', 'Ladies: strong start', 'Your first four weeks. Clear steps, no jumping, no equipment.', 'ladies', 'none', 'Beginner', 'General fitness', 3, 4, false, 8, '[{"name":"Day A","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Chair squat","r":10,"rest":30},{"x":"Wall push-up","r":10,"rest":30},{"x":"Glute bridge","r":12,"rest":30},{"x":"Side-lying leg raise","r":10,"rest":20,"s":1},{"x":"Lying toe tap","r":8,"rest":30,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Day B","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Hip hinge","r":12,"rest":30},{"x":"Donkey kick","r":10,"rest":20,"s":1},{"x":"Table push-up","r":8,"rest":30},{"x":"Bird dog","r":8,"rest":30,"s":1},{"x":"Step jack","t":30,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('l_lower', 'Ladies: lower body and core', 'Glutes, thighs and a stronger middle, three days a week.', 'ladies', 'none', 'All levels', 'Muscle gain', 3, 8, false, 9, '[{"name":"Glutes","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Glute bridge","r":15,"rest":30},{"x":"Donkey kick","r":12,"rest":20,"s":1},{"x":"Fire hydrant","r":12,"rest":20,"s":1},{"x":"Split squat","r":8,"rest":45,"s":1},{"x":"Dead bug","r":8,"rest":40,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Legs","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Bodyweight squat","r":12,"rest":40},{"x":"Reverse lunge","r":8,"rest":45,"s":1},{"x":"Wall sit","t":30,"rest":40},{"x":"Bodyweight calf raise","r":15,"rest":30},{"x":"Heel taps","r":12,"rest":40,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Hips and core","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Single-leg glute bridge","r":8,"rest":40,"s":1},{"x":"Side-lying leg raise","r":12,"rest":20,"s":1},{"x":"Hip hinge","r":15,"rest":30},{"x":"Side plank","t":30,"rest":30,"s":1},{"x":"Plank","t":25,"rest":40}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('l_fat', 'Ladies: fat loss, no jumping', 'Raises your heart rate without disturbing the neighbours downstairs.', 'ladies', 'none', 'All levels', 'Fat loss', 4, 8, false, 10, '[{"name":"Steady burn 1","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Step jack","t":40,"rest":20},{"x":"Bodyweight squat","t":40,"rest":20},{"x":"Shadow boxing","t":40,"rest":20},{"x":"Glute bridge","t":40,"rest":20},{"x":"Standing cross crunch","t":40,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Steady burn 2","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"March in place","t":40,"rest":20},{"x":"Reverse lunge","t":40,"rest":20,"s":1},{"x":"Standing knee drive","t":40,"rest":20,"s":1},{"x":"Table push-up","t":30,"rest":20},{"x":"Skater step","t":40,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]},{"name":"Steady burn 3","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Skater step","t":40,"rest":20},{"x":"Hip hinge","t":40,"rest":20},{"x":"Shadow boxing","t":40,"rest":20},{"x":"Donkey kick","t":40,"rest":20,"s":1},{"x":"Lying toe tap","t":40,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('l_upper', 'Ladies: arms, shoulders and posture', 'Light dumbbells or two water bottles. Firm arms and an upright back.', 'ladies', 'dumbbells', 'All levels', 'Muscle gain', 2, 6, false, 11, '[{"name":"Arms and shoulders","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Standing dumbbell press","r":10,"rest":45},{"x":"Hammer curl","r":12,"rest":30},{"x":"Lateral raise","r":10,"rest":30},{"x":"Table push-up","r":8,"rest":40},{"x":"Wall slide","r":10,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]},{"name":"Back and posture","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"One-arm dumbbell row","r":10,"rest":40,"s":1},{"x":"Face-down Y raise","r":10,"rest":30},{"x":"Dumbbell curl","r":12,"rest":30},{"x":"Bird dog","r":8,"rest":30,"s":1},{"x":"Plank","t":25,"rest":40}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('l_quick', 'Ladies: 15-minute express', 'For busy days. No equipment and no jumping.', 'ladies', 'none', 'All levels', 'General fitness', 3, 4, true, 12, '[{"name":"Express 1","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Bodyweight squat","t":40,"rest":20},{"x":"Wall push-up","t":30,"rest":20},{"x":"Glute bridge","t":40,"rest":20},{"x":"Step jack","t":30,"rest":20}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Express 2","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Chair squat","t":40,"rest":20},{"x":"Donkey kick","t":40,"rest":20,"s":1},{"x":"Shadow boxing","t":30,"rest":20},{"x":"Lying toe tap","t":40,"rest":20}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb)
) v(key, name, about, audience, need, level, goal, per_week, weeks, free, sort, days)
on conflict (gym_id, key) do nothing;

create table if not exists public.home_sessions (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  program_id  uuid references public.home_programs(id) on delete set null,
  title       text not null,
  day         integer not null,
  done_on     date not null,
  minutes     integer not null check (minutes between 1 and 180),
  level       text check (level in ('easy', 'normal', 'hard')),
  felt        text check (felt in ('easy', 'right', 'hard')),
  created_at  timestamptz not null default now()
);
create index if not exists home_sessions_member_idx on public.home_sessions (member_id, done_on desc);
alter table public.home_sessions enable row level security;
drop policy if exists home_sessions_staff on public.home_sessions;
create policy home_sessions_staff on public.home_sessions for select to authenticated using (gym_id = my_gym_id() and is_coach() and can_coach(member_id));
revoke all on public.home_sessions from anon, authenticated;
grant select on public.home_sessions to authenticated;
grant all on public.home_sessions to service_role;

-- Giants Plus and the online packages now include home workouts, once a program is approved
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select x.s || jsonb_build_object('home', exists (select 1 from members m join home_programs h on h.gym_id = m.gym_id where m.id = p_member and h.approved and (h.audience = 'all' or m.section = 'ladies')))
  from (select coalesce(online_state(p_member), plus_state_gym(p_member)) s) x where x.s is not null
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;

-- ---------- Members app ----------
create or replace function public.member_home_workouts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m members; s jsonb; op boolean;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  s := plus_state(m.id);
  if s->>'blocked' is not null then return jsonb_build_object('programs', '[]'::jsonb); end if;
  op := (s->>'on')::boolean;
  return jsonb_build_object('open', op,
    -- something on the health form: the app asks them to check with the trainer first (it does not say what is written)
    'ask', exists (select 1 from health_screening h, unnest(array[h.conditions, h.injuries, h.medications]) t
                    where h.member_id = m.id and trim(coalesce(t, '')) <> '' and trim(t) !~* '^(none( reported)?|no|nil|nothing|n/?a|-+)\.?$'),
    'programs', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'about', p.about, 'audience', p.audience, 'need', p.need, 'level', p.level, 'goal', p.goal,
                    'per_week', p.per_week, 'weeks', p.weeks, 'free', p.free, 'open', op or p.free,
                    'days', case when op or p.free then p.days else (select jsonb_agg(jsonb_build_object('name', d->>'name') order by n) from jsonb_array_elements(p.days) with ordinality x(d, n)) end)
                    order by p.sort), '[]'::jsonb)
                  from home_programs p where p.gym_id = m.gym_id and p.approved and (p.audience = 'all' or m.section = 'ladies')),
    'ex', (select coalesce(jsonb_object_agg(lower(e.name), jsonb_build_object('muscle', e.muscle_group, 'equipment', e.equipment, 'cues', to_jsonb(coalesce(n.cues, e.cues)), 'easier', e.easier, 'harder', e.harder)), '{}'::jsonb)
             from exercises e left join exercise_notes n on n.exercise_id = e.id and n.gym_id = m.gym_id
            where e.gym_id is null and lower(e.name) in (select lower(v) from home_programs p, jsonb_path_query(p.days, '$[*].*[*].x') a(j), lateral (select j #>> '{}') b(v) where p.gym_id = m.gym_id and p.approved
                                                         union select lower(v) from home_programs p, jsonb_path_query(p.days, '$[*].*[*].low') a(j), lateral (select j #>> '{}') b(v) where p.gym_id = m.gym_id and p.approved)),
    'done', (select coalesce(jsonb_agg(jsonb_build_object('p', h.program_id, 'title', h.title, 'day', h.day, 'on', h.done_on, 'min', h.minutes) order by h.created_at desc), '[]'::jsonb)
               from (select * from home_sessions where member_id = m.id order by created_at desc limit 60) h));
end $$;
revoke all on function public.member_home_workouts() from public, anon;
grant execute on function public.member_home_workouts() to authenticated;

create or replace function public.member_home_done(p_program uuid, p_day integer, p_minutes integer, p_level text default 'normal', p_felt text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members; p home_programs;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.'; end if;
  select * into p from home_programs where id = p_program and gym_id = m.gym_id and approved and (audience = 'all' or m.section = 'ladies');
  if not found or p_day not between 1 and jsonb_array_length(p.days) then raise exception 'This workout is not available any more'; end if;
  if not p.free and not (plus_state(m.id)->>'on')::boolean then raise exception 'Home workouts are part of Giants Plus'; end if;
  if (select count(*) from home_sessions where member_id = m.id and created_at > now() - interval '1 day') >= 6 then return; end if;
  insert into home_sessions (gym_id, member_id, program_id, title, day, done_on, minutes, level, felt)
  values (m.gym_id, m.id, p.id, p.name || ': ' || coalesce(p.days->(p_day - 1)->>'name', 'Day ' || p_day), p_day,
          (now() at time zone coalesce((select timezone from gyms where id = m.gym_id), 'Asia/Karachi'))::date, least(180, greatest(1, coalesce(p_minutes, 1))), p_level, p_felt);
end $$;
revoke all on function public.member_home_done(uuid, integer, integer, text, text) from public, anon;
grant execute on function public.member_home_done(uuid, integer, integer, text, text) to authenticated;

-- ---------- Medical supervisor: approve, change ----------
create or replace function public.home_program_approve(p_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Only the medical supervisor approves home programs' using errcode = '42501'; end if;
  update home_programs set approved = p_on, approved_by = case when p_on then auth.uid() end, approved_at = case when p_on then now() end where id = p_id and gym_id = my_gym_id();
  if not found then raise exception 'Program not found'; end if;
end $$;

create or replace function public.home_program_save(p_id uuid, p_name text, p_about text, p_free boolean, p_days jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare d jsonb; k text; i jsonb; x text;
begin
  if not is_owner() then raise exception 'Only the medical supervisor changes home programs' using errcode = '42501'; end if;
  if jsonb_typeof(p_days) <> 'array' or jsonb_array_length(p_days) not between 1 and 7 then raise exception 'A program needs 1 to 7 days'; end if;
  for d in select * from jsonb_array_elements(p_days) loop
    if coalesce(trim(d->>'name'), '') = '' or jsonb_array_length(coalesce(d->'items', '[]')) not between 1 and 12 then raise exception 'Each day needs a name and 1 to 12 exercises'; end if;
    foreach k in array array['warm', 'items', 'cool'] loop
      for i in select * from jsonb_array_elements(coalesce(d->k, '[]')) loop
        foreach x in array array[i->>'x', coalesce(i->>'low', i->>'x')] loop
          if not exists (select 1 from exercises where gym_id is null and lower(name) = lower(x)) then raise exception 'Exercise not found: %', coalesce(x, '(empty)'); end if;
        end loop;
        if coalesce((i->>'t')::numeric, 0) not between 0 and 300 or coalesce((i->>'r')::numeric, 0) not between 0 and 100 or coalesce((i->>'t')::numeric, (i->>'r')::numeric, 0) < 1 then raise exception 'Check the seconds or reps of %', i->>'x'; end if;
        if coalesce((i->>'rest')::numeric, 0) not between 0 and 300 then raise exception 'Check the rest after %', i->>'x'; end if;
      end loop;
    end loop;
  end loop;
  update home_programs set name = trim(p_name), about = nullif(trim(coalesce(p_about, '')), ''), free = coalesce(p_free, false), days = p_days where id = p_id and gym_id = my_gym_id();
  if not found then raise exception 'Program not found'; end if;
end $$;

-- ---------- Public website ----------
create or replace function public.public_home() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when coalesce((g.public_info->>'show_ladies_home')::boolean, true) then jsonb_build_object(
    'any', exists (select 1 from home_programs h where h.gym_id = g.id and h.approved),
    'ladies', (select coalesce(jsonb_agg(jsonb_build_object('key', h.key, 'name', h.name, 'about', h.about, 'days', h.per_week, 'weeks', h.weeks, 'need', h.need, 'free', h.free) order by h.sort), '[]'::jsonb)
                 from home_programs h where h.gym_id = g.id and h.approved and h.audience = 'ladies')) else '{}'::jsonb end
  from (select * from gyms order by created_at limit 1) g
$$;
revoke all on function public.public_home() from public;
grant execute on function public.public_home() to anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['home_program_approve(uuid,boolean)', 'home_program_save(uuid,text,text,boolean,jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
notify pgrst, 'reload schema';
