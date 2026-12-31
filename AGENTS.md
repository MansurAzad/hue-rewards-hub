# CARTIVA MART — agent instructions

This repository is CARTIVA MART, a referral e-commerce shop (cash on
delivery, 8-level referral commission of ৳340 on delivered orders containing a
commission-enabled package product; single products pay no commission)
backed by the Supabase project `cartivamartbd`. The public domain is
cartivamartbd.com.

- Keep changes additive: do not remove or change existing features when
  building new ones.
- Never commit secrets. The Supabase service-role key belongs only in the
  hosting environment variables, never in code, `.env` or chat. The
  publishable key is public by design and row-level security protects data.
- Money logic (commission, wallet, withdrawals) must stay guarded on the
  server/database side; never trust amounts sent from the browser.
- Database changes go in `supabase/migrations/` as new timestamped,
  idempotent migrations. Do not rewrite published git history.
- Verify before merging: typecheck/build where possible, and read the diff.
