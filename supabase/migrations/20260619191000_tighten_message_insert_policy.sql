drop policy if exists "messages can be sent" on public.messages;

create policy "active players can send messages"
on public.messages
for insert
to anon, authenticated
with check (
  player_id is not null
  and exists (
    select 1
    from public.players
    where players.id = messages.player_id
      and players.room_code = messages.room_code
      and players.is_eliminated = false
  )
);

revoke execute on function public.prevent_eliminated_player_message() from anon, authenticated;
