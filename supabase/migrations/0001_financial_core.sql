-- Stat Trax: financial core.
--
-- Conventions
--   * Money is an integer number of cents (bigint). No floating point anywhere.
--   * Amounts are signed by their effect on the account: money in is positive, money out is negative.
--   * Liability balances are negative (owing $500 is -50000), so net worth is a plain sum.
--   * Only the single user recorded in app_owner can read or write anything.

create table public.app_owner (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users (id) on delete cascade
);
alter table public.app_owner enable row level security;
create policy "owner reads own row" on public.app_owner
  for select to authenticated using (user_id = (select auth.uid()));

-- Claims the app for the existing login, only when there is exactly one.
insert into public.app_owner (user_id)
select id from auth.users where (select count(*) from auth.users) = 1;

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  institution text not null default '',
  type text not null check (type in ('chequing','savings','credit_card','tfsa','fhsa','rrsp','dcpp',
    'investment','vehicle_loan','mortgage','other_asset','other_liability')),
  opening_balance_cents bigint not null default 0,
  opening_date date not null,
  currency text not null default 'CAD' check (currency ~ '^[A-Z]{3}$'),
  is_liability boolean not null,
  accessibility text not null check (accessibility in ('cash','investment','non_liquid','restricted','liability')),
  counts_against_liquid boolean not null default true,
  notes text not null default '',
  sort_order integer not null default 0,
  archived_at timestamptz,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint liability_matches_accessibility check (is_liability = (accessibility = 'liability'))
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id uuid references public.categories (id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 80),
  kind text not null default 'expense' check (kind in ('expense','income')),
  is_fixed boolean not null default false,
  is_essential boolean not null default false,
  is_recurring boolean not null default false,
  is_planned boolean not null default false,
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint not_own_parent check (parent_id is distinct from id)
);
create unique index categories_unique_name on public.categories
  (user_id, kind, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

create table public.income_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  kind text not null check (kind in ('employment','overtime','bonus','business','side','investment','other')),
  schedule text not null check (schedule in ('weekly','biweekly','monthly','custom','irregular')),
  interval_days integer check (interval_days between 1 and 366),
  anchor_date date,
  expected_net_cents bigint check (expected_net_cents >= 0),
  archived_at timestamptz,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint custom_needs_interval check (schedule <> 'custom' or interval_days is not null),
  constraint recurring_needs_anchor check (schedule = 'irregular' or anchor_date is not null)
);

create table public.import_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  account_id uuid references public.accounts (id) on delete set null,
  config jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  filename text not null,
  row_count integer not null,
  imported_count integer not null,
  duplicate_count integer not null default 0,
  is_sample boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete restrict,
  txn_date date not null,
  merchant text not null default '',
  description text not null default '',
  amount_cents bigint not null check (amount_cents <> 0 and abs(amount_cents) < 10000000000000),
  type text not null check (type in ('income','expense','transfer','investment_contribution','refund',
    'debt_repayment','interest','balance_adjustment')),
  category_id uuid references public.categories (id) on delete set null,
  income_source_id uuid references public.income_sources (id) on delete set null,
  gross_cents bigint check (gross_cents > 0),
  deductions_cents bigint check (deductions_cents >= 0),
  -- Both sides of a transfer, and a loan payment's interest charge, share one transfer_group.
  transfer_group uuid,
  -- Null means "use the category's setting".
  is_fixed boolean,
  is_essential boolean,
  is_recurring boolean,
  is_planned boolean,
  notes text not null default '',
  tags text[] not null default '{}',
  import_id uuid references public.imports (id) on delete cascade,
  -- Fingerprint of the original bank row, so later edits don't defeat duplicate detection.
  import_key text,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sign_matches_type check (
    case type when 'income' then amount_cents > 0
              when 'refund' then amount_cents > 0
              when 'expense' then amount_cents < 0
              else true end),
  constraint gross_less_deductions_is_net check (
    (gross_cents is null and deductions_cents is null)
    or (gross_cents is not null and deductions_cents is not null
        and type = 'income' and gross_cents - deductions_cents = amount_cents))
);

create table public.balance_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  as_of date not null,
  balance_cents bigint not null,
  kind text not null check (kind in ('reconciliation','valuation')),
  notes text not null default '',
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, as_of)
);

create table public.category_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  field text not null default 'either' check (field in ('merchant','description','either')),
  match text not null default 'contains' check (match in ('contains','equals','starts_with')),
  pattern text not null check (length(btrim(pattern)) between 1 and 200),
  category_id uuid not null references public.categories (id) on delete cascade,
  set_type text check (set_type in ('income','expense','transfer','investment_contribution','refund',
    'debt_repayment','interest','balance_adjustment')),
  set_merchant text,
  priority integer not null default 100,
  enabled boolean not null default true,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.app_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index accounts_user on public.accounts (user_id);
