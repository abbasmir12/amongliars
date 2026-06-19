create or replace function public.advance_round_phase(p_room_code text)
returns public.room_round_state
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.room_round_state;
  v_detective uuid;
  v_next_round integer;
  v_winner text;
  v_active_asking_detective boolean;
begin
  perform public.ensure_round_state(p_room_code);

  select * into v_state
  from public.room_round_state
  where room_code = p_room_code
  for update;

  if v_state.phase = 'finished' then
    return v_state;
  end if;

  if v_state.phase_ends_at is not null and now() < v_state.phase_ends_at then
    return v_state;
  end if;

  if public.active_detective_count(p_room_code) <= 0 then
    update public.rooms set status = 'finished' where room_code = p_room_code;
    update public.room_round_state
    set phase = 'finished', winner = 'spies', phase_started_at = now(), phase_ends_at = null, notice_until = null, updated_at = now()
    where room_code = p_room_code
    returning * into v_state;
    return v_state;
  end if;

  if public.active_human_spy_count(p_room_code) <= 0 then
    update public.rooms set status = 'finished' where room_code = p_room_code;
    update public.room_round_state
    set phase = 'finished', winner = 'detectives', phase_started_at = now(), phase_ends_at = null, notice_until = null, updated_at = now()
    where room_code = p_room_code
    returning * into v_state;
    return v_state;
  end if;

  if v_state.phase = 'planning' then
    perform public.assign_round_aliases(p_room_code, v_state.round_number);
    v_detective := public.pick_round_detective(p_room_code, v_state.round_number);

    if v_detective is null then
      update public.rooms set status = 'finished' where room_code = p_room_code;
      update public.room_round_state
      set phase = 'finished', winner = 'spies', phase_started_at = now(), phase_ends_at = null, notice_until = null, updated_at = now()
      where room_code = p_room_code
      returning * into v_state;
      return v_state;
    end if;

    update public.room_round_state
    set phase = 'question', asking_detective_id = v_detective, prompt_text = null,
        phase_started_at = now(), phase_ends_at = now() + interval '90 seconds',
        guessed_player_id = null, eliminated_player_id = null, is_correct = null,
        notice_until = now() + interval '3.5 seconds', updated_at = now()
    where room_code = p_room_code
    returning * into v_state;
    return v_state;
  elsif v_state.phase = 'question' then
    select exists (
      select 1 from public.players
      where id = v_state.asking_detective_id
        and room_code = p_room_code
        and role = 'detective'
        and is_eliminated = false
    ) into v_active_asking_detective;

    if not v_active_asking_detective then
      update public.room_round_state
      set phase = 'planning', asking_detective_id = null, prompt_text = null,
          phase_started_at = now(), phase_ends_at = now() + interval '5 seconds',
          notice_until = null, updated_at = now()
      where room_code = p_room_code
      returning * into v_state;
      return v_state;
    end if;

    update public.room_round_state
    set phase = 'answers', prompt_text = coalesce(nullif(trim(prompt_text), ''), 'No question was asked. Say what you were going to say anyway.'),
        phase_started_at = now(), phase_ends_at = now() + interval '45 seconds',
        notice_until = null, updated_at = now()
    where room_code = p_room_code
    returning * into v_state;
    return v_state;
  elsif v_state.phase = 'answers' then
    update public.room_round_state
    set phase = 'guessing', phase_started_at = now(), phase_ends_at = now() + interval '30 seconds',
        notice_until = null, updated_at = now()
    where room_code = p_room_code
    returning * into v_state;
    return v_state;
  elsif v_state.phase = 'guessing' then
    select exists (
      select 1 from public.players
      where id = v_state.asking_detective_id
        and room_code = p_room_code
        and role = 'detective'
        and is_eliminated = false
    ) into v_active_asking_detective;

    if not v_active_asking_detective then
      update public.room_round_state
      set phase = 'resolution', asking_detective_id = null, guessed_player_id = null,
          eliminated_player_id = null, is_correct = null,
          phase_started_at = now(), phase_ends_at = now() + interval '3.5 seconds',
          notice_until = null, updated_at = now()
      where room_code = p_room_code
      returning * into v_state;
      return v_state;
    end if;

    update public.players
    set is_eliminated = true
    where id = v_state.asking_detective_id
      and role = 'detective'
      and room_code = p_room_code;

    if public.active_detective_count(p_room_code) <= 0 then
      v_winner := 'spies';
      update public.rooms set status = 'finished' where room_code = p_room_code;
    end if;

    update public.rounds
    set guessed_player_id = null, is_correct = false, eliminated_player_id = v_state.asking_detective_id
    where room_code = p_room_code and round_number = v_state.round_number;

    update public.room_round_state
    set phase = case when v_winner is null then 'resolution' else 'finished' end,
        eliminated_player_id = v_state.asking_detective_id,
        is_correct = false,
        winner = v_winner,
        phase_started_at = now(),
        phase_ends_at = case when v_winner is null then now() + interval '3.5 seconds' else null end,
        notice_until = now() + interval '3.5 seconds',
        updated_at = now()
    where room_code = p_room_code
    returning * into v_state;
    return v_state;
  elsif v_state.phase = 'resolution' then
    if public.active_detective_count(p_room_code) <= 0 then
      update public.rooms set status = 'finished' where room_code = p_room_code;
      update public.room_round_state
      set phase = 'finished', winner = 'spies', phase_started_at = now(), phase_ends_at = null, notice_until = null, updated_at = now()
      where room_code = p_room_code
      returning * into v_state;
      return v_state;
    end if;

    if public.active_human_spy_count(p_room_code) <= 0 then
      update public.rooms set status = 'finished' where room_code = p_room_code;
      update public.room_round_state
      set phase = 'finished', winner = 'detectives', phase_started_at = now(), phase_ends_at = null, notice_until = null, updated_at = now()
      where room_code = p_room_code
      returning * into v_state;
      return v_state;
    end if;

    v_next_round := v_state.round_number + 1;
    update public.rooms set current_round = v_next_round where room_code = p_room_code;
    delete from public.round_answers where room_code = p_room_code and round_number < v_next_round - 2;
    update public.room_round_state
    set round_number = v_next_round, phase = 'planning', asking_detective_id = null, prompt_text = null,
        guessed_player_id = null, eliminated_player_id = null, is_correct = null,
        phase_started_at = now(), phase_ends_at = now() + interval '2 minutes',
        notice_until = null, updated_at = now()
    where room_code = p_room_code
    returning * into v_state;

    perform public.assign_round_aliases(p_room_code, v_next_round);
    return v_state;
  end if;

  return v_state;
end;
$$;
