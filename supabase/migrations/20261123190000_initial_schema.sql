begin;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  bio text not null default '' check (char_length(bio) <= 1000),
  academic_year smallint check (academic_year between 1 and 6),
  department text check (char_length(department) <= 100),
  gender text check (char_length(gender) <= 40),
  interests text[] not null default '{}' check (cardinality(interests) <= 20),
  campus_prompt text check (char_length(campus_prompt) <= 300),
  photo_path text,
  is_discoverable boolean not null default true,
  verification_status text not null default 'pending'
    check (verification_status in ('pending', 'approved', 'rejected')),
  account_status text not null default 'active'
    check (account_status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  college_email text not null check (char_length(college_email) <= 320),
  legal_name text not null check (char_length(legal_name) between 1 and 120),
  evidence_path text not null check (char_length(evidence_path) <= 512),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  decision_note text check (char_length(decision_note) <= 1000),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index verification_requests_one_pending_per_user
  on public.verification_requests (user_id)
  where status = 'pending';

create index verification_requests_review_queue
  on public.verification_requests (created_at)
  where status = 'pending';

create table public.report_categories (
  code text primary key,
  label text not null,
  description text not null
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_user_id uuid references public.profiles (id) on delete set null,
  match_id uuid,
  category_code text not null references public.report_categories (code),
  details text not null check (char_length(details) between 10 and 5000),
  status text not null default 'open'
    check (status in ('open', 'in_review', 'resolved', 'dismissed')),
  resolution text check (char_length(resolution) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (reported_user_id is null or reported_user_id <> reporter_id)
);

create index reports_review_queue
  on public.reports (status, created_at);

create table public.report_notes (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports (id) on delete cascade,
  admin_id uuid references auth.users (id) on delete set null,
  note text not null check (char_length(note) between 1 and 5000),
  created_at timestamptz not null default now()
);

create index report_notes_by_report
  on public.report_notes (report_id, created_at);

create table public.connection_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  note text check (char_length(note) <= 500),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);

create unique index connection_requests_active_pair
  on public.connection_requests (
    (least(sender_id, recipient_id)),
    (greatest(sender_id, recipient_id))
  )
  where status in ('pending', 'accepted');

create index connection_requests_inbox
  on public.connection_requests (recipient_id, status, created_at desc);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  connection_request_id uuid not null unique
    references public.connection_requests (id) on delete cascade,
  user_low_id uuid not null references public.profiles (id) on delete cascade,
  user_high_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'blocked')),
  blocked_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (user_low_id < user_high_id),
  check ((status = 'active' and blocked_by is null) or status = 'blocked'),
  unique (user_low_id, user_high_id)
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null unique references public.matches (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);

create index messages_by_conversation
  on public.messages (conversation_id, created_at);

alter table public.reports
  add constraint reports_match_id_fkey
  foreign key (match_id) references public.matches (id) on delete set null;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create trigger connection_requests_set_updated_at
before update on public.connection_requests
for each row execute function public.set_updated_at();

create trigger reports_set_updated_at
before update on public.reports
for each row execute function public.set_updated_at();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.admin_users
    where user_id = (select auth.uid())
  );
$$;

create or replace function public.is_approved_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and verification_status = 'approved'
      and account_status = 'active'
  );
$$;

create or replace function public.is_match_participant(target_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.matches
    where id = target_match_id
      and (
        user_low_id = (select auth.uid())
        or user_high_id = (select auth.uid())
      )
  );
$$;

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
          public.is_approved_user()
          and (
            m.user_low_id = (select auth.uid())
            or m.user_high_id = (select auth.uid())
          )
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

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

create or replace function public.stamp_verification_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if old.status <> 'pending' or new.status = 'pending' then
      raise exception 'Verification decisions can only be made once on pending requests';
    end if;
    new.reviewed_by := (select auth.uid());
    new.reviewed_at := now();
  end if;
  return new;
end;
$$;

