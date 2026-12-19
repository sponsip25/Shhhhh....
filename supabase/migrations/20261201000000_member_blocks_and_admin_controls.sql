begin;

create table public.profile_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

alter table public.profile_blocks enable row level security;

create policy profile_blocks_read_own
on public.profile_blocks for select to authenticated
using (blocker_id = (select auth.uid()));

create policy profile_blocks_insert_own
on public.profile_blocks for insert to authenticated
with check (
  blocker_id = (select auth.uid())
  and public.is_approved_user()
  and blocked_id <> (select auth.uid())
);

create policy profile_blocks_delete_own
on public.profile_blocks for delete to authenticated
using (blocker_id = (select auth.uid()));

revoke all on public.profile_blocks from anon, authenticated;
grant select, insert, delete on public.profile_blocks to authenticated;

create or replace function public.users_have_blocked(user_a uuid, user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (user_a = (select auth.uid()) or user_b = (select auth.uid()))
    and exists (
      select 1
      from public.profile_blocks as b
      where (b.blocker_id = user_a and b.blocked_id = user_b)
        or (b.blocker_id = user_b and b.blocked_id = user_a)
    );
$$;

revoke all on function public.users_have_blocked(uuid, uuid) from public, anon;
grant execute on function public.users_have_blocked(uuid, uuid) to authenticated;

create or replace function public.users_are_matched(user_a uuid, user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    user_a <> user_b
    and (user_a = (select auth.uid()) or user_b = (select auth.uid()))
    and exists (
      select 1
      from public.matches as m
      where m.status = 'active'
        and m.user_low_id = least(user_a, user_b)
        and m.user_high_id = greatest(user_a, user_b)
    )
    and exists (
      select 1
      from public.profiles as p_a
      join public.profiles as p_b on p_b.id = user_b
      where p_a.id = user_a
        and p_a.verification_status = 'approved'
        and p_a.account_status = 'active'
        and p_b.verification_status = 'approved'
        and p_b.account_status = 'active'
    )
    and not public.users_have_blocked(user_a, user_b);
$$;

revoke all on function public.users_are_matched(uuid, uuid) from public, anon;
grant execute on function public.users_are_matched(uuid, uuid) to authenticated;

drop policy profiles_read_visible on public.profiles;
create policy profiles_read_visible
on public.profiles for select to authenticated
using (
  id = (select auth.uid())
  or public.is_admin()
  or (
    public.is_approved_user()
    and verification_status = 'approved'
    and account_status = 'active'
    and is_discoverable
    and not public.users_have_blocked((select auth.uid()), id)
  )
  or exists (
    select 1
    from public.profile_blocks as b
    where b.blocker_id = (select auth.uid())
      and b.blocked_id = id
  )
  or exists (
    select 1
    from public.connection_requests as r
    where r.status = 'pending'
      and (
        (r.sender_id = (select auth.uid()) and r.recipient_id = id)
        or (r.recipient_id = (select auth.uid()) and r.sender_id = id)
      )
      and not public.users_have_blocked(r.sender_id, r.recipient_id)
  )
  or exists (
    select 1
    from public.matches as m
    where m.status = 'active'
      and (
        (m.user_low_id = (select auth.uid()) and m.user_high_id = id)
        or (m.user_high_id = (select auth.uid()) and m.user_low_id = id)
      )
      and not public.users_have_blocked(m.user_low_id, m.user_high_id)
  )
);

drop policy connection_requests_read_participants on public.connection_requests;
create policy connection_requests_read_participants
on public.connection_requests for select to authenticated
using (
  public.is_approved_user()
  and (
    sender_id = (select auth.uid())
    or recipient_id = (select auth.uid())
  )
  and not public.users_have_blocked(sender_id, recipient_id)
);

drop policy connection_requests_send on public.connection_requests;
create policy connection_requests_send
on public.connection_requests for insert to authenticated
with check (
  sender_id = (select auth.uid())
  and public.is_approved_user()
  and exists (
    select 1
    from public.profiles as recipient
    where recipient.id = recipient_id
      and recipient.verification_status = 'approved'
      and recipient.account_status = 'active'
      and recipient.is_discoverable
  )
  and not public.users_have_blocked(sender_id, recipient_id)
);

drop policy connection_requests_recipient_respond on public.connection_requests;
create policy connection_requests_recipient_respond
on public.connection_requests for update to authenticated
using (recipient_id = (select auth.uid()) and status = 'pending')
with check (
  recipient_id = (select auth.uid())
  and status in ('accepted', 'declined')
  and not public.users_have_blocked(sender_id, recipient_id)
);

drop policy messages_send_in_active_conversation on public.messages;
create policy messages_send_in_active_conversation
on public.messages for insert to authenticated
with check (
  sender_id = (select auth.uid())
  and public.is_approved_user()
  and exists (
    select 1
    from public.conversations as c
    join public.matches as m on m.id = c.match_id
    where c.id = conversation_id
      and m.status = 'active'
      and (
        m.user_low_id = (select auth.uid())
        or m.user_high_id = (select auth.uid())
      )
      and public.users_are_matched(m.user_low_id, m.user_high_id)
  )
);

drop policy profile_photos_read_owner_admin_or_discoverable on storage.objects;
create policy profile_photos_read_owner_admin_or_match
on storage.objects for select to authenticated
using (
  bucket_id = 'profile-photos'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or public.is_admin()
    or (
      public.is_approved_user()
      and exists (
        select 1
        from public.profiles as p
        where p.id::text = (storage.foldername(name))[1]
          and p.verification_status = 'approved'
          and p.account_status = 'active'
          and public.users_are_matched((select auth.uid()), p.id)
      )
    )
  )
);

create table public.admin_action_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references auth.users (id) on delete restrict,
  target_user_id uuid not null references auth.users (id) on delete restrict,
  action text not null check (action in ('suspended', 'restored')),
  previous_status text not null check (previous_status in ('active', 'suspended')),
  next_status text not null check (next_status in ('active', 'suspended')),
  note text check (char_length(note) <= 1000),
  created_at timestamptz not null default now()
);

