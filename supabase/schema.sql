-- Jalankan sekali di Supabase: Dashboard -> SQL Editor -> New query -> tempel -> Run.

-- State publik tiap room. Dibaca browser (anon key) dan dikirim realtime.
create table if not exists public.rooms (
  code text primary key,
  state jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- State lengkap (token, kunci jawaban, isi fakta). Hanya bisa diakses server (service role).
create table if not exists public.room_secrets (
  code text primary key references public.rooms (code) on delete cascade,
  data jsonb not null,
  version integer not null default 1
);

alter table public.rooms enable row level security;
alter table public.room_secrets enable row level security;

drop policy if exists "rooms dapat dibaca semua" on public.rooms;
create policy "rooms dapat dibaca semua" on public.rooms for select to anon, authenticated using (true);
-- room_secrets sengaja tanpa policy: anon & authenticated tidak bisa membaca/menulis sama sekali.

-- Buat room baru (sekalian hapus room yang lebih tua dari 2 hari).
create or replace function public.create_room(p_code text, p_data jsonb, p_state jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  delete from rooms where created_at < now() - interval '2 days';
  insert into rooms (code, state) values (p_code, p_state);
  insert into room_secrets (code, data, version) values (p_code, p_data, 1);
  return true;
exception when unique_violation then
  return false;
end $$;

-- Simpan perubahan hanya jika versinya masih sama (mencegah dua aksi saling menimpa).
create or replace function public.save_room(p_code text, p_version integer, p_data jsonb, p_state jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update room_secrets set data = p_data, version = p_version + 1
    where code = p_code and version = p_version;
  if not found then
    return false;
  end if;
  update rooms set state = p_state, updated_at = now() where code = p_code;
  return true;
end $$;

revoke all on function public.create_room(text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.save_room(text, integer, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.create_room(text, jsonb, jsonb) to service_role;
grant execute on function public.save_room(text, integer, jsonb, jsonb) to service_role;

-- Aktifkan realtime untuk tabel rooms.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms'
  ) then
    alter publication supabase_realtime add table public.rooms;
  end if;
end $$;
