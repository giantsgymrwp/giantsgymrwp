-- TEST PROJECT ONLY. Builds an empty test copy of the Giants Gym database with made-up members.
-- It stops at once if a gym database is already there, so it can't touch the live one.
do $$ begin
  if to_regclass('public.gyms') is not null or to_regclass('public.members') is not null then
    raise exception 'STOP: this project already has a gym database. Nothing was changed. Open the TEST project and run it there.';
  end if;
end $$;
drop table if exists pg_temp.test_logins;
create temp table test_logins (n int, who text, sign_in text, secret text);
-- one confirmed login
create or replace function pg_temp.make_login(p_email text, p_password text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                          created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v, 'authenticated', 'authenticated', p_email,
          extensions.crypt(p_password, extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (v::text, v, jsonb_build_object('sub', v, 'email', p_email, 'email_verified', true), 'email', now(), now(), now());
  return v;
end $$;
