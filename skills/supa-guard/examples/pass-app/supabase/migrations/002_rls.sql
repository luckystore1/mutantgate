alter table public.notes enable row level security;
create policy "notes_own" on public.notes
  for select to authenticated
  using ((select auth.uid()) = user_id);
alter table public.notes force row level security;
