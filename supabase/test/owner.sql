
-- ===== the test administrator =====
do $$
declare pw text := 'test-' || encode(extensions.gen_random_bytes(5), 'hex');
begin
  insert into public.staff (id, gym_id, full_name, role)
  select pg_temp.make_login('admin@test.giantsgym.app', pw), id, 'Test Administrator', 'owner' from public.gyms limit 1;
  insert into test_logins values (1, 'Staff app: administrator', 'admin@test.giantsgym.app', pw);
end $$;
