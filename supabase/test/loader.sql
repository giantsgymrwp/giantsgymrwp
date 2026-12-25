-- Giants Gym TEST database: run in the new TEST project only.
-- It downloads the full setup from your own GitHub repository and builds the test gym.
-- On a project that already has a gym (your live one) it stops and changes nothing.
create extension if not exists http with schema extensions;
do $$
declare r record;
begin
  if to_regclass('public.gyms') is not null or to_regclass('public.members') is not null then
    raise exception 'STOP: this project already has a gym database. Nothing was changed. Open the TEST project and run it there.';
  end if;
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '60000');
  select status, content into r from extensions.http_get('https://raw.githubusercontent.com/giantsgymrwp/giantsgymrwp/test/supabase/test/setup.sql');
  if r.status <> 200 then raise exception 'Could not download the setup (code %). Please try again in a minute.', r.status; end if;
  execute r.content;
end $$;
drop extension if exists http;
notify pgrst, 'reload schema';
-- SAVE THIS LIST: it is shown only once.
select who, sign_in, secret as password_or_pin from test_logins order by n;
