create or replace function public.prevent_eliminated_player_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_active boolean;
begin
  if new.player_id is null then
    raise exception 'A player is required to send messages';
  end if;

  select exists (
    select 1
    from public.players
    where id = new.player_id
      and room_code = new.room_code
      and is_eliminated = false
  ) into v_active;

  if not v_active then
    raise exception 'Eliminated players cannot send messages';
  end if;

  return new;
end;
$$;

drop trigger if exists prevent_eliminated_player_message_trigger on public.messages;
create trigger prevent_eliminated_player_message_trigger
before insert on public.messages
for each row
execute function public.prevent_eliminated_player_message();

create or replace function public.submit_round_prompt(p_room_code text, p_player_id uuid, p_prompt_text text)
returns public.room_round_state
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.room_round_state;
  v_is_active_detective boolean;
begin
  select * into v_state
  from public.room_round_state
  where room_code = p_room_code
  for update;

  if v_state.phase <> 'question' then
    raise exception 'Question phase is not active';
  end if;

  if v_state.asking_detective_id <> p_player_id then
    raise exception 'Only the selected detective can ask this question';
  end if;

  select exists (
    select 1
    from public.players
    where id = p_player_id
      and room_code = p_room_code
      and role = 'detective'
      and is_eliminated = false
  ) into v_is_active_detective;

  if not v_is_active_detective then
    raise exception 'Only an active detective can ask this question';
  end if;

  update public.players
  set has_used_wildcard = true
  where id = p_player_id
    and room_code = p_room_code;

  update public.room_round_state
  set phase = 'answers', prompt_text = trim(p_prompt_text), phase_started_at = now(),
      phase_ends_at = now() + interval '45 seconds', notice_until = null, updated_at = now()
  where room_code = p_room_code
  returning * into v_state;

  return v_state;
end;
$$;