create index categories_parent on public.categories (parent_id);
create index income_sources_user on public.income_sources (user_id);
create index import_profiles_user on public.import_profiles (user_id);
create index import_profiles_account on public.import_profiles (account_id);
create index imports_user on public.imports (user_id);
create index imports_account on public.imports (account_id);
create index transactions_user_date on public.transactions (user_id, txn_date desc, id);
create index transactions_account_date on public.transactions (account_id, txn_date);
create index transactions_category on public.transactions (category_id);
create index transactions_income_source on public.transactions (income_source_id);
create index transactions_group on public.transactions (transfer_group);
create index transactions_import on public.transactions (import_id);
create index transactions_import_key on public.transactions (account_id, import_key);
create index snapshots_user on public.balance_snapshots (user_id);
create index rules_user on public.category_rules (user_id);
create index rules_category on public.category_rules (category_id);

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.touch_updated_at() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['accounts','categories','income_sources','import_profiles','transactions',
                           'balance_snapshots','category_rules','app_settings'] loop
    execute format('create trigger touch before update on public.%I
      for each row execute function public.touch_updated_at()', t);
  end loop;
  foreach t in array array['accounts','categories','income_sources','import_profiles','imports','transactions',
                           'balance_snapshots','category_rules','app_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "owner only" on public.%I for all to authenticated
      using (user_id = (select auth.uid()) and exists (select 1 from public.app_owner o where o.user_id = (select auth.uid())))
      with check (user_id = (select auth.uid()) and exists (select 1 from public.app_owner o where o.user_id = (select auth.uid())))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
revoke all on public.app_owner from anon, authenticated;
grant select on public.app_owner to authenticated;

-- Replaces a set of transactions in one step, so a transfer can never be half saved
-- and an import is recorded completely or not at all.
create function public.save_batch(p_rows jsonb, p_delete uuid[] default '{}', p_import jsonb default null)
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
    is_fixed, is_essential, is_recurring, is_planned, notes, tags, import_id, import_key, is_sample)
  select coalesce(r.id, gen_random_uuid()), r.account_id, r.txn_date, coalesce(r.merchant, ''),
    coalesce(r.description, ''), r.amount_cents, r.type, r.category_id, r.income_source_id, r.gross_cents,
    r.deductions_cents, r.transfer_group, r.is_fixed, r.is_essential, r.is_recurring, r.is_planned,
    coalesce(r.notes, ''), coalesce(r.tags, '{}'), r.import_id, r.import_key, coalesce(r.is_sample, false)
  from jsonb_to_recordset(p_rows) as r(id uuid, account_id uuid, txn_date date, merchant text, description text,
    amount_cents bigint, type text, category_id uuid, income_source_id uuid, gross_cents bigint,
    deductions_cents bigint, transfer_group uuid, is_fixed boolean, is_essential boolean, is_recurring boolean,
    is_planned boolean, notes text, tags text[], import_id uuid, import_key text, is_sample boolean);
end $$;

create function public.remove_sample_data() returns void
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
  delete from public.income_sources where is_sample;
  delete from public.accounts where is_sample;
end $$;

-- Restores a backup file. Refuses to run over existing accounts or transactions.
create function public.restore_backup(p jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from public.accounts) or exists (select 1 from public.transactions) then
    raise exception 'A backup can only be restored when there are no accounts or transactions.';
  end if;
  delete from public.category_rules where true;
  delete from public.income_sources where true;
  delete from public.import_profiles where true;
  delete from public.categories where parent_id is not null;
  delete from public.categories where true;
  insert into public.accounts select * from jsonb_populate_recordset(null::public.accounts, p->'accounts');
  insert into public.categories select * from jsonb_populate_recordset(null::public.categories, p->'categories');
  insert into public.income_sources select * from jsonb_populate_recordset(null::public.income_sources, p->'income_sources');
  insert into public.import_profiles select * from jsonb_populate_recordset(null::public.import_profiles, p->'import_profiles');
  insert into public.imports select * from jsonb_populate_recordset(null::public.imports, p->'imports');
  insert into public.transactions select * from jsonb_populate_recordset(null::public.transactions, p->'transactions');
  insert into public.balance_snapshots select * from jsonb_populate_recordset(null::public.balance_snapshots, p->'balance_snapshots');
  insert into public.category_rules select * from jsonb_populate_recordset(null::public.category_rules, p->'category_rules');
  insert into public.app_settings select * from jsonb_populate_recordset(null::public.app_settings, p->'app_settings')
    on conflict (user_id) do update set data = excluded.data;
end $$;

revoke all on function public.save_batch(jsonb, uuid[], jsonb) from public, anon;
revoke all on function public.remove_sample_data() from public, anon;
revoke all on function public.restore_backup(jsonb) from public, anon;
grant execute on function public.save_batch(jsonb, uuid[], jsonb) to authenticated;
grant execute on function public.remove_sample_data() to authenticated;
grant execute on function public.restore_backup(jsonb) to authenticated;
