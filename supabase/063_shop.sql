-- =====================================================================
-- 063: Shop: gym equipment and other items the gym sells.
--   • Items with a selling price, stock and "running low at".
--   • Selling makes a normal receipt (sales, kind 'shop'): it shows in Payments, the cash
--     drawer and Close my day, and takes the items out of stock.
--   • Receptionists can sell, change the price at the sale (the administrator and manager
--     are told) and add stock when it arrives.
--   • Adding stock with a bill amount also adds the expense ("Stock for sale").
--   • A cancelled (deleted) shop receipt puts the stock back.
--   • Buying cost and profit: administrator and manager only.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================

create table if not exists public.shop_items (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  name       text not null check (length(trim(name)) > 0),
  category   text not null default 'equipment' check (category in ('equipment', 'supplement', 'drink', 'apparel', 'accessory', 'other')),
  section    public.gym_section,                         -- null = sold in both
  price      numeric(10,2) not null default 0 check (price >= 0),
  stock      numeric(10,2) not null default 0 check (stock >= 0),
  unit       text not null default 'pcs',
  low_at     numeric(10,2),                              -- warn at or below this
  active     boolean not null default true,
  note       text,
  created_by uuid default auth.uid() references public.staff(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists shop_items_gym_idx on public.shop_items (gym_id, name);

-- buying cost per unit (latest): administrator / manager only
create table if not exists public.shop_costs (
  item_id    uuid primary key references public.shop_items(id) on delete cascade,
  gym_id     uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  unit_cost  numeric(10,2),
  updated_at timestamptz not null default now()
);

-- every stock change: in (bought), sale, return (sale cancelled), adjust (counted / opening)
create table if not exists public.shop_moves (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  item_id     uuid not null references public.shop_items(id) on delete cascade,
  kind        text not null check (kind in ('in', 'sale', 'return', 'adjust')),
  qty         numeric(10,2) not null,                   -- + into stock, − out of stock
  unit_price  numeric(10,2),                            -- sales: price charged
  list_price  numeric(10,2),                            -- sales: price on the list at the time
  sale_id     uuid references public.sales(id) on delete set null,
  receipt_no  bigint,
  expense_id  uuid references public.expenses(id) on delete set null,
  stock_after numeric(10,2),
  note        text,
  by_staff    uuid default auth.uid() references public.staff(id) on delete set null,
  at          timestamptz not null default now()
);
create index if not exists shop_moves_gym_idx on public.shop_moves (gym_id, at desc);
create index if not exists shop_moves_sale_idx on public.shop_moves (sale_id);

-- cost of each move (for profit): administrator / manager only
create table if not exists public.shop_move_costs (
  move_id   uuid primary key references public.shop_moves(id) on delete cascade,
  gym_id    uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  unit_cost numeric(10,2)
);

-- shop receipts
do $$ begin
  alter table public.sales drop constraint if exists sales_kind_check;
  alter table public.sales add constraint sales_kind_check check (kind in ('personal_training', 'supplement', 'day_pass', 'locker', 'merchandise', 'other', 'member_plus', 'shop'));
end $$;

alter table public.shop_items      enable row level security;
alter table public.shop_costs      enable row level security;
alter table public.shop_moves      enable row level security;
alter table public.shop_move_costs enable row level security;

create or replace function public.shop_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff s where s.id = auth.uid() and s.active and s.role in ('owner', 'manager', 'front_desk'))
$$;
grant execute on function public.shop_staff() to authenticated;

drop policy if exists shop_items_read on public.shop_items;   drop policy if exists shop_items_write on public.shop_items;
create policy shop_items_read  on public.shop_items for select to authenticated using (gym_id = my_gym_id() and shop_staff());
create policy shop_items_write on public.shop_items for all to authenticated using (gym_id = my_gym_id() and is_boss()) with check (gym_id = my_gym_id() and is_boss());
drop policy if exists shop_costs_all on public.shop_costs;
create policy shop_costs_all on public.shop_costs for all to authenticated using (gym_id = my_gym_id() and is_boss()) with check (gym_id = my_gym_id() and is_boss());
drop policy if exists shop_moves_read on public.shop_moves;
create policy shop_moves_read on public.shop_moves for select to authenticated using (gym_id = my_gym_id() and shop_staff());
drop policy if exists shop_move_costs_read on public.shop_move_costs;
create policy shop_move_costs_read on public.shop_move_costs for select to authenticated using (gym_id = my_gym_id() and is_boss());

insert into public.notification_kinds (kind, default_roles, personal)
values ('shop_price', '{owner,manager}', false), ('shop_low', '{owner,manager}', false)
on conflict (kind) do nothing;

-- tell the bosses when an item reaches its low mark
create or replace function public.shop_low_check(i shop_items, before numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if i.low_at is not null and i.stock <= i.low_at and before > i.low_at then
    perform notify(i.gym_id, 'shop_low', format('%s running low', i.name),
      format('%s %s left (warn at %s)', trim(to_char(i.stock, 'FM999990.##')), i.unit, trim(to_char(i.low_at, 'FM999990.##'))),
      'shop', 'shoplow:' || i.id || ':' || to_char(now(), 'YYYYMMDD'), null, i.section::text);
  end if;
end $$;

/* ---------- add or edit an item (administrator / manager) ---------- */
create or replace function public.shop_item_save(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); v_id uuid := nullif(p->>'id', '')::uuid; i shop_items; m shop_moves; st numeric;
begin
  if not is_boss() then raise exception 'Only the administrator or manager can add or change shop items'; end if;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Give the item a name'; end if;
  if v_id is null then
    insert into shop_items (gym_id, name, category, section, price, unit, low_at, note)
    values (g, trim(p->>'name'), coalesce(nullif(p->>'category', ''), 'equipment'), nullif(p->>'section', '')::gym_section,
            coalesce((p->>'price')::numeric, 0), coalesce(nullif(trim(p->>'unit'), ''), 'pcs'), nullif(p->>'low_at', '')::numeric, nullif(trim(p->>'note'), ''))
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
           note = nullif(trim(p->>'note'), ''), active = coalesce((p->>'active')::boolean, active)
     where id = v_id and gym_id = g returning * into i;
    if not found then raise exception 'Item not found'; end if;
  end if;
  if p ? 'cost' then
    insert into shop_costs (item_id, gym_id, unit_cost, updated_at) values (i.id, g, nullif(p->>'cost', '')::numeric, now())
    on conflict (item_id) do update set unit_cost = excluded.unit_cost, updated_at = now();
  end if;
  return i.id;
end $$;

/* ---------- sell: one receipt for one or more items ---------- */
-- p_lines: [{"item": uuid, "qty": 2, "price": 1500}, …]
create or replace function public.shop_sell(p_lines jsonb, p_method public.payment_method default 'cash', p_ref text default null,
  p_member uuid default null, p_buyer text default null, p_phone text default null, p_section public.gym_section default null, p_recv uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); me staff; recv staff; l jsonb; i shop_items; q numeric; pr numeric; total numeric := 0;
        descr text[] := '{}'; changed text[] := '{}'; s sales; mem members; v_sec gym_section; m shop_moves; before numeric;
begin
  select * into me from staff where id = auth.uid() and active and gym_id = g;
  if not found or me.role not in ('owner', 'manager', 'front_desk') then raise exception 'Only the front desk, manager or administrator can sell'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one item'; end if;
  select * into recv from staff where id = coalesce(p_recv, auth.uid()) and gym_id = g;
  if not found then select * into recv from staff where id = auth.uid(); end if;
  if p_member is not null then select * into mem from members where id = p_member and gym_id = g; end if;
  v_sec := case when me.role = 'front_desk' and me.section is not null then me.section else coalesce(p_section, mem.section) end;

  -- check everything first, so a sale is all or nothing
  for l in select * from jsonb_array_elements(p_lines) loop
    select * into i from shop_items where id = (l->>'item')::uuid and gym_id = g for update;
    if not found or not i.active then raise exception 'An item in this sale is no longer sold'; end if;
    q := coalesce((l->>'qty')::numeric, 0); pr := coalesce((l->>'price')::numeric, i.price);
    if q <= 0 then raise exception 'Quantity for % must be more than 0', i.name; end if;
    if pr < 0 then raise exception 'Price for % cannot be below 0', i.name; end if;
    if i.stock < q then raise exception 'Only % % of % left in stock', trim(to_char(i.stock, 'FM999990.##')), i.unit, i.name; end if;
    total := total + q * pr;
    descr := descr || (i.name || case when q <> 1 then ' ×' || trim(to_char(q, 'FM999990.##')) else '' end);
    if pr <> i.price then changed := changed || format('%s: Rs %s instead of Rs %s', i.name, to_char(pr, 'FM999,999,990'), to_char(i.price, 'FM999,999,990')); end if;
  end loop;
  if total <= 0 then raise exception 'The total must be more than Rs 0'; end if;

  insert into sales (gym_id, kind, description, amount, method, member_id, section, txn_ref, received_by, visitor_phone)
  values (g, 'shop', array_to_string(descr, ', ') || coalesce(' · ' || coalesce(mem.full_name, nullif(trim(p_buyer), '')), ''), total, p_method,
          p_member, v_sec, nullif(trim(p_ref), ''), recv.id, nullif(trim(p_phone), ''))
  returning * into s;

  for l in select * from jsonb_array_elements(p_lines) loop
    select * into i from shop_items where id = (l->>'item')::uuid;
    q := (l->>'qty')::numeric; pr := coalesce((l->>'price')::numeric, i.price); before := i.stock;
    update shop_items set stock = stock - q where id = i.id returning * into i;
    insert into shop_moves (gym_id, item_id, kind, qty, unit_price, list_price, sale_id, receipt_no, stock_after)
    values (g, i.id, 'sale', -q, pr, i.price, s.id, s.receipt_no, i.stock) returning * into m;
    insert into shop_move_costs (move_id, gym_id, unit_cost) select m.id, g, c.unit_cost from shop_costs c where c.item_id = i.id;
    perform shop_low_check(i, before);
  end loop;

  if cardinality(changed) > 0 and me.role not in ('owner', 'manager') then
    perform notify(g, 'shop_price', format('Shop price changed on receipt S%s', s.receipt_no),
      array_to_string(changed, '; ') || ' · by ' || coalesce(me.full_name, 'staff'), 'payments:today', 'shopprice:' || s.id, null, v_sec::text);
  end if;
  return to_jsonb(s);
end $$;

/* ---------- stock arrived ---------- */
create or replace function public.shop_stock_in(p_item uuid, p_qty numeric, p_bill numeric default null, p_from_drawer boolean default true,
  p_method public.payment_method default 'cash', p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); me staff; i shop_items; e expenses; m shop_moves;
begin
  select * into me from staff where id = auth.uid() and active and gym_id = g;
  if not found or me.role not in ('owner', 'manager', 'front_desk') then raise exception 'Only the front desk, manager or administrator can add stock'; end if;
  if coalesce(p_qty, 0) <= 0 then raise exception 'How many arrived? It must be more than 0'; end if;
  select * into i from shop_items where id = p_item and gym_id = g for update;
  if not found then raise exception 'Item not found'; end if;
  if coalesce(p_bill, 0) > 0 then
    insert into expenses (gym_id, category, amount, method, from_drawer, note, section, created_by)
    values (g, 'stock', p_bill, coalesce(p_method, 'cash'), coalesce(p_from_drawer, true),
            format('Shop stock: %s ×%s', i.name, trim(to_char(p_qty, 'FM999990.##'))) || coalesce(' · ' || nullif(trim(p_note), ''), ''),
            coalesce(case when me.role = 'front_desk' then me.section end, i.section), auth.uid())
    returning * into e;
    insert into shop_costs (item_id, gym_id, unit_cost, updated_at) values (i.id, g, round(p_bill / p_qty, 2), now())
    on conflict (item_id) do update set unit_cost = excluded.unit_cost, updated_at = now();
  end if;
  update shop_items set stock = stock + p_qty where id = i.id returning * into i;
  insert into shop_moves (gym_id, item_id, kind, qty, expense_id, stock_after, note)
  values (g, i.id, 'in', p_qty, e.id, i.stock, nullif(trim(p_note), '')) returning * into m;
  if coalesce(p_bill, 0) > 0 then insert into shop_move_costs (move_id, gym_id, unit_cost) values (m.id, g, round(p_bill / p_qty, 2)); end if;
  return jsonb_build_object('stock', i.stock, 'expense', e.id);
end $$;

/* ---------- counted stock (administrator / manager) ---------- */
create or replace function public.shop_adjust(p_item uuid, p_count numeric, p_note text default null) returns numeric
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); i shop_items; d numeric; before numeric;
begin
  if not is_boss() then raise exception 'Only the administrator or manager can correct the stock count'; end if;
  if p_count is null or p_count < 0 then raise exception 'Enter the number you counted'; end if;
  select * into i from shop_items where id = p_item and gym_id = g for update;
  if not found then raise exception 'Item not found'; end if;
  d := p_count - i.stock; before := i.stock;
  if d = 0 then return i.stock; end if;
  update shop_items set stock = p_count where id = i.id returning * into i;
  insert into shop_moves (gym_id, item_id, kind, qty, stock_after, note) values (g, i.id, 'adjust', d, i.stock, coalesce(nullif(trim(p_note), ''), 'Stock counted'));
  perform shop_low_check(i, before);
  return i.stock;
end $$;

/* ---------- a shop receipt deleted / cancelled: stock goes back ---------- */
create or replace function public.shop_sale_gone() returns trigger
language plpgsql security definer set search_path = public as $$
declare m shop_moves; i shop_items;
begin
  if old.kind <> 'shop' then return old; end if;
  for m in select * from shop_moves where sale_id = old.id and kind = 'sale' loop
    update shop_items set stock = stock - m.qty where id = m.item_id returning * into i;
    insert into shop_moves (gym_id, item_id, kind, qty, unit_price, receipt_no, stock_after, note)
    values (old.gym_id, m.item_id, 'return', -m.qty, m.unit_price, old.receipt_no, i.stock, format('Receipt S%s cancelled', old.receipt_no));
  end loop;
  return old;
end $$;
drop trigger if exists sales_shop_gone on public.sales;
create trigger sales_shop_gone before delete on public.sales for each row execute function public.shop_sale_gone();

revoke all on function public.shop_item_save(jsonb), public.shop_sell(jsonb, public.payment_method, text, uuid, text, text, public.gym_section, uuid),
  public.shop_stock_in(uuid, numeric, numeric, boolean, public.payment_method, text), public.shop_adjust(uuid, numeric, text),
  public.shop_low_check(shop_items, numeric) from public, anon;
grant execute on function public.shop_item_save(jsonb), public.shop_sell(jsonb, public.payment_method, text, uuid, text, text, public.gym_section, uuid),
  public.shop_stock_in(uuid, numeric, numeric, boolean, public.payment_method, text), public.shop_adjust(uuid, numeric, text) to authenticated;

notify pgrst, 'reload schema';
