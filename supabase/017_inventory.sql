-- =====================================================================
-- Giants Gym: Inventory (machines, weights, attachments, consumables …)
--   • Every staff member (administrator, manager, receptionists, trainers)
--     can see the inventory, add items, report a problem, update stock
--     and say something needs to be bought.
--   • Only the administrator or manager deletes items or changes the cost.
--   • Every change is kept in a history ("Treadmill 2: Good → Out of order, belt torn — Ahmed").
--   • Problems show on the dashboard under "Needs attention" and ring the bell.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-016 first. Safe to run again.)
-- =====================================================================

create table if not exists public.inventory_items (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  name           text not null check (length(trim(name)) > 0),
  category       text not null default 'machine' check (category in ('cardio', 'machine', 'free_weights', 'attachment', 'accessory', 'consumable', 'furniture', 'electronics', 'other')),
  section        public.gym_section,                   -- null = both / shared
  location       text,                                 -- e.g. "Upstairs", "Near the mirrors"
  brand          text,
  quantity       numeric(10,2) not null default 1 check (quantity >= 0),
  unit           text not null default 'pcs',
  min_quantity   numeric(10,2),                        -- for consumables: buy more at or below this
  condition      text not null default 'good' check (condition in ('new', 'good', 'fair', 'needs_repair', 'out_of_order', 'retired')),
  needs_purchase boolean not null default false,
  purchase_note  text,                                 -- what / how many to buy
  cost           numeric(10,2),                        -- price paid (administrator / manager)
  bought_on      date,
  notes          text,
  photo_path     text,                                 -- in the private 'paper-forms' bucket
  last_checked_at timestamptz,
  last_checked_by uuid references public.staff(id) on delete set null,
  created_by     uuid default auth.uid() references public.staff(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists inventory_items_gym_idx on public.inventory_items (gym_id, category, name);

create table if not exists public.inventory_log (
  id       uuid primary key default gen_random_uuid(),
  gym_id   uuid not null references public.gyms(id) on delete cascade,
  item_id  uuid not null references public.inventory_items(id) on delete cascade,
  what     text not null,          -- 'added', 'condition', 'quantity', 'buy', 'bought', 'checked', 'edited'
  old_val  text,
  new_val  text,
  note     text,
  by_staff uuid references public.staff(id) on delete set null,
  at       timestamptz not null default now()
);
create index if not exists inventory_log_item_idx on public.inventory_log (item_id, at desc);

-- Keep the history, and stop non-bosses from changing the cost
create or replace function public.track_inventory() returns trigger
language plpgsql security definer set search_path = public as $$
declare note text := nullif(current_setting('gg.inv_note', true), '');
begin
  if tg_op = 'INSERT' then
    insert into inventory_log (gym_id, item_id, what, new_val, by_staff) values (new.gym_id, new.id, 'added', new.condition, auth.uid());
    return new;
  end if;
  if auth.uid() is not null and not is_boss() and (new.cost is distinct from old.cost or new.bought_on is distinct from old.bought_on) then
    raise exception 'Only the administrator or manager can change the cost';
  end if;
  new.updated_at := now();
  if new.condition is distinct from old.condition then
    insert into inventory_log (gym_id, item_id, what, old_val, new_val, note, by_staff) values (new.gym_id, new.id, 'condition', old.condition, new.condition, note, auth.uid());
  end if;
  if new.quantity is distinct from old.quantity then
    insert into inventory_log (gym_id, item_id, what, old_val, new_val, note, by_staff) values (new.gym_id, new.id, 'quantity', old.quantity::text, new.quantity::text, note, auth.uid());
  end if;
  if new.needs_purchase and not old.needs_purchase then
    insert into inventory_log (gym_id, item_id, what, new_val, note, by_staff) values (new.gym_id, new.id, 'buy', new.purchase_note, note, auth.uid());
  elsif old.needs_purchase and not new.needs_purchase then
    insert into inventory_log (gym_id, item_id, what, note, by_staff) values (new.gym_id, new.id, 'bought', note, auth.uid());
  end if;
  if new.last_checked_at is distinct from old.last_checked_at and new.condition is not distinct from old.condition and new.quantity is not distinct from old.quantity then
    insert into inventory_log (gym_id, item_id, what, note, by_staff) values (new.gym_id, new.id, 'checked', note, auth.uid());
  end if;
  return new;
end $$;
drop trigger if exists inventory_items_track on public.inventory_items;
create trigger inventory_items_track before update on public.inventory_items for each row execute function public.track_inventory();
drop trigger if exists inventory_items_added on public.inventory_items;
create trigger inventory_items_added after insert on public.inventory_items for each row execute function public.track_inventory();

-- Change an item with a note that goes into the history (one call from the app)
create or replace function public.inventory_update(p_item uuid, p_changes jsonb, p_note text default null) returns void
language plpgsql security invoker set search_path = public as $$
begin
  perform set_config('gg.inv_note', coalesce(p_note, ''), true);
  update inventory_items i set
    condition      = coalesce(p_changes->>'condition', i.condition),
    quantity       = coalesce((p_changes->>'quantity')::numeric, i.quantity),
    needs_purchase = coalesce((p_changes->>'needs_purchase')::boolean, i.needs_purchase),
    purchase_note  = case when p_changes ? 'purchase_note' then nullif(p_changes->>'purchase_note', '') else i.purchase_note end,
    last_checked_at = case when (p_changes->>'checked')::boolean then now() else i.last_checked_at end,
    last_checked_by = case when (p_changes->>'checked')::boolean then auth.uid() else i.last_checked_by end
  where i.id = p_item;
  if not found then raise exception 'Item not found'; end if;
  perform set_config('gg.inv_note', '', true);
end $$;

alter table public.inventory_items enable row level security;
alter table public.inventory_log   enable row level security;

drop policy if exists inv_read on public.inventory_items;   drop policy if exists inv_insert on public.inventory_items;
drop policy if exists inv_update on public.inventory_items; drop policy if exists inv_delete on public.inventory_items;
create policy inv_read   on public.inventory_items for select to authenticated using (gym_id = my_gym_id() and is_staff());
create policy inv_insert on public.inventory_items for insert to authenticated with check (gym_id = my_gym_id() and is_staff());
create policy inv_update on public.inventory_items for update to authenticated using (gym_id = my_gym_id() and is_staff()) with check (gym_id = my_gym_id());
create policy inv_delete on public.inventory_items for delete to authenticated using (gym_id = my_gym_id() and is_boss());

drop policy if exists invlog_read on public.inventory_log;
create policy invlog_read on public.inventory_log for select to authenticated using (gym_id = my_gym_id() and is_staff());

grant select, insert, update, delete on public.inventory_items to authenticated;
grant select on public.inventory_log to authenticated;
grant all on public.inventory_items, public.inventory_log to service_role;
grant execute on function public.inventory_update(uuid, jsonb, text) to authenticated;

-- Bell: something broke, ran low, or needs buying (if 012 was run)
do $do$ begin
  if to_regclass('public.notification_kinds') is null then return; end if;
  insert into public.notification_kinds (kind, default_roles, personal) values ('inventory_issue', '{owner,manager}', false)
  on conflict (kind) do update set default_roles = excluded.default_roles;

  create or replace function public.notify_inventory() returns trigger
  language plpgsql security definer set search_path = public as $f$
  declare who text := coalesce((select full_name from staff where id = auth.uid()), 'staff');
          note text := nullif(current_setting('gg.inv_note', true), '');
  begin
    if new.condition in ('needs_repair', 'out_of_order') and old.condition is distinct from new.condition then
      perform notify(new.gym_id, 'inventory_issue', case when new.condition = 'out_of_order' then 'Out of order: ' else 'Needs repair: ' end || new.name,
        format('Reported by %s%s', who, coalesce(' · ' || note, '')), 'inventory', 'inv:' || new.id || ':' || new.condition || ':' || now(), null, new.section::text);
    end if;
    if new.needs_purchase and not old.needs_purchase then
      perform notify(new.gym_id, 'inventory_issue', 'To buy: ' || new.name,
        format('%s · asked by %s', coalesce(new.purchase_note, 'needs buying'), who), 'inventory', 'invbuy:' || new.id || ':' || now(), null, new.section::text);
    end if;
    if new.min_quantity is not null and new.quantity <= new.min_quantity and old.quantity > new.min_quantity then
      perform notify(new.gym_id, 'inventory_issue', 'Running low: ' || new.name,
        format('%s %s left (keep %s)', trim(to_char(new.quantity, 'FM999990.##')), new.unit, trim(to_char(new.min_quantity, 'FM999990.##'))), 'inventory', 'invlow:' || new.id || ':' || now(), null, new.section::text);
    end if;
    return new;
  end $f$;
  drop trigger if exists inventory_items_notify on public.inventory_items;
  create trigger inventory_items_notify after update on public.inventory_items for each row execute function public.notify_inventory();
end $do$;

-- Done. You should see "Success. No rows returned".
