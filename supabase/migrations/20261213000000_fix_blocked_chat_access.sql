begin;

create or replace function public.can_access_conversation(target_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.conversations as c
    join public.matches as m on m.id = c.match_id
    where c.id = target_conversation_id
      and (
        (
          m.status = 'active'
          and public.is_approved_user()
          and (
            m.user_low_id = (select auth.uid())
            or m.user_high_id = (select auth.uid())
          )
          and public.users_are_matched(m.user_low_id, m.user_high_id)
        )
        or (
          public.is_admin()
          and exists (
            select 1
            from public.reports as r
            where r.match_id = m.id
          )
        )
      )
  );
$$;

revoke all on function public.can_access_conversation(uuid) from public, anon;
grant execute on function public.can_access_conversation(uuid) to authenticated;

drop policy if exists conversations_read_participants_or_report_admin
  on public.conversations;
create policy conversations_read_participants_or_report_admin
on public.conversations for select to authenticated
using (public.can_access_conversation(id));

drop policy if exists messages_read_participants_or_report_admin
  on public.messages;
create policy messages_read_participants_or_report_admin
on public.messages for select to authenticated
using (public.can_access_conversation(conversation_id));

commit;
