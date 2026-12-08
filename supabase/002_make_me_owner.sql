-- =====================================================================
-- Make yourself the owner of Giants Gym (run once)
--
-- Before running: Supabase -> Authentication -> Users -> Add user
-- -> create your login (email + password, tick "Auto confirm").
-- Then replace the email below with that login email and Run.
-- =====================================================================

insert into public.staff (id, gym_id, full_name, role)
select u.id, g.id, 'Dr Hammad', 'owner'
from auth.users u
cross join public.gyms g
where u.email = 'YOUR-LOGIN-EMAIL@example.com'   -- <-- change this
  and g.name  = 'Giants Gym';

-- Check it worked (should show one row with role = owner):
select s.full_name, s.role, g.name as gym
from public.staff s join public.gyms g on g.id = s.gym_id;