create trigger verification_requests_stamp_review
before update on public.verification_requests
for each row execute function public.stamp_verification_review();

create or replace function public.sync_profile_verification_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.profiles
    set verification_status = 'pending'
    where id = new.user_id;
  elsif new.status is distinct from old.status then
    update public.profiles
    set verification_status = new.status
    where id = new.user_id;
  end if;
  return new;
end;
$$;

create trigger verification_requests_sync_profile
after insert or update of status on public.verification_requests
for each row execute function public.sync_profile_verification_status();

create or replace function public.create_match_for_accepted_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    insert into public.matches (connection_request_id, user_low_id, user_high_id)
    values (
      new.id,
      least(new.sender_id, new.recipient_id),
      greatest(new.sender_id, new.recipient_id)
    )
    on conflict (user_low_id, user_high_id) do nothing;
  end if;
  return new;
end;
$$;

create trigger connection_requests_create_match
after update of status on public.connection_requests
for each row execute function public.create_match_for_accepted_request();

create or replace function public.create_conversation_for_match()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.conversations (match_id)
  values (new.id)
  on conflict (match_id) do nothing;
  return new;
end;
$$;

create trigger matches_create_conversation
after insert on public.matches
for each row execute function public.create_conversation_for_match();

alter table public.profiles enable row level security;
alter table public.admin_users enable row level security;
alter table public.verification_requests enable row level security;
alter table public.report_categories enable row level security;
alter table public.reports enable row level security;
alter table public.report_notes enable row level security;
alter table public.connection_requests enable row level security;
alter table public.matches enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;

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
  )
);

create policy profiles_update_self_or_admin
on public.profiles for update to authenticated
using (
  (id = (select auth.uid()) and account_status = 'active')
  or public.is_admin()
)
with check (
  (id = (select auth.uid()) and account_status = 'active')
  or public.is_admin()
);

create policy admins_read_membership
on public.admin_users for select to authenticated
using (user_id = (select auth.uid()) or public.is_admin());

create policy verification_requests_read_owner_or_admin
on public.verification_requests for select to authenticated
using (user_id = (select auth.uid()) or public.is_admin());

create policy verification_requests_submit_own
on public.verification_requests for insert to authenticated
with check (
  user_id = (select auth.uid())
  and status = 'pending'
  and evidence_path like (select auth.uid())::text || '/%'
  and lower(college_email) = lower((select auth.jwt() ->> 'email'))
  and not public.is_approved_user()
);

create policy verification_requests_admin_review
on public.verification_requests for update to authenticated
using (public.is_admin() and status = 'pending')
with check (
  public.is_admin()
  and status in ('approved', 'rejected')
  and reviewed_by = (select auth.uid())
);

create policy report_categories_read
on public.report_categories for select to authenticated
using (true);

create policy reports_read_owner_or_admin
on public.reports for select to authenticated
using (reporter_id = (select auth.uid()) or public.is_admin());

create policy reports_submit_own
on public.reports for insert to authenticated
with check (
  reporter_id = (select auth.uid())
  and public.is_approved_user()
  and (reported_user_id is null or reported_user_id <> (select auth.uid()))
  and (match_id is null or public.is_match_participant(match_id))
);

create policy reports_admin_update
on public.reports for update to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy report_notes_admin_read
on public.report_notes for select to authenticated
using (public.is_admin());

create policy report_notes_admin_insert
on public.report_notes for insert to authenticated
with check (public.is_admin() and admin_id = (select auth.uid()));

create policy connection_requests_read_participants
on public.connection_requests for select to authenticated
using (
  public.is_approved_user()
  and (
    sender_id = (select auth.uid())
    or recipient_id = (select auth.uid())
  )
);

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
);

create policy connection_requests_recipient_respond
on public.connection_requests for update to authenticated
using (recipient_id = (select auth.uid()) and status = 'pending')
with check (
  recipient_id = (select auth.uid())
  and status in ('accepted', 'declined')
);

