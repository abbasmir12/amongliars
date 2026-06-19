import { supabase } from "./supabase";

export function makeRoomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
}

export function normalizeRoomCode(roomCode) {
  return roomCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
}

export async function createRoom(nickname) {
  const roomCode = makeRoomCode();
  const { error: roomError } = await supabase.from("rooms").insert({ room_code: roomCode });
  if (roomError) throw roomError;
  return joinRoom(roomCode, nickname);
}

export async function joinRoom(roomCode, nickname) {
  const normalizedRoomCode = normalizeRoomCode(roomCode);
  const cleanName = nickname.trim().slice(0, 24);

  if (normalizedRoomCode.length !== 6) {
    throw new Error("Enter a 6-character room code.");
  }

  if (!cleanName) {
    throw new Error("Enter a nickname.");
  }

  const { data: room, error: roomError } = await supabase
    .from("rooms")
    .select("*")
    .eq("room_code", normalizedRoomCode)
    .maybeSingle();

  if (roomError) throw roomError;
  if (!room) throw new Error("Room not found.");

  const { data: player, error: playerError } = await supabase
    .from("players")
    .insert({ room_code: normalizedRoomCode, nickname: cleanName })
    .select("*")
    .single();

  if (playerError) throw playerError;
  return { room, player };
}

export async function joinRandomRoom(nickname) {
  const cleanName = nickname.trim().slice(0, 24);
  if (!cleanName) throw new Error("Enter a nickname.");

  const { data, error } = await supabase.rpc("join_random_room", { p_nickname: cleanName }).single();
  if (error) throw error;

  return {
    room: {
      room_code: data.room_code,
      status: data.room_status,
    },
    player: {
      id: data.player_id,
      room_code: data.room_code,
      nickname: data.player_nickname,
      session_token: data.player_session_token,
      role: "unassigned",
      team: "none",
      is_eliminated: false,
      has_used_wildcard: false,
    },
  };
}

export async function loadRoomState(roomCode) {
  const normalizedRoomCode = normalizeRoomCode(roomCode);
  const [
    { data: room, error: roomError },
    { data: players, error: playersError },
    { data: messages, error: messagesError },
    { data: roundState, error: roundStateError },
    { data: roundAnswers, error: roundAnswersError },
    { data: roundAliases, error: roundAliasesError },
    { data: rounds, error: roundsError },
  ] =
    await Promise.all([
      supabase.from("rooms").select("*").eq("room_code", normalizedRoomCode).maybeSingle(),
      supabase.from("players").select("*").eq("room_code", normalizedRoomCode).order("created_at", { ascending: true }),
      supabase
        .from("messages")
        .select("*, players(nickname)")
        .eq("room_code", normalizedRoomCode)
        .order("created_at", { ascending: true }),
      supabase.from("room_round_state").select("*").eq("room_code", normalizedRoomCode).maybeSingle(),
      supabase
        .from("round_answers")
        .select("*, players(nickname)")
        .eq("room_code", normalizedRoomCode)
        .order("created_at", { ascending: true }),
      supabase
        .from("round_aliases")
        .select("*")
        .eq("room_code", normalizedRoomCode)
        .order("round_number", { ascending: true })
        .order("created_at", { ascending: true }),
      supabase
        .from("rounds")
        .select("*")
        .eq("room_code", normalizedRoomCode)
        .order("round_number", { ascending: true }),
    ]);

  if (roomError) throw roomError;
  if (playersError) throw playersError;
  if (messagesError) throw messagesError;
  if (roundStateError) throw roundStateError;
  if (roundAnswersError) throw roundAnswersError;
  if (roundAliasesError) throw roundAliasesError;
  if (roundsError) throw roundsError;
  return {
    room,
    players: players || [],
    messages: messages || [],
    roundState,
    roundAnswers: roundAnswers || [],
    roundAliases: roundAliases || [],
    rounds: rounds || [],
  };
}

export async function sendMessage({ roomCode, playerId, text, chatType = "public" }) {
  const messageText = text.trim();
  if (!messageText) return null;

  const { data, error } = await supabase
    .from("messages")
    .insert({
      room_code: normalizeRoomCode(roomCode),
      player_id: playerId,
      message_text: messageText,
      chat_type: chatType,
    })
    .select("*, players(nickname)")
    .single();

  if (error) throw error;
  return data;
}

