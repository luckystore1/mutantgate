create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  email text
);

alter table public.profiles enable row level security;
alter table public.profiles force row level security;

create policy "own profile" on public.profiles
  for select using (auth.uid() = user_id);

create view public.profile_directory
  with (security_invoker = true) as
  select id, email from public.profiles;

create or replace function public.get_profile(pid uuid)
returns setof public.profiles
language sql
security definer
set search_path = ''
as $$
  select * from public.profiles where id = pid;
$$;