create policy connection_requests_sender_cancel
on public.connection_requests for update to authenticated
using (sender_id = (select auth.uid()) and status = 'pending')
with check (sender_id = (select auth.uid()) and status = 'cancelled');

create policy matches_read_participants_or_admin
on public.matches for select to authenticated
using (
  public.is_admin()
  or (
    public.is_approved_user()
    and (
      user_low_id = (select auth.uid())
      or user_high_id = (select auth.uid())
    )
  )
);

create policy matches_block
on public.matches for update to authenticated
using (
  status = 'active'
  and public.is_approved_user()
  and (
    user_low_id = (select auth.uid())
    or user_high_id = (select auth.uid())
  )
)
with check (
  status = 'blocked'
  and blocked_by = (select auth.uid())
  and (
    user_low_id = (select auth.uid())
    or user_high_id = (select auth.uid())
  )
);

create policy conversations_read_participants_or_report_admin
on public.conversations for select to authenticated
using (public.can_access_conversation(id));

create policy messages_read_participants_or_report_admin
on public.messages for select to authenticated
using (public.can_access_conversation(conversation_id));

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
  )
);

revoke all on public.profiles, public.admin_users, public.verification_requests,
  public.report_categories, public.reports, public.report_notes,
  public.connection_requests, public.matches, public.conversations, public.messages
  from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (
  display_name, bio, academic_year, department, gender, interests,
  campus_prompt, photo_path, is_discoverable, account_status
) on public.profiles to authenticated;

grant select on public.admin_users to authenticated;

grant select on public.verification_requests to authenticated;
grant insert (user_id, college_email, legal_name, evidence_path)
  on public.verification_requests to authenticated;
grant update (status, decision_note)
  on public.verification_requests to authenticated;

grant select on public.report_categories to authenticated;

grant select on public.reports to authenticated;
grant insert (reporter_id, reported_user_id, match_id, category_code, details)
  on public.reports to authenticated;
grant update (status, resolution) on public.reports to authenticated;

grant select on public.report_notes to authenticated;
grant insert (report_id, admin_id, note) on public.report_notes to authenticated;

grant select on public.connection_requests to authenticated;
grant insert (sender_id, recipient_id, note) on public.connection_requests to authenticated;
grant update (status) on public.connection_requests to authenticated;

grant select on public.matches to authenticated;
grant update (status, blocked_by) on public.matches to authenticated;

grant select on public.conversations to authenticated;

grant select on public.messages to authenticated;
grant insert (conversation_id, sender_id, body) on public.messages to authenticated;

revoke all on function public.is_admin() from public, anon;
revoke all on function public.is_approved_user() from public, anon;
revoke all on function public.is_match_participant(uuid) from public, anon;
revoke all on function public.can_access_conversation(uuid) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_approved_user() to authenticated;
grant execute on function public.is_match_participant(uuid) to authenticated;
grant execute on function public.can_access_conversation(uuid) to authenticated;

revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
revoke all on function public.stamp_verification_review() from public, anon, authenticated;
revoke all on function public.sync_profile_verification_status() from public, anon, authenticated;
revoke all on function public.create_match_for_accepted_request() from public, anon, authenticated;
revoke all on function public.create_conversation_for_match() from public, anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('profile-photos', 'profile-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('verification-documents', 'verification-documents', false, 5242880, array['image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy profile_photos_read_owner_admin_or_discoverable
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
          and p.is_discoverable
      )
    )
  )
);

create policy profile_photos_insert_own
on storage.objects for insert to authenticated
with check (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy profile_photos_update_own
on storage.objects for update to authenticated
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy profile_photos_delete_own
on storage.objects for delete to authenticated
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy verification_documents_read_owner_or_admin
on storage.objects for select to authenticated
using (
  bucket_id = 'verification-documents'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or public.is_admin()
  )
);

create policy verification_documents_upload_own
on storage.objects for insert to authenticated
with check (
  bucket_id = 'verification-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

commit;
