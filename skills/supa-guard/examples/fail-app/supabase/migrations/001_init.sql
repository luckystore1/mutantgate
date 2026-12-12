create table public.notes (
  id uuid primary key,
  user_id uuid not null,
  body text
);

create table public.items (
  id uuid primary key,
  owner_id uuid not null,
  title text
);

alter table public.items enable row level security;

create policy "allow_all_items" on public.items
  for all to public
  using (true)
  with check (true);
