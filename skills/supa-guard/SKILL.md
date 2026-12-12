---
name: supa-guard
description: Scan deployed web apps and local repositories for exposed Supabase service_role/secret keys and missing or permissive Row Level Security (RLS) policies before launch.
---

# supa-guard

Zero-dependency Python 3 scanner for Supabase security hygiene (only scan deployments and repos you own or have permission to audit).

## Usage

```bash
# Scan a deployed URL (free summary)
python3 <skill-dir>/scripts/supa_guard.py url https://myapp.vercel.app

# Scan a local repository with full report & fix_rls.sql output
python3 <skill-dir>/scripts/supa_guard.py repo ./my-app --tier full --out ./supa-report
```

## Rules
- **SG001 (critical)**: `service_role` JWT or `sb_secret_*` key exposed in bundle or repo.
- **SG002 (high)**: `public` table created without `ENABLE ROW LEVEL SECURITY` (or explicitly disabled).
- **SG003 (critical)**: Server secret env var using client-exposed prefix (`NEXT_PUBLIC_`, `VITE_`, etc.) or `createClient(..., service_role)` in client code.
- **SG004 (high)**: Permissive write RLS policy (`USING (true)` / `WITH CHECK (true)` / `TO anon`).
- **SG005 (info)**: `supabase.co` URL and `anon`/`publishable` key detected (flagged as combo risk if paired with SG002/SG004).
