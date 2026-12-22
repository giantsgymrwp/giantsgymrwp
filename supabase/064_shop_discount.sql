-- =====================================================================
-- 064: Shop discounts.
--   • Offer on an item (administrator / manager): % or Rs off each, optionally until a date.
--     It is applied by itself when the item is sold.
--   • Discount on a sale (Rs or %), on top: anyone who sells can give it; a receptionist's
--     discount (or price below the offer) is notified to the administrator and manager.
--   • Each sold line keeps the list price, the offer price and what was really charged,
--     so profit stays right.
-- Needs 063. Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================

alter table public.shop_items add column if not exists offer_type  text check (offer_type in ('pct', 'rs'));
alter table public.shop_items add column if not exists offer_value numeric(10,2) check (offer_value is null or offer_value >= 0);
alter table public.shop_items add column if not exists offer_until date;

alter table public.shop_moves add column if not exists offer_price numeric(10,2);   -- price after the item's offer
alter table public.shop_moves add column if not exists discount    numeric(10,2);   -- this line's share of the sale discount (Rs)
alter table public.sales      add column if not exists discount    numeric(10,2);   -- shop: discount given on the whole sale (Rs)


-- price of one item today, after its offer
create or replace function public.shop_offer_price(i shop_items) returns numeric
language sql stable as $$
  select case
    when i.offer_type is null or coalesce(i.offer_value, 0) = 0 or (i.offer_until is not null and i.offer_until < (now() at time zone 'Asia/Karachi')::date) then i.price
    when i.offer_type = 'pct' then greatest(0, round(i.price * (1 - least(i.offer_value, 100) / 100.0)))
    else greatest(0, i.price - i.offer_value) end
$$;

/* ---------- add or edit an item: now with the offer ---------- */
create or replace function public.shop_item_save(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); v_id uuid := nullif(p->>'id', '')::uuid; i shop_items; m shop_moves; st numeric;
        o_t text := nullif(p->>'offer_type', ''); o_v numeric := nullif(p->>'offer_value', '')::numeric; o_u date := nullif(p->>'offer_until', '')::date;
begin
  if not is_boss() then raise exception 'Only the administrator or manager can add or change shop items'; end if;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Give the item a name'; end if;
  if o_t is null or coalesce(o_v, 0) = 0 then o_t := null; o_v := null; o_u := null; end if;
  if o_t = 'pct' and o_v > 100 then raise exception 'An offer can’t be more than 100%%'; end if;
  if v_id is null then
    insert into shop_items (gym_id, name, category, section, price, unit, low_at, note, offer_type, offer_value, offer_until)
    values (g, trim(p->>'name'), coalesce(nullif(p->>'category', ''), 'equipment'), nullif(p->>'section', '')::gym_section,
            coalesce((p->>'price')::numeric, 0), coalesce(nullif(trim(p->>'unit'), ''), 'pcs'), nullif(p->>'low_at', '')::numeric, nullif(trim(p->>'note'), ''), o_t, o_v, o_u)
    returning * into i;
    st := coalesce(nullif(p->>'stock', '')::numeric, 0);
    if st > 0 then
      update shop_items set stock = st where id = i.id;
      insert into shop_moves (gym_id, item_id, kind, qty, stock_after, note) values (g, i.id, 'adjust', st, st, 'Opening stock') returning * into m;
      if nullif(p->>'cost', '') is not null then insert into shop_move_costs (move_id, gym_id, unit_cost) values (m.id, g, (p->>'cost')::numeric); end if;
    end if;
  else
    update shop_items set name = trim(p->>'name'), category = coalesce(nullif(p->>'category', ''), category), section = nullif(p->>'section', '')::gym_section,
           price = coalesce((p->>'price')::numeric, price), unit = coalesce(nullif(trim(p->>'unit'), ''), unit), low_at = nullif(p->>'low_at', '')::numeric,
           note = nullif(trim(p->>'note'), ''), active = coalesce((p->>'active')::boolean, active),
           offer_type = case when p ? 'offer_type' then o_t else offer_type end,
           offer_value = case when p ? 'offer_type' then o_v else offer_value end,
           offer_until = case when p ? 'offer_type' then o_u else offer_until end
     where id = v_id and gym_id = g returning * into i;
    if not found then raise exception 'Item not found'; end if;
  end if;
  if p ? 'cost' then
    insert into shop_costs (item_id, gym_id, unit_cost, updated_at) values (i.id, g, nullif(p->>'cost', '')::numeric, now())
    on conflict (item_id) do update set unit_cost = excluded.unit_cost, updated_at = now();
  end if;
  return i.id;
end $$;

/* ---------- sell, with offers and a discount on the sale ---------- */
drop function if exists public.shop_sell(jsonb, public.payment_method, text, uuid, text, text, public.gym_section, uuid);
create or replace function public.shop_sell(p_lines jsonb, p_method public.payment_method default 'cash', p_ref text default null,
  p_member uuid default null, p_buyer text default null, p_phone text default null, p_section public.gym_section default null, p_recv uuid default null,
  p_discount numeric default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); me staff; recv staff; l jsonb; i shop_items; q numeric; pr numeric; op numeric; gross numeric := 0; total numeric;
        disc numeric := greatest(coalesce(p_discount, 0), 0); share numeric; left_disc numeric; n int := 0; k int := 0;
        descr text[] := '{}'; changed text[] := '{}'; s sales; mem members; v_sec gym_section; m shop_moves; before numeric; boss boolean;
