alter table public.session_attendance add column manual_historical boolean not null default false;

-- check_attendance normalizes is_substitute and auto_roster first. A regular
-- INSERT that it marks non-automatic can only be a historical manual add.
create function tkd_private.mark_historical_attendee() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.manual_historical := not new.is_substitute and not new.auto_roster;
  return new;
end $$;

create trigger mark_historical_attendee before insert on public.session_attendance
for each row execute function tkd_private.mark_historical_attendee();
revoke all on function tkd_private.mark_historical_attendee() from public, anon, authenticated;

create function tkd_private.remove_historical_attendee(
  p_session_id uuid,p_child_id uuid,p_expected_created_at timestamptz
) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.training_sessions; a public.session_attendance;
begin
  perform tkd_private.attendance_lock();
  select * into s from public.training_sessions where id=p_session_id for update;
  if not found then raise exception 'Trening ne postoji.'; end if;
  if s.cancelled_at is not null or s.completed_at is not null
    or s.session_date >= (clock_timestamp() at time zone 'Europe/Belgrade')::date then
    raise exception 'Uklanjanje je dozvoljeno samo na otvorenoj prozivci za prošli datum.';
  end if;
  if not exists(select 1 from public.groups where id=s.group_id) then
    raise exception 'Grupa treninga je obrisana. Sačuvani spisak je dostupan za pregled.';
  end if;
  select * into a from public.session_attendance
    where session_id=p_session_id and child_id=p_child_id for update;
  if not found then return; end if;
  if not a.manual_historical or a.is_substitute then
    raise exception 'Uklanjanje je dozvoljeno samo za ručno dodate redovne članove.';
  end if;
  if a.created_at is distinct from p_expected_created_at then
    raise exception 'Zapis se promenio. Ponovo učitajte prozivku.';
  end if;
  delete from public.session_attendance where session_id=p_session_id and child_id=p_child_id;
end $$;

create function public.remove_historical_attendee(
  p_session_id uuid,p_child_id uuid,p_expected_created_at timestamptz
) returns void
language sql security invoker set search_path = '' as $$
  select tkd_private.remove_historical_attendee(p_session_id,p_child_id,p_expected_created_at);
$$;

revoke all on function tkd_private.remove_historical_attendee(uuid,uuid,timestamptz) from public, anon, authenticated;
revoke all on function public.remove_historical_attendee(uuid,uuid,timestamptz) from public, anon, authenticated;
grant execute on function tkd_private.remove_historical_attendee(uuid,uuid,timestamptz) to authenticated;
grant execute on function public.remove_historical_attendee(uuid,uuid,timestamptz) to authenticated;
