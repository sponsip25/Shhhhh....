insert into public.report_categories (code, label, description)
values
  ('harassment', 'Harassment or bullying', 'Unwanted, intimidating, or repeated harmful behavior.'),
  ('safety_concern', 'Safety concern', 'A concern about someone’s safety or immediate wellbeing.'),
  ('impersonation', 'Impersonation or fake profile', 'A profile appears to misrepresent someone’s identity.'),
  ('inappropriate_content', 'Inappropriate content', 'Content that violates the campus community guidelines.'),
  ('spam', 'Spam or scam', 'Unsolicited promotions, suspicious links, or fraudulent behavior.'),
  ('other', 'Something else', 'Another issue that needs the moderation team’s attention.')
on conflict (code) do update
set label = excluded.label,
    description = excluded.description;

-- After the trusted admin has signed up, grant access to that account:
-- insert into public.admin_users (user_id)
-- select id from auth.users where email = 'trusted-admin@example.com'
-- on conflict (user_id) do nothing;
