begin;

create or replace function public.has_pending_connection_request_with(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.connection_requests as r
    where r.status = 'pending'
      and (
        (r.sender_id = (select auth.uid()) and r.recipient_id = target_user_id)
        or (r.recipient_id = (select auth.uid()) and r.sender_id = target_user_id)
      )
      and not public.users_have_blocked(r.sender_id, r.recipient_id)
  );
$$;

revoke all on function public.has_pending_connection_request_with(uuid) from public, anon;
grant execute on function public.has_pending_connection_request_with(uuid) to authenticated;

drop policy if exists profiles_read_visible on public.profiles;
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
  or public.has_pending_connection_request_with(id)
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

notify pgrst, 'reload schema';

commit;
