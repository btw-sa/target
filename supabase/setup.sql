-- BTW Target — one-time database setup, in the same Supabase project as BTW Training.
-- Paste into Supabase → SQL Editor → New query → Run. Running it again is safe. It does not touch
-- any BTW Training table.
--
--   target_state          one row: settings, monthly inputs, calendar, roles, locks (JSON).
--   target_state_history  copies of recent saves: the last 20, plus the last save of each of the past 60 days.
--   target_audit          every change, kept permanently.
--   target_sales          one row per branch and month from Foodics (the daily job writes it).
--   target_sync_log       one row per daily job run.
-- Nothing here is readable with the public (publishable / anon) key: only the btw-target Edge Function,
-- with the service key, reads and writes.

create table if not exists public.target_state (
  id         int primary key check (id = 1),
  doc        jsonb not null,
  version    bigint not null default 1,
  updated_at timestamptz not null default now()
);
create table if not exists public.target_state_history (
  id bigserial primary key, version bigint not null, doc jsonb not null, saved_at timestamptz not null default now()
);
create index if not exists target_state_history_saved_at on public.target_state_history (saved_at);
create table if not exists public.target_audit (
  id bigserial primary key, at timestamptz, action text, actor_id text, entry jsonb not null, created_at timestamptz not null default now()
);
create index if not exists target_audit_at on public.target_audit (at desc);
create table if not exists public.target_sales (
  branch_code text not null, month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'), data jsonb not null,
  updated_at timestamptz not null default now(), primary key (branch_code, month)
);
create table if not exists public.target_sync_log (
  id bigserial primary key, status text not null, records int not null default 0, months text, note text,
  started_at timestamptz, finished_at timestamptz not null default now()
);

alter table public.target_state enable row level security;
alter table public.target_state_history enable row level security;
alter table public.target_audit enable row level security;
alter table public.target_sales enable row level security;
alter table public.target_sync_log enable row level security;
revoke all on public.target_state, public.target_state_history, public.target_audit, public.target_sales, public.target_sync_log from anon, authenticated;
revoke all on sequence public.target_state_history_id_seq, public.target_audit_id_seq, public.target_sync_log_id_seq from anon, authenticated;

create or replace function public.target_save_state(p_version bigint, p_doc jsonb, p_audit jsonb default '[]'::jsonb)
returns bigint language plpgsql security invoker set search_path = public as $$
declare v bigint;
begin
  if p_doc is null or jsonb_typeof(p_doc) <> 'object' then raise exception 'target_save_state: document must be an object'; end if;
  if p_version = 0 then
    insert into target_state (id, doc, version) values (1, p_doc, 1) on conflict (id) do nothing;
    if not found then return null; end if;
    v := 1;
  else
    update target_state set doc = p_doc, version = version + 1, updated_at = now() where id = 1 and version = p_version returning version into v;
    if v is null then return null; end if;
  end if;
  insert into target_audit (at, action, actor_id, entry)
  select (e->>'at')::timestamptz, e->>'action', e->'by'->>'id', e from jsonb_array_elements(coalesce(p_audit, '[]'::jsonb)) as e;
  insert into target_state_history (version, doc) values (v, p_doc);
  delete from target_state_history h
   where h.id not in (select id from target_state_history order by id desc limit 20)
     and (h.saved_at < now() - interval '60 days'
          or exists (select 1 from target_state_history h2 where h2.saved_at::date = h.saved_at::date and h2.id > h.id));
  return v;
end; $$;

revoke all on function public.target_save_state(bigint, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.target_save_state(bigint, jsonb, jsonb) to service_role;
grant select, insert, update, delete on public.target_state, public.target_state_history, public.target_audit, public.target_sales, public.target_sync_log to service_role;
grant usage, select on sequence public.target_state_history_id_seq, public.target_audit_id_seq, public.target_sync_log_id_seq to service_role;

-- To undo a mistake: select id, version, saved_at from target_state_history order by id desc;
-- then: update target_state set doc = (select doc from target_state_history where id = 123), version = version + 1 where id = 1;
