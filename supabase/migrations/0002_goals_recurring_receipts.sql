-- Stat Trax: recurring entries, goals, and private receipt photos.
-- Only adds to the financial core. Existing rows are not changed.

-- A bill, pay or transfer that repeats. The app records it as an ordinary transaction on each due date.
create table public.recurring_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  type text not null check (type in ('expense','income','transfer','investment_contribution','debt_repayment')),
  -- Where the money leaves from, or for income, where it arrives.
  account_id uuid not null references public.accounts (id) on delete restrict,
  to_account_id uuid references public.accounts (id) on delete restrict,
  amount_cents bigint not null check (amount_cents > 0 and amount_cents < 10000000000000),
  category_id uuid references public.categories (id) on delete set null,
  income_source_id uuid references public.income_sources (id) on delete set null,
  notes text not null default '',
  frequency text not null check (frequency in ('weekly','biweekly','monthly','quarterly','yearly')),
  -- Every due date is counted from this one.
  start_date date not null,
  end_date date,
  paused boolean not null default false,
  -- Everything due up to and including this date has been dealt with, so a deleted entry never comes back.
  recorded_through date,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ends_after_it_starts check (end_date is null or end_date >= start_date),
  constraint two_accounts_when_moving check (
    (type in ('expense','income') and to_account_id is null)
    or (type not in ('expense','income') and to_account_id is not null and to_account_id <> account_id))
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  target_cents bigint not null check (target_cents > 0 and target_cents < 10000000000000),
  target_date date,
  notes text not null default '',
  sort_order integer not null default 0,
  -- A finished goal keeps its history but no longer holds any money.
  archived_at timestamptz,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Money set aside for a goal (positive) or released from it (negative), in the account's currency.
