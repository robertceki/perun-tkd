-- Recorded attendance and payments outlive their original profile.
alter table public.session_attendance drop constraint session_attendance_child_id_fkey;
alter table public.child_contacts
  drop constraint child_contacts_child_id_fkey,
  add constraint child_contacts_child_id_fkey foreign key (child_id) references public.children(id) on delete cascade;
alter table public.term_assignments
  drop constraint term_assignments_child_id_fkey,
  add constraint term_assignments_child_id_fkey foreign key (child_id) references public.children(id) on delete cascade;

create table public.retired_member_identities (
  child_id uuid primary key,
  registration_number text,
  retired_at timestamptz not null default clock_timestamp()
);
alter table public.retired_member_identities enable row level security;
revoke all on public.retired_member_identities from public, anon, authenticated;
grant select on public.retired_member_identities to authenticated;
create policy trainer_read_retired_members on public.retired_member_identities for select to authenticated
  using ((select tkd_private.is_active_trainer()));

-- A registration number may identify one current profile. Its archived IDs can be retained.
create unique index children_registration_number_unique
  on public.children(registration_number) where registration_number is not null;

create function tkd_private.reject_retired_member_id() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if exists(select 1 from public.retired_member_identities where child_id=new.id) then
    raise exception 'Za ponovni upis člana potreban je novi profil.';
  end if;
  return new;
end $$;
create trigger reject_retired_member_id before insert on public.children
for each row execute function tkd_private.reject_retired_member_id();
revoke all on function tkd_private.reject_retired_member_id() from public, anon, authenticated;

create or replace function tkd_private.protect_term_deletion_history() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  -- Cascades remove operational enrollments after the parent row is gone.
  if not exists(select 1 from public.weekly_terms where id=old.term_id)
    or not exists(select 1 from public.children where id=old.child_id) then return old; end if;
  if old.cancelled_at is not null or old.valid_from <= (clock_timestamp() at time zone 'Europe/Belgrade')::date
    or exists(select 1 from public.training_sessions where term_id=old.term_id) then
    raise exception 'Istorijski upis se ne može obrisati.';
  end if;
  return old;
end $$;

create function tkd_private.delete_member_profile(p_child_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare member public.children;
begin
  perform tkd_private.attendance_lock();
  select * into member from public.children where id=p_child_id for update;
  if not found then raise exception 'Član ne postoji.'; end if;
  insert into public.retired_member_identities(child_id,registration_number)
    values(member.id,member.registration_number);
  delete from public.children where id=member.id;
end $$;

create function public.delete_member(p_child_id uuid) returns void
language sql security invoker set search_path='' as $$
  select tkd_private.delete_member_profile(p_child_id);
$$;
revoke all on function tkd_private.delete_member_profile(uuid), public.delete_member(uuid) from public, anon, authenticated;
grant execute on function tkd_private.delete_member_profile(uuid), public.delete_member(uuid) to authenticated;