export const sendPublicMessage = sendMessage;

export async function updateRoomStatus(roomCode, status) {
  const { data, error } = await supabase
    .from("rooms")
    .update({ status, current_round: status === "playing" ? 1 : 0 })
    .eq("room_code", normalizeRoomCode(roomCode))
    .select("*")
    .single();

  if (error) throw error;
  return data;
}

export async function startRoom(roomCode) {
  const { data, error } = await supabase.rpc("start_room", { p_room_code: normalizeRoomCode(roomCode) }).single();
  if (error) throw error;
  return {
    room_code: data.room_code,
    status: data.room_status,
    current_round: data.current_round,
  };
}

export async function ensureRoundState(roomCode) {
  const { data, error } = await supabase.rpc("ensure_round_state", { p_room_code: normalizeRoomCode(roomCode) }).single();
  if (error) throw error;
  return data;
}

export async function advanceRoundPhase(roomCode) {
  const { data, error } = await supabase.rpc("advance_round_phase", { p_room_code: normalizeRoomCode(roomCode) }).single();
  if (error) throw error;
  return data;
}

export async function submitRoundPrompt({ roomCode, playerId, promptText }) {
  const { data, error } = await supabase.rpc("submit_round_prompt", {
    p_room_code: normalizeRoomCode(roomCode),
    p_player_id: playerId,
    p_prompt_text: promptText.trim(),
  }).single();
  if (error) throw error;
  return data;
}

export async function submitRoundAnswer({ roomCode, roundNumber, playerId, answerText }) {
  const { data, error } = await supabase.rpc("submit_round_answer", {
    p_room_code: normalizeRoomCode(roomCode),
    p_round_number: roundNumber,
    p_player_id: playerId,
    p_answer_text: answerText.trim(),
  }).single();
  if (error) throw error;
  return data;
}

export async function submitRoundGuess({ roomCode, playerId, guessedPlayerId }) {
  const { data, error } = await supabase.rpc("submit_round_guess", {
    p_room_code: normalizeRoomCode(roomCode),
    p_player_id: playerId,
    p_guessed_player_id: guessedPlayerId,
  }).single();
  if (error) throw error;
  return data;
}

export async function invokeAiWildcardAnswer({ roomCode, roundNumber }) {
  const { data, error } = await supabase.functions.invoke("ai-wildcard-answer", {
    body: {
      roomCode: normalizeRoomCode(roomCode),
      roundNumber,
    },
  });
  if (error) throw error;
  return data;
}

export async function repairLiveDetectiveFinishedRoom(roomCode) {
  const { data, error } = await supabase.rpc("repair_live_detective_finished_room", {
    p_room_code: normalizeRoomCode(roomCode),
  }).single();
  if (error) throw error;
  return data;
}

export function subscribeToRoom({
  roomCode,
  onRoomChange = () => {},
  onPlayerChange = () => {},
  onMessageInsert = () => {},
  onRoundChange = () => {},
  onAnswerChange = () => {},
  onAliasChange = () => {},
  onRoundRecordChange = () => {},
}) {
  const normalizedRoomCode = normalizeRoomCode(roomCode);
  const channel = supabase
    .channel(`room:${normalizedRoomCode}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "rooms",
        filter: `room_code=eq.${normalizedRoomCode}`,
      },
      onRoomChange,
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "players",
        filter: `room_code=eq.${normalizedRoomCode}`,
      },
      onPlayerChange,
    )
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "messages",
        filter: `room_code=eq.${normalizedRoomCode}`,
      },
      onMessageInsert,
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "room_round_state",
        filter: `room_code=eq.${normalizedRoomCode}`,
      },
      onRoundChange,
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "round_answers",
        filter: `room_code=eq.${normalizedRoomCode}`,
      },
      onAnswerChange,
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "round_aliases",
        filter: `room_code=eq.${normalizedRoomCode}`,
      },
      onAliasChange,
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "rounds",
        filter: `room_code=eq.${normalizedRoomCode}`,
      },
      onRoundRecordChange,
    )
    .subscribe();

  return () => supabase.removeChannel(channel);
}
