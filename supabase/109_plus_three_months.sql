-- =====================================================================
-- 109: Giants Plus: a lower price for 3 months
-- Settings > Giants Plus gets "Price for 3 months". It is used in the members app, in the request
-- and when reception adds Giants Plus. 6 and 12 months count as 2 and 4 times the 3-month price.
-- Empty = 3 months cost 3 times the monthly price, as before.
-- The first run sets Rs 3,999 where the monthly price is Rs 1,500; after that, change it in Settings.
-- (Run 095 first; safe to run again. If you ever run 048, 095 or 101 again, run this one after.)
-- =====================================================================

-- what a number of months costs
create or replace function public.plus_cost(p_price numeric, p_price3 numeric, p_months integer) returns numeric
language sql immutable set search_path = public as $$
  select case when coalesce(p_price3, 0) > 0 and p_months >= 3 then (p_months / 3) * p_price3 + (p_months % 3) * p_price else p_price * p_months end
$$;
revoke all on function public.plus_cost(numeric, numeric, integer) from public, anon, authenticated;

do $$
declare d text; f text; n int := 0;
begin
  -- 1. the status shows the price (this part is called plus_state_gym once 101 has been run)
  foreach f in array array['plus_state_gym', 'plus_state'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p where p.proname = f and p.pronamespace = 'public'::regnamespace;
    if d is null then continue; end if;
    if d like '%''price_3''%' then n := 1; exit; end if;
    if d like '%''price'', coalesce((cfg.c->>''price'')::numeric, 0),%' then
      execute replace(d, '''price'', coalesce((cfg.c->>''price'')::numeric, 0),',
        '''price'', coalesce((cfg.c->>''price'')::numeric, 0), ''price_3'', nullif((cfg.c->>''price_3'')::numeric, 0),');
      n := 1; exit;
    end if;
  end loop;
  if n = 0 then raise exception 'Run 095_launch_and_app_usage.sql first'; end if;

  -- 2. saving the settings (a page opened before the update keeps the saved price)
  d := pg_get_functiondef('public.plus_settings(jsonb)'::regprocedure);
  if d not like '%price_3%' then
    if d not like '%  perform ug::date, ul::date;%' then raise exception 'Run 095_launch_and_app_usage.sql first'; end if;
    execute replace(d, '  perform ug::date, ul::date;', '  perform ug::date, ul::date;
  v := v || jsonb_build_object(''price_3'', nullif(round(case when p ? ''price_3'' then nullif(p->>''price_3'', '''')::numeric else (select (plus->>''price_3'')::numeric from gyms where id = g) end), 0));
  if (v->>''price_3'')::numeric < 0 then raise exception ''The price can''''t be below zero''; end if;
  if p ? ''price_3'' and (v->>''price_3'')::numeric > 3 * (v->>''price'')::numeric then raise exception ''The 3-month price is more than 3 single months''; end if;');
  end if;

  -- 3. the amount on a member's request
  d := pg_get_functiondef('public.member_request(text,uuid,text,text,text,text,integer)'::regprocedure);
  if d not like '%plus_cost(%' then
    if d not like '%(s->>''price'')::numeric * p_months%' then raise exception 'Run 048_member_plus.sql first'; end if;
    execute replace(d, '(s->>''price'')::numeric * p_months', 'plus_cost((s->>''price'')::numeric, (s->>''price_3'')::numeric, p_months)');
  end if;
end $$;

-- first run only: Rs 3,999
update public.gyms set plus = plus || '{"price_3": 3999}'::jsonb
 where plus is not null and not (plus ? 'price_3') and (plus->>'price')::numeric = 1500;

notify pgrst, 'reload schema';
select case when exists (select 1 from public.gyms where (plus->>'price_3')::numeric > 0)
  then 'Done. 3 months of Giants Plus now cost Rs ' || (select max((plus->>'price_3')::numeric) from public.gyms) || '.'
  else 'Done. Set the 3-month price in Settings > Giants Plus.' end as result;