create index admin_action_log_created_at
  on public.admin_action_log (created_at desc);

alter table public.admin_action_log enable row level security;

create policy admin_action_log_read_admin
on public.admin_action_log for select to authenticated
using (public.is_admin());

revoke all on public.admin_action_log from anon, authenticated;
grant select on public.admin_action_log to authenticated;

create or replace function public.admin_set_account_status(
  target_user_id uuid,
  next_status text,
  action_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous_status text;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required';
  end if;
  if next_status not in ('active', 'suspended') then
    raise exception 'Invalid account status';
  end if;
  if action_note is not null and char_length(action_note) > 1000 then
    raise exception 'Action note is too long';
  end if;
  if exists (select 1 from public.admin_users where user_id = target_user_id) then
    raise exception 'Administrator accounts cannot be suspended here';
  end if;

  select p.account_status
  into previous_status
  from public.profiles as p
  where p.id = target_user_id
  for update;

  if not found then
    raise exception 'Account profile not found';
  end if;

  update public.profiles
  set account_status = next_status
  where id = target_user_id;

  insert into public.admin_action_log (
    admin_id, target_user_id, action, previous_status, next_status, note
  )
  values (
    (select auth.uid()),
    target_user_id,
    case when next_status = 'suspended' then 'suspended' else 'restored' end,
    previous_status,
    next_status,
    nullif(btrim(action_note), '')
  );
end;
$$;

revoke all on function public.admin_set_account_status(uuid, text, text) from public, anon;
grant execute on function public.admin_set_account_status(uuid, text, text) to authenticated;

revoke update (account_status) on public.profiles from authenticated;

commit;
