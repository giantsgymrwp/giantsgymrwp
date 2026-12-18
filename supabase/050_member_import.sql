-- 050: Add members from an Excel sheet
--   • Members > Import from Excel (administrator and manager).
--   • Each row: name (required), phone, gender, section, date of birth, joining date, member number,
--     plan, start / end (expiry) date, fee still owed, notes, emergency contact.
--   • The app first checks every row without saving anything (preview), then imports.
--   • Their current plan is recorded as "imported": it is NOT counted as income today; only a fee
--     still owed shows as due. Rows whose name AND phone already belong to a member are skipped;
--     a shared phone with a different name (brothers, friends) is imported with a note.
--   • Paper receipt number (R.No) is kept as the member's gym receipt no.
--   • Old card numbers can be kept; new members continue numbering after the highest one.
-- Run after 044. Safe to run more than once.

alter table public.subscriptions add column if not exists imported boolean not null default false;

drop function if exists public.import_members(jsonb, boolean);
create or replace function public.import_members(p_rows jsonb, p_dry boolean default true, p_section text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  g gyms; r jsonb; i int := 0; res jsonb := '[]'::jsonb; ok int := 0; skipped int := 0; bad int := 0;
  v_name text; v_phone text; v_gender text; v_sec text; v_code text; v_dob date; v_join date; v_start date; v_end date;
  v_due numeric; v_plan plans; v_plan_txt text; v_id uuid; warn text[]; v_dup text; v_today date; n int;
begin
  select * into g from gyms where id = my_gym_id();
  if g.id is null or not is_boss() then raise exception 'Only the administrator or a manager can import members' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'Send at most 500 rows at a time'; end if;
  v_today := (now() at time zone coalesce(g.timezone, 'Asia/Karachi'))::date;

  begin   -- everything below is undone at the end of a check (p_dry)
    -- make sure new numbers start after the highest one already in use
    update gyms set next_member_no = greatest(next_member_no,
      coalesce((select max(substring(member_code from '(\d+)$')::int) + 1 from members where gym_id = g.id and member_code like g.member_prefix || '-%'), 1))
     where id = g.id;
    for r in select * from jsonb_array_elements(p_rows) loop
      i := i + 1; warn := '{}'; v_plan := null; v_id := null;
      begin
        v_name := regexp_replace(trim(coalesce(r->>'name', '')), '\s+', ' ', 'g');
        if v_name = '' then raise exception 'Name is missing'; end if;
        v_phone := nullif(regexp_replace(coalesce(r->>'phone', ''), '[^0-9+]', '', 'g'), '');
        if v_phone ~ '^3\d{9}$' then v_phone := '0' || v_phone; end if;                 -- Excel drops the leading 0
        if v_phone ~ '^923\d{9}$' then v_phone := '0' || substr(v_phone, 3); end if;
        if v_phone is not null and length(regexp_replace(v_phone, '\D', '', 'g')) < 10 then warn := array_append(warn, format('Phone %s looks short', v_phone)::text); end if;
        -- same name AND same phone already in the app (or earlier in this sheet)? skip it.
        -- Brothers or friends often share one phone: a different name is imported, with a note.
        select full_name into v_dup from members where gym_id = g.id and active and v_phone is not null
           and right(regexp_replace(phone, '\D', '', 'g'), 10) = right(regexp_replace(v_phone, '\D', '', 'g'), 10)
         order by (lower(regexp_replace(full_name, '\W', '', 'g')) = lower(regexp_replace(v_name, '\W', '', 'g'))) desc limit 1;
        if v_dup is not null and lower(regexp_replace(v_dup, '\W', '', 'g')) <> lower(regexp_replace(v_name, '\W', '', 'g')) then
          warn := array_append(warn, format('Same phone as %s', v_dup)::text); v_dup := null;
        end if;
        if v_dup is not null then
          skipped := skipped + 1;
          res := res || jsonb_build_object('row', i, 'status', 'skip', 'name', v_name, 'note', format('Already a member: %s (same phone)', v_dup));
          continue;
        end if;

        v_gender := case lower(left(trim(coalesce(r->>'gender', '')), 1)) when 'm' then 'male' when 'f' then 'female' else null end;
        v_sec := case when lower(coalesce(r->>'section', '')) ~ '^\s*(l|f|w)' then 'ladies'
                      when lower(coalesce(r->>'section', '')) ~ '^\s*(g|m)' then 'gents' end;
        v_sec := coalesce(v_sec, case v_gender when 'female' then 'ladies' when 'male' then 'gents' end, case when p_section in ('gents', 'ladies') then p_section end);
        if v_sec is null then raise exception 'Section (Gents/Ladies) or gender is missing'; end if;
        v_gender := coalesce(v_gender, case v_sec when 'ladies' then 'female' else 'male' end);
        if (v_gender = 'female' and v_sec = 'gents') or (v_gender = 'male' and v_sec = 'ladies') then
          raise exception 'Gender (%) doesn''t match the section (%)', v_gender, v_sec;
        end if;

        v_dob := nullif(r->>'dob', '')::date;
        if v_dob is not null and (v_dob > v_today - 365 * 5 or v_dob < date '1920-01-01') then warn := array_append(warn, 'Date of birth ignored (not a believable date)'::text); v_dob := null; end if;
        v_join := nullif(r->>'joined', '')::date;
        v_start := nullif(r->>'start', '')::date;
        v_end := nullif(r->>'end', '')::date;
        v_due := greatest(0, coalesce(nullif(regexp_replace(coalesce(r->>'due', ''), '[^0-9.]', '', 'g'), '')::numeric, 0));

        -- plan: by name, else by length in months ("3", "3 months", "quarterly"), else from the start/end dates
        v_plan_txt := lower(trim(coalesce(r->>'plan', '')));
        if v_plan_txt <> '' then
          select * into v_plan from plans p where p.gym_id = g.id and p.active and (p.section is null or p.section::text = v_sec)
             and lower(p.name) = v_plan_txt limit 1;
          if v_plan.id is null then
            n := case when v_plan_txt ~ 'year|annual|12' then 12 when v_plan_txt ~ 'half|six|6' then 6 when v_plan_txt ~ 'quarter|three|3' then 3
                      when v_plan_txt ~ 'four|4' then 4 when v_plan_txt ~ 'two|2' then 2 when v_plan_txt ~ 'month|one|1' then 1 end;
            if n is not null then
              select * into v_plan from plans p where p.gym_id = g.id and p.active and (p.section is null or p.section::text = v_sec)
                 and coalesce(p.duration_months, round(p.duration_days / 30.0)) = n order by p.includes_pt, p.price limit 1;
            end if;
          end if;
          if v_plan.id is null then raise exception 'Plan "%" isn''t in Plans & Fees. Add it there first, or change the plan in the sheet', trim(r->>'plan'); end if;
        end if;
        if v_plan.id is null and v_start is not null and v_end is not null then
          select * into v_plan from plans p where p.gym_id = g.id and p.active and (p.section is null or p.section::text = v_sec) and not p.includes_pt
           order by abs(coalesce(p.duration_months * 30, p.duration_days) - (v_end - v_start + 1)), p.price limit 1;
          if v_plan.id is not null and v_plan_txt = '' then warn := array_append(warn, format('Plan set to %s from the dates', v_plan.name)::text); end if;
        elsif v_plan.id is null and (v_start is not null or v_end is not null) then
          -- only one date and no plan: use the shortest plan, so the expiry date is kept
          select * into v_plan from plans p where p.gym_id = g.id and p.active and (p.section is null or p.section::text = v_sec) and not p.includes_pt
           order by coalesce(p.duration_months * 30, p.duration_days), p.price limit 1;
          if v_plan.id is not null then warn := array_append(warn, format('No plan in the sheet, so %s was used', v_plan.name)::text); end if;
        end if;
        if v_plan.id is not null then
          if v_start is null and v_end is not null then
            v_start := case when v_plan.duration_months is not null then (v_end + 1 - make_interval(months => v_plan.duration_months))::date
                            else v_end - v_plan.duration_days + 1 end;
          end if;
          v_start := coalesce(v_start, v_join, v_today);
          v_end := coalesce(v_end, plan_end(v_plan, v_start));
          if v_end < v_start then raise exception 'End date is before the start date'; end if;
        elsif v_end is not null or v_start is not null then
          warn := array_append(warn, 'No plan matched, so the dates were left out (member added without a plan)'::text);
        end if;
        if v_plan.id is null and v_due > 0 then warn := array_append(warn, 'Fee owed left out (no plan)'::text); end if;
        v_join := least(coalesce(v_join, v_start, v_today), coalesce(v_start, v_join, v_today));

        v_code := nullif(upper(trim(coalesce(r->>'code', ''))), '');
        if v_code ~ '^\d+$' then v_code := g.member_prefix || '-' || lpad(v_code, 4, '0'); end if;
        if v_code is not null and exists (select 1 from members where gym_id = g.id and member_code = v_code) then
          warn := array_append(warn, format('Member number %s is taken; a new number is given', v_code)::text); v_code := null;
        end if;

        insert into members (gym_id, full_name, phone, gender, section, date_of_birth, join_date, member_code, notes,
                             emergency_contact_name, emergency_contact_phone, registration_status, details_pending)
        values (g.id, v_name, v_phone, v_gender, v_sec::gym_section, v_dob, v_join, v_code, nullif(trim(coalesce(r->>'notes', '')), ''),
                nullif(trim(coalesce(r->>'emergency_name', '')), ''), nullif(regexp_replace(coalesce(r->>'emergency_phone', ''), '[^0-9+]', '', 'g'), ''),
                'approved', false)
        returning id, member_code into v_id, v_code;
        -- the gym's paper receipt number (R.No) and its date
        if nullif(trim(coalesce(r->>'receipt', '')), '') is not null then
          update members set paper_receipt_no = trim(r->>'receipt'), paper_receipt_date = coalesce(v_start, v_join, v_today) where id = v_id;
        end if;
        if v_plan.id is not null then
          insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, admission_fee, discount, created_by, imported)
          values (g.id, v_id, v_plan.id, v_start, v_end, v_due, 0, 0, auth.uid(), true);
        end if;
        ok := ok + 1;
        res := res || jsonb_build_object('row', i, 'status', case when cardinality(warn) > 0 then 'warn' else 'ok' end, 'name', v_name, 'code', v_code,
                 'section', v_sec, 'plan', v_plan.name, 'start', v_start, 'end', v_end, 'due', v_due, 'note', array_to_string(warn, '; '));
      exception when others then
        bad := bad + 1;
        res := res || jsonb_build_object('row', i, 'status', 'error', 'name', coalesce(nullif(v_name, ''), r->>'name'),
                 'note', case when sqlstate = '22007' or sqlstate = '22008' then 'A date can''t be read (use day/month/year)' else sqlerrm end);
      end;
    end loop;

    -- new members continue numbering after the highest number now in use
    update gyms set next_member_no = greatest(next_member_no,
      coalesce((select max(substring(member_code from '(\d+)$')::int) + 1 from members where gym_id = g.id and member_code like g.member_prefix || '-%'), 1))
     where id = g.id;

    if p_dry then raise exception using errcode = 'P0001', message = 'gg_import_check'; end if;
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'gg_import_check' then raise; end if;   -- a check: undo everything, keep the results
  end;
  return jsonb_build_object('dry', p_dry, 'ok', ok, 'skipped', skipped, 'errors', bad, 'rows', res);
end $$;
revoke all on function public.import_members(jsonb, boolean, text) from public, anon;
grant execute on function public.import_members(jsonb, boolean, text) to authenticated;

notify pgrst, 'reload schema';
