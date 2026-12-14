-- Fixture for SG006/SG007/SG008: RLS is on, yet three paths still return rows.
create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  email text
);

alter table public.profiles enable row level security;

create policy "own profile" on public.profiles
  for select using (auth.uid() = user_id);

-- SG006: a view over an RLS table runs as its owner unless security_invoker is set.
create view public.profile_directory as
  select id, email from public.profiles;

-- SG008: security definer without a pinned search_path.
create or replace function public.get_profile(pid uuid)
returns setof public.profiles
language sql
security definer
as $$
  select * from public.profiles where id = pid;
$$;

-- SG007 is the missing line: nothing forces RLS on the owner here.
