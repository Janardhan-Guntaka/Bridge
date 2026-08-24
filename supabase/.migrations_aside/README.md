# Migrations set aside for local dev

`20260815221511_revoke_public_bind_uid.sql` is excluded from the local
`supabase/migrations/` folder (moved here, not deleted) because it cannot
apply on a fresh local `supabase start`/`db reset`.

**Why:** it runs `ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin ...`,
which requires the connecting role to either be `supabase_admin` or hold
its membership. Locally, `supabase_admin` is genuinely superuser
(`rolsuper=true`) while `postgres` is not (`rolsuper=false`) — matching
Supabase Cloud's real role model, where `postgres` is deliberately not a
full superuser either. Supabase treats `supabase_admin` membership as
reserved: even a `rolcreaterole` role like local `postgres` cannot `GRANT
supabase_admin TO postgres` ("role memberships are reserved, only
superusers can grant them" — confirmed empirically, see this file's git
history / conversation for the failed attempts). The CLI's own local
migration-apply path connects as `postgres`, not `supabase_admin`, so this
statement can never succeed locally as currently written — there's no
migration-SQL fix for a connecting-role choice made by the CLI itself.

This is not a functional gap: the statement only revokes default
`EXECUTE` on *future* functions from `PUBLIC` — defense-in-depth, not
something any current feature depends on.

**Real fix, deferred:** this file is already flagged in `continuous_plan.md`
as an inexact reconstruction — the actual hosted migration was split into
`..._privileges` + `..._functions` and pushed via MCP, never written to
disk. Recovering the real SQL from the hosted project's
`supabase_migrations.schema_migrations` (needs hosted DB access) and
replacing this file with the accurate split version is the correct
long-term fix, tracked alongside the rest of "migration drift" in
`continuous_plan.md`.

To restore: move this file back into `supabase/migrations/` once the real
recovered version replaces it, or once local dev needs it applied via a
`supabase_admin`-authenticated connection instead of the CLI's default.
