create or replace function tkd_private.check_attendance() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare s public.training_sessions; c public.children; actor uuid:=tkd_private.current_trainer(); initial_roster boolean; regular_row boolean; group_member boolean; historical_regular boolean;
begin
  select * into s from public.training_sessions where id=new.session_id for update;
  if not found then raise exception 'Trening ne postoji.'; end if;
  -- Only the nested session trigger may seed a historical roster.
  initial_roster:=tg_op='INSERT' and pg_trigger_depth()>1 and not coalesce(new.is_substitute,false);
  if not initial_roster then
    if s.cancelled_at is not null then raise exception 'Otkazan trening je zaključan.'; end if;
    if clock_timestamp() < s.starts_at_utc - interval '60 minutes' then raise exception 'Evidencija prisustva se otvara 60 minuta pre zakazanog početka treninga.'; end if;
  end if;
  if tg_op='INSERT' then
    if not exists(select 1 from public.groups where id=s.group_id) then
      raise exception 'Grupa treninga je obrisana. Sačuvani spisak je dostupan za pregled.';
    end if;
    select * into c from public.children where id=new.child_id for share;
    if not found then raise exception 'Dete ne postoji.'; end if;
    regular_row := not coalesce(new.is_substitute,false);
    group_member := c.status='active' and exists (
      select 1 from public.groups g where g.id=s.group_id
        and (g.id=c.main_group_id or g.id=c.competition_group_id)
        and (g.kind<>'competition' or c.member_type='competitor')
    );
    historical_regular := regular_row and not initial_roster
      and s.session_date < (clock_timestamp() at time zone 'Europe/Belgrade')::date;
    if initial_roster then
      if not (group_member and s.session_date >= (clock_timestamp() at time zone 'Europe/Belgrade')::date)
        and not exists(select 1 from public.term_assignments a where a.term_id=s.term_id and a.child_id=c.id
          and a.valid_from<=s.session_date and (a.valid_to is null or a.valid_to>=s.session_date)
          and (a.cancelled_at is null or a.cancelled_at>s.starts_at_utc))
      then raise exception 'Dete nije u planiranom spisku.'; end if;
    elsif historical_regular then
      if s.completed_at is not null then
        raise exception 'Završena prozivka je zaključana za dodavanje redovnih članova.';
      end if;
      if c.status <> 'active' then raise exception 'Izaberite aktivnog člana.'; end if;
      if exists (
        select 1 from public.session_attendance a
        left join public.retired_member_identities r on r.child_id=a.child_id
        where a.session_id=s.id and (a.child_id=c.id or r.registration_number=c.registration_number)
      ) then raise exception 'Član je već na spisku.'; end if;
    elsif regular_row then
      if not group_member or s.completed_at is not null or clock_timestamp()>=s.starts_at_utc then
        raise exception 'Redovan upis zahteva člana grupe i predstojeći trening.';
      end if;
    else
      if new.is_substitute is distinct from true or c.status<>'active' then raise exception 'Zamena mora biti aktivno dete.'; end if;
      if c.member_type='recreational' and exists (
        select 1 from public.groups where id=s.group_id and kind='competition'
      ) then raise exception 'Zamena na takmičarskom treningu zahteva takmičara.'; end if;
    end if;
    new.child_first_name:=c.first_name; new.child_last_name:=c.last_name;
    new.child_registration_number:=c.registration_number;
    new.present:=false; new.is_substitute:=not regular_row;
    new.auto_roster:=regular_row and not historical_regular;
    new.created_by:=actor; new.created_at:=clock_timestamp();
  else
    if (to_jsonb(new)-array['present','updated_by','updated_at','auto_roster']) is distinct from
      (to_jsonb(old)-array['present','updated_by','updated_at','auto_roster']) then raise exception 'Snimak prisustva je nepromenljiv.'; end if;
  end if;
  if tg_op='UPDATE' then new.auto_roster:=false; end if;
  new.updated_by:=actor; new.updated_at:=clock_timestamp();
  return new;
end $$;

create function public.add_historical_attendee(p_session_id uuid,p_child_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare s public.training_sessions; c public.children;
begin
  perform tkd_private.attendance_lock();
  select * into s from public.training_sessions where id=p_session_id for update;
  if not found then raise exception 'Trening ne postoji.'; end if;
  if s.cancelled_at is not null then raise exception 'Otkazan trening je zaključan.'; end if;
  if s.completed_at is not null then
    raise exception 'Završena prozivka je zaključana za dodavanje redovnih članova.';
  end if;
  if s.session_date >= (clock_timestamp() at time zone 'Europe/Belgrade')::date then
    raise exception 'Ručno dodavanje redovnog člana važi samo za prošli datum.';
  end if;
  if not exists(select 1 from public.groups where id=s.group_id) then
    raise exception 'Grupa treninga je obrisana. Sačuvani spisak je dostupan za pregled.';
  end if;
  select * into c from public.children where id=p_child_id and status='active' for share;
  if not found then raise exception 'Izaberite aktivnog člana.'; end if;
  if exists(
    select 1 from public.session_attendance a
    left join public.retired_member_identities r on r.child_id=a.child_id
    where a.session_id=s.id and (a.child_id=c.id or r.registration_number=c.registration_number)
  ) then return; end if;
  insert into public.session_attendance(session_id,child_id,is_substitute) values(s.id,c.id,false);
end $$;

revoke all on function public.add_historical_attendee(uuid,uuid) from public, anon, authenticated;
grant execute on function public.add_historical_attendee(uuid,uuid) to authenticated;
