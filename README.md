# CARTIVA MART

CARTIVA MART is a referral e-commerce shop for Bangladesh. Customers order
with cash on delivery (name, mobile number and address). An account becomes
active after its first delivered purchase, and referral commission is paid
across 8 levels on every delivered order (৳100 + ৳80 + ৳50 + ৳20 + ৳20 +
৳20 + ৳20 + ৳30 = ৳340 in total; the buyer receives no separate cashback).

- **Domain**: https://cartivamartbd.com
- **Database / auth**: Supabase project `cartivamartbd`
- **Stack**: TanStack Start, React 19, TypeScript, Tailwind CSS, Supabase

## Panels

- **Customer panel**: shop, cart, checkout (cash on delivery), orders,
  wallet, referral tree and withdrawals.
- **Admin panel**: products, orders, users, commission rules, withdrawals
  and reports.

## Development

You need Node.js (or Bun) installed.

```sh
git clone https://github.com/MansurAzad/hue-rewards-hub.git
cd hue-rewards-hub
bun install
bun run dev
```

Other scripts: `bun run build`, `bun run preview`, `bun run lint`,
`bun run format`.

## Configuration

Public Supabase settings (project URL and publishable key) live in `.env`
and as a fallback in `src/integrations/supabase/public-config.ts`. The
publishable key is designed to be public; row-level security protects the
data.

Server-only secrets must be set in the hosting environment variables and
must never be committed to this repository:

- `SUPABASE_SERVICE_ROLE_KEY` — required for admin/server operations
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` — optional overrides
- `CRON_SECRET` — only if scheduled jobs are used

## Database

Schema and security rules are in `supabase/migrations/`, applied in
timestamp order: reconstructed base schema, feature migrations, the P0
security lockdown, and demo-data cleanup.
