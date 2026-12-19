begin;

create table public.profile_swipes (
  actor_id uuid not null references public.profiles (id) on delete cascade,
  target_id uuid not null references public.profiles (id) on delete cascade,
  action text not null check (action in ('pass')),
  created_at timestamptz not null default now(),
  primary key (actor_id, target_id),
  check (actor_id <> target_id)
);

create index profile_swipes_actor_created_at
  on public.profile_swipes (actor_id, created_at desc);

alter table public.profile_swipes enable row level security;

create policy profile_swipes_read_own
on public.profile_swipes for select to authenticated
using (actor_id = (select auth.uid()));

create policy profile_swipes_insert_own
on public.profile_swipes for insert to authenticated
with check (
  actor_id = (select auth.uid())
  and action = 'pass'
  and public.is_approved_user()
  and exists (
    select 1
    from public.profiles as target
    where target.id = target_id
      and target.verification_status = 'approved'
      and target.account_status = 'active'
      and target.is_discoverable
  )
);

revoke all on public.profile_swipes from anon, authenticated;
grant select, insert on public.profile_swipes to authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;

commit;