begin
  select * into me from staff where id = auth.uid() and active and gym_id = g;
  if not found or me.role not in ('owner', 'manager', 'front_desk') then raise exception 'Only the front desk, manager or administrator can sell'; end if;
  boss := me.role in ('owner', 'manager');
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one item'; end if;
  select * into recv from staff where id = coalesce(p_recv, auth.uid()) and gym_id = g;
  if not found then select * into recv from staff where id = auth.uid(); end if;
  if p_member is not null then select * into mem from members where id = p_member and gym_id = g; end if;
  v_sec := case when me.role = 'front_desk' and me.section is not null then me.section else coalesce(p_section, mem.section) end;

  for l in select * from jsonb_array_elements(p_lines) loop
    select * into i from shop_items where id = (l->>'item')::uuid and gym_id = g for update;
    if not found or not i.active then raise exception 'An item in this sale is no longer sold'; end if;
    op := shop_offer_price(i);
    q := coalesce((l->>'qty')::numeric, 0); pr := coalesce((l->>'price')::numeric, op);
    if q <= 0 then raise exception 'Quantity for % must be more than 0', i.name; end if;
    if pr < 0 then raise exception 'Price for % cannot be below 0', i.name; end if;
    if i.stock < q then raise exception 'Only % % of % left in stock', trim(to_char(i.stock, 'FM999990.##')), i.unit, i.name; end if;
    gross := gross + q * pr; n := n + 1;
    descr := descr || (i.name || case when q <> 1 then ' ×' || trim(to_char(q, 'FM999990.##')) else '' end);
    if pr <> op then changed := changed || format('%s: Rs %s instead of Rs %s', i.name, to_char(pr, 'FM999,999,990'), to_char(op, 'FM999,999,990')); end if;
  end loop;
  if disc > gross then raise exception 'The discount (Rs %) is more than the total (Rs %)', to_char(disc, 'FM999,999,990'), to_char(gross, 'FM999,999,990'); end if;
  total := gross - disc;
  if total <= 0 then raise exception 'The total must be more than Rs 0'; end if;

  insert into sales (gym_id, kind, description, amount, discount, method, member_id, section, txn_ref, received_by, visitor_phone)
  values (g, 'shop', array_to_string(descr, ', ') || case when disc > 0 then ' · discount Rs ' || to_char(disc, 'FM999,999,990') else '' end
            || coalesce(' · ' || coalesce(mem.full_name, nullif(trim(p_buyer), '')), ''),
          total, nullif(disc, 0), p_method, p_member, v_sec, nullif(trim(p_ref), ''), recv.id, nullif(trim(p_phone), ''))
  returning * into s;

  left_disc := disc;
  for l in select * from jsonb_array_elements(p_lines) loop
    k := k + 1;
    select * into i from shop_items where id = (l->>'item')::uuid;
    op := shop_offer_price(i);
    q := (l->>'qty')::numeric; pr := coalesce((l->>'price')::numeric, op); before := i.stock;
    -- the sale discount is shared out by line value (the last line takes the rounding)
    share := case when disc = 0 then 0 when k = n then left_disc else round(disc * (q * pr) / gross, 2) end;
    left_disc := left_disc - share;
    update shop_items set stock = stock - q where id = i.id returning * into i;
    insert into shop_moves (gym_id, item_id, kind, qty, unit_price, list_price, offer_price, discount, sale_id, receipt_no, stock_after)
    values (g, i.id, 'sale', -q, round((q * pr - share) / q, 2), i.price, op, nullif(share, 0), s.id, s.receipt_no, i.stock) returning * into m;
    insert into shop_move_costs (move_id, gym_id, unit_cost) select m.id, g, c.unit_cost from shop_costs c where c.item_id = i.id;
    perform shop_low_check(i, before);
  end loop;

  if not boss and (cardinality(changed) > 0 or disc > 0) then
    perform notify(g, 'shop_price', format('Shop %s on receipt S%s', case when disc > 0 and cardinality(changed) = 0 then 'discount' else 'price changed' end, s.receipt_no),
      array_to_string(changed || case when disc > 0 then array[format('Discount Rs %s on Rs %s', to_char(disc, 'FM999,999,990'), to_char(gross, 'FM999,999,990'))] else '{}'::text[] end, '; ')
        || ' · by ' || coalesce(me.full_name, 'staff'), 'payments:today', 'shopprice:' || s.id, null, v_sec::text);
  end if;
  return to_jsonb(s);
end $$;

revoke all on function public.shop_sell(jsonb, public.payment_method, text, uuid, text, text, public.gym_section, uuid, numeric) from public, anon;
grant execute on function public.shop_sell(jsonb, public.payment_method, text, uuid, text, text, public.gym_section, uuid, numeric) to authenticated;
grant execute on function public.shop_offer_price(shop_items) to authenticated;

notify pgrst, 'reload schema';
