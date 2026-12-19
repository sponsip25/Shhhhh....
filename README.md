# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

## Supabase

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local` to connect the browser app. Import the shared client from `src/lib/supabase.js`. Restart the Vite dev server after changing environment variables.

Only use a Supabase publishable key in this browser app. Never expose a secret or `service_role` key in `VITE_` variables or client code; protect database access with Row Level Security.

### Security before deployment

- Apply every SQL migration to the Supabase project used by the app. The policies in those migrations are the database access boundary; never rely on client-side checks for authorization.
- In Supabase Auth settings, require confirmed email, set the server-side minimum password length to at least 12 characters, enable leaked-password protection when available, and enable MFA for administrator accounts.
- Restrict Supabase Site URL and allowed redirect URLs to the exact local/deployed origins. Keep `service_role` keys and OAuth client secrets out of the browser and repository.
- Deploy only over HTTPS and configure your hosting provider to send security headers: a Content Security Policy restricted to your app origin and Supabase project; plus `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `frame-ancestors 'none'`. Configure these as HTTP response headers for your host; a meta tag is not an equivalent substitute.
- Use Supabase Auth rate limits and enable CAPTCHA if signup or login is exposed publicly. Review `public.admin_users` regularly and grant admin access only to trusted accounts.
- If an administrator password that was shared in chat was ever used, change it immediately and revoke other active sessions.

Apply every database migration in timestamp order in the Supabase SQL Editor:

1. `supabase/migrations/20261123190000_initial_schema.sql`
2. `supabase/migrations/20261124000000_persistent_swipes_and_realtime.sql`
3. `supabase/migrations/20261201000000_member_blocks_and_admin_controls.sql`
4. `supabase/migrations/20261213000000_fix_blocked_chat_access.sql`
5. `supabase/migrations/20261216000000_prevent_connection_request_policy_recursion.sql`

The second migration creates `public.profile_swipes`, which discovery needs. The third migration adds reciprocal block enforcement and admin account controls; the fourth tightens blocked-chat access; and the fifth prevents recursive RLS checks when sending connection requests. Apply `supabase/seed.sql` for reference complaint categories. The first admin must sign up through Supabase Auth; then uncomment and adapt the admin bootstrap query at the end of `seed.sql` for that trusted account. New profiles start pending and only an admin can approve a verification request. Verification documents stay private to their owner and admins; profile photos are private until a match.

The standalone admin portal is available at `/admin.html`. It uses the same Supabase project and requires a signed-in account listed in `public.admin_users`; database Row Level Security remains the authority for all moderation operations. Review accepted profiles by expanding a member row. Account suspension and restoration are performed by an admin-only RPC and recorded in `public.admin_action_log`. Enable and require MFA for every administrator in Supabase Auth before deployment.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.
