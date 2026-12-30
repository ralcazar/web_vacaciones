create table public.jornada_days (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date not null check (date between date '0001-01-01' and date '9999-12-31' and extract(isodow from date) between 1 and 5),
  required_minutes smallint not null check (required_minutes in (420, 456)),
  start_minutes smallint not null check (start_minutes between 450 and 540 and start_minutes % 15 = 0),
  end_minutes smallint not null check (end_minutes between 840 and 1200 and end_minutes % 15 = 0),
  meal text not null check (meal in ('', 'C', 'T')),
  primary key (user_id, date)
);

alter table public.jornada_days enable row level security;

revoke all on public.jornada_days from public, anon, authenticated;
grant select, insert, update on public.jornada_days to authenticated;

create policy "users read their jornada days" on public.jornada_days
  for select to authenticated using ((select auth.uid()) = user_id);

create policy "users insert their jornada days" on public.jornada_days
  for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "users update their jornada days" on public.jornada_days
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
