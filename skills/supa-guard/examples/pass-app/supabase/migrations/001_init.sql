-- service_role should not be exposed in client
create table public.notes (
  id uuid primary key,
  user_id uuid not null,
  body text
);