-- It never leaves the account, so balances and net worth are unaffected.
create table public.goal_moves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  goal_id uuid not null references public.goals (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete restrict,
  amount_cents bigint not null check (amount_cents <> 0 and abs(amount_cents) < 10000000000000),
  move_date date not null,
  notes text not null default '',
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.transactions
  add column recurring_id uuid references public.recurring_items (id) on delete set null,
  add column receipt_path text;

create index recurring_items_user on public.recurring_items (user_id);
create index recurring_items_account on public.recurring_items (account_id);
create index recurring_items_to_account on public.recurring_items (to_account_id);
create index recurring_items_category on public.recurring_items (category_id);
create index recurring_items_source on public.recurring_items (income_source_id);
create index goals_user on public.goals (user_id);
create index goal_moves_user on public.goal_moves (user_id);
create index goal_moves_goal on public.goal_moves (goal_id);
create index goal_moves_account on public.goal_moves (account_id);
create index transactions_recurring on public.transactions (recurring_id);

do $$
declare t text;
begin
  foreach t in array array['recurring_items','goals','goal_moves'] loop
    execute format('create trigger touch before update on public.%I
      for each row execute function public.touch_updated_at()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "owner only" on public.%I for all to authenticated
      using (user_id = (select auth.uid()) and exists (select 1 from public.app_owner o where o.user_id = (select auth.uid())))
      with check (user_id = (select auth.uid()) and exists (select 1 from public.app_owner o where o.user_id = (select auth.uid())))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- As before, with the two new columns.
create or replace function public.save_batch(p_rows jsonb, p_delete uuid[] default '{}', p_import jsonb default null)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.transactions where id = any (p_delete);
  if p_import is not null then
    insert into public.imports (id, account_id, filename, row_count, imported_count, duplicate_count)
    values ((p_import->>'id')::uuid, (p_import->>'account_id')::uuid, p_import->>'filename',
            (p_import->>'row_count')::int, (p_import->>'imported_count')::int, (p_import->>'duplicate_count')::int);
  end if;
  insert into public.transactions (id, account_id, txn_date, merchant, description, amount_cents, type,
    category_id, income_source_id, gross_cents, deductions_cents, transfer_group,
    is_fixed, is_essential, is_recurring, is_planned, notes, tags, import_id, import_key, is_sample,
    recurring_id, receipt_path)
  select coalesce(r.id, gen_random_uuid()), r.account_id, r.txn_date, coalesce(r.merchant, ''),
    coalesce(r.description, ''), r.amount_cents, r.type, r.category_id, r.income_source_id, r.gross_cents,
    r.deductions_cents, r.transfer_group, r.is_fixed, r.is_essential, r.is_recurring, r.is_planned,
    coalesce(r.notes, ''), coalesce(r.tags, '{}'), r.import_id, r.import_key, coalesce(r.is_sample, false),
    r.recurring_id, r.receipt_path
  from jsonb_to_recordset(p_rows) as r(id uuid, account_id uuid, txn_date date, merchant text, description text,
    amount_cents bigint, type text, category_id uuid, income_source_id uuid, gross_cents bigint,
    deductions_cents bigint, transfer_group uuid, is_fixed boolean, is_essential boolean, is_recurring boolean,
    is_planned boolean, notes text, tags text[], import_id uuid, import_key text, is_sample boolean,
    recurring_id uuid, receipt_path text);
end $$;

-- Records what is due and moves recorded_through forward in one step. If another device got there first,
-- recorded_through no longer matches and nothing is saved, so an entry can't be recorded twice.
create function public.record_recurring(p_id uuid, p_from date, p_through date, p_rows jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.recurring_items set recorded_through = p_through
    where id = p_id and not paused and recorded_through is not distinct from p_from;
  if not found then return false; end if;
  perform public.save_batch(p_rows);
  return true;
end $$;
revoke all on function public.record_recurring(uuid, date, date, jsonb) from public, anon;
grant execute on function public.record_recurring(uuid, date, date, jsonb) to authenticated;

create or replace function public.remove_sample_data() returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from public.transactions t join public.accounts a on a.id = t.account_id
             where a.is_sample and not t.is_sample) then
    raise exception 'Some of your own transactions are in sample accounts. Move or delete them first.';
  end if;
  delete from public.transactions where is_sample;
  delete from public.imports where is_sample;
  delete from public.balance_snapshots where is_sample;
  delete from public.category_rules where is_sample;
  -- Anything that draws on a sample account goes with it, because the money was fictional.
  delete from public.recurring_items r where r.is_sample
    or exists (select 1 from public.accounts a where a.is_sample and a.id in (r.account_id, r.to_account_id));
  delete from public.goal_moves m where m.is_sample
    or exists (select 1 from public.accounts a where a.is_sample and a.id = m.account_id);
  delete from public.goals where is_sample;
  delete from public.income_sources where is_sample;
  delete from public.accounts where is_sample;
end $$;

-- As before, with the new tables. A backup made before they existed simply has none of them.
create or replace function public.restore_backup(p jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from public.accounts) or exists (select 1 from public.transactions) then
    raise exception 'A backup can only be restored when there are no accounts or transactions.';
  end if;
  delete from public.category_rules where true;
  delete from public.recurring_items where true;
  delete from public.goals where true;
  delete from public.income_sources where true;
  delete from public.import_profiles where true;
  delete from public.categories where parent_id is not null;
  delete from public.categories where true;
  insert into public.accounts select * from jsonb_populate_recordset(null::public.accounts, p->'accounts');
  insert into public.categories select * from jsonb_populate_recordset(null::public.categories, p->'categories');
  insert into public.income_sources select * from jsonb_populate_recordset(null::public.income_sources, p->'income_sources');
  insert into public.import_profiles select * from jsonb_populate_recordset(null::public.import_profiles, p->'import_profiles');
  insert into public.imports select * from jsonb_populate_recordset(null::public.imports, p->'imports');
  insert into public.recurring_items select * from jsonb_populate_recordset(null::public.recurring_items, p->'recurring_items');
  insert into public.transactions select * from jsonb_populate_recordset(null::public.transactions, p->'transactions');
  insert into public.balance_snapshots select * from jsonb_populate_recordset(null::public.balance_snapshots, p->'balance_snapshots');
  insert into public.category_rules select * from jsonb_populate_recordset(null::public.category_rules, p->'category_rules');
  insert into public.goals select * from jsonb_populate_recordset(null::public.goals, p->'goals');
  insert into public.goal_moves select * from jsonb_populate_recordset(null::public.goal_moves, p->'goal_moves');
  insert into public.app_settings select * from jsonb_populate_recordset(null::public.app_settings, p->'app_settings')
    on conflict (user_id) do update set data = excluded.data;
end $$;

-- Receipt photos: a private bucket. Each file sits in a folder named after the owner's id.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 3145728, array['image/jpeg']);

create policy "receipts: owner reads" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.app_owner o where o.user_id = (select auth.uid())));
create policy "receipts: owner adds" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.app_owner o where o.user_id = (select auth.uid())));
create policy "receipts: owner deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.app_owner o where o.user_id = (select auth.uid())));
