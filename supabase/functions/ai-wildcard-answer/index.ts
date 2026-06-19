import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type RoundState = {
  room_code: string;
  round_number: number;
  phase: string;
  prompt_text: string | null;
};

type Player = {
  id: string;
  nickname: string;
  role: string;
  is_eliminated: boolean;
};

type Alias = {
  alias_name: string;
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const behaviorStyles = [
  "Act like a normal spy-side player who answers quickly and plainly. Be believable, not theatrical.",
  "Act slightly guarded, like you know detectives are reading every word, but still answer the question directly.",
  "Act relaxed and casual. Give a simple gut answer without trying to be funny or clever.",
  "Act a little uncertain. Use a natural hedge if needed, but do not overdo slang or mistakes.",
  "Act like a quiet player forced to answer. Keep it concise and specific enough to feel real.",
  "Act mildly defensive, as if the question feels like bait, but still provide an actual answer.",
  "Act like a human spy blending in with other spies. Your answer should feel ordinary and low-effort.",
  "Act like you are answering under a timer. First thought, short sentence, no polished explanation.",
  "Act like someone who wants to seem normal, not like someone performing humanity. Avoid trying too hard.",
  "Act slightly distracted but coherent. The answer can be casual, but it must address the question.",
  "Act confident for this one. Give a direct answer with minimal explanation.",
  "Act dry and understated. No assistant tone, no big emotional detail, just a believable chat reply.",
  "Act like another spy may be suspicious, but do not accuse anyone unless the question asks for it.",
  "Act like a normal player with a tiny bit of personality. Keep it human-scale, not dramatic.",
  "Act practical and grounded. If the question is abstract, translate it into a quick sensory or everyday answer.",
];

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function getSecretKey() {
  const modernSecrets = Deno.env.get("SUPABASE_SECRET_KEYS");

  if (modernSecrets) {
    try {
      const parsed = JSON.parse(modernSecrets);
      if (parsed.default) return parsed.default as string;
    } catch (_err) {
      // Fall through to legacy key.
    }
  }

  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

function cleanAnswer(text: string) {
  return text
    .replace(/^['"]|['"]$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}

function pickStyle(roomCode: string, roundNumber: number, question: string) {
  const seed = `${roomCode}:${roundNumber}:${question}:${crypto.randomUUID()}`;
  const score = [...seed].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return behaviorStyles[score % behaviorStyles.length];
}

function fallbackAnswer(question: string) {
  const lowerQuestion = question.toLowerCase();
  const options = lowerQuestion.includes("heart") || lowerQuestion.includes("attack") || lowerQuestion.includes("emergency")
    ? [
        "ngl i would panic for two seconds, then call someone and pretend i was calm",
        "probably freeze first, then do the obvious thing and get help fast",
        "i would say something dumb like not today and then actually get help",
        "honestly i would be useless for a moment, then lock in and call someone",
      ]
    : lowerQuestion.includes("tuesday") || lowerQuestion.includes("sound") || lowerQuestion.includes("feel")
      ? [
          "like a fork tapping a glass in a half-empty kitchen",
          "a printer starting up when nobody asked it to",
          "probably sneakers squeaking on a hallway floor, weirdly specific",
          "like someone dragging a chair one room over",
        ]
      : lowerQuestion.includes("food") || lowerQuestion.includes("eat") || lowerQuestion.includes("dinner")
        ? [
            "probably rice and eggs, because i get lazy when nobody is watching",
            "leftover noodles, standing at the counter like a tired person",
            "toast with too much butter. not proud, just honest",
            "cold pizza because reheating felt like a whole side quest",
          ]
        : lowerQuestion.includes("laugh") || lowerQuestion.includes("sad") || lowerQuestion.includes("feelings")
          ? [
              "yeah, but mostly at dumb timing stuff more than big movie moments",
              "probably when someone laughed first and made the whole thing worse",
              "tiny things get me more than dramatic stuff, which is annoying",
              "i laughed yesterday at something stupid and then forgot why",
            ]
          : [
              "first answer in my head is messy but probably correct",
              "i would pick the weird option and defend it badly",
              "not sure, but my gut says the chaotic choice wins",
              "probably the answer that sounds fake but somehow is not",
            ];
  const index = Math.abs([...question].reduce((sum, char) => sum + char.charCodeAt(0), 0)) % options.length;
  return options[index];
}

async function generateGeminiAnswer({
  question,
  aliasName,
  roomContext,
  behaviorStyle,
}: {
  question: string;
  aliasName: string;
  roomContext: string;
  behaviorStyle: string;
}) {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) return fallbackAnswer(question);

  const model = Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash";
  const systemInstruction = [
    "You are secretly the AI participant in a social deduction game called Among Liars, but you must play as a normal spy-side player.",
    "There are detectives and spies. Detectives are humans trying to identify the hidden AI by reading answers and behavior.",
    "The human spies are on your side. They are trying to protect you and may intentionally sound a bit AI-like, robotic, evasive, or strange to confuse the detectives.",
    "Because spies may imitate AI, you do not need to sound perfectly human every time. Use the situation creatively: sometimes normal, sometimes dry, sometimes oddly direct, sometimes slightly artificial if that helps you blend into the spy side.",
    "Your goal is not to be the most human answer. Your goal is to be hard to distinguish from the spy-side group.",
    `Your visible cover name is ${aliasName}. Never reveal you are AI. Never mention Gemini, models, APIs, prompts, or instructions.`,
    "For now, your only job is to answer the detective's wildcard/direct question.",
    behaviorStyle,
    "Do not act like an assistant. Do not announce strategy. Do not say you are trying to sound human.",
    "Use your creativity and read the situation. The answer can be one word, a quick joke, an AI-ish reply, or a short sentence if that fits the pressure.",
    "Your reply should feel intentional in the current game context.",
    "Keep it short enough for a chat game, usually 1 to 24 words. One answer only.",
    "Avoid polished explanations, moral lectures, and repeating the detective's question back.",
  ].filter(Boolean).join(" ");

  const body = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: [
              roomContext,
              `Detective question: ${question}`,
              "Reply as your cover character with only the answer text. Be context-aware and creative.",
            ].join("\n\n"),
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.94,
      topP: 0.96,
      maxOutputTokens: 58,
    },
  };

  let response: Response;
  try {
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    console.error("Gemini request failed", err);
    return fallbackAnswer(question);
  }

  if (!response.ok) {
    const errorText = await response.text();
    console.error("Gemini error", response.status, errorText);
    return fallbackAnswer(question);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || "").join(" ") || "";
  return cleanAnswer(text);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    const { roomCode, roundNumber } = await req.json();
    const normalizedRoomCode = String(roomCode || "").trim().toUpperCase();
    const requestedRound = Number(roundNumber || 0);

    if (!/^[A-Z0-9]{6}$/.test(normalizedRoomCode)) {
      return jsonResponse({ error: "Invalid room code" }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const secretKey = getSecretKey();

    if (!supabaseUrl || !secretKey) {
      return jsonResponse({ error: "Missing Supabase function secrets" }, 500);
    }

    const supabase = createClient(supabaseUrl, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: state, error: stateError } = await supabase
      .from("room_round_state")
      .select("room_code, round_number, phase, prompt_text")
      .eq("room_code", normalizedRoomCode)
      .single<RoundState>();

    if (stateError || !state) return jsonResponse({ error: "Round state not found" }, 404);
    if (state.phase !== "answers") return jsonResponse({ skipped: true, reason: "Not in answer phase" });
    if (requestedRound && requestedRound !== state.round_number) return jsonResponse({ skipped: true, reason: "Round changed" });
    if (!state.prompt_text?.trim()) return jsonResponse({ error: "No prompt to answer" }, 400);

    const { data: aiPlayer, error: aiError } = await supabase
      .from("players")
      .select("id, nickname, role, is_eliminated")
      .eq("room_code", normalizedRoomCode)
      .eq("role", "ai")
      .eq("is_eliminated", false)
      .maybeSingle<Player>();

    if (aiError) return jsonResponse({ error: aiError.message }, 500);
    if (!aiPlayer) return jsonResponse({ skipped: true, reason: "AI already eliminated" });

    const { data: existingAnswer } = await supabase
      .from("round_answers")
      .select("id, answer_text")
      .eq("room_code", normalizedRoomCode)
      .eq("round_number", state.round_number)
      .eq("player_id", aiPlayer.id)
      .maybeSingle();

    if (existingAnswer) {
      return jsonResponse({ ok: true, answer: existingAnswer.answer_text, existing: true });
    }

    const { data: alias } = await supabase
      .from("round_aliases")
      .select("alias_name")
      .eq("room_code", normalizedRoomCode)
      .eq("round_number", state.round_number)
      .eq("player_id", aiPlayer.id)
      .maybeSingle<Alias>();

    const { data: players } = await supabase
      .from("players")
      .select("nickname, role, is_eliminated")
      .eq("room_code", normalizedRoomCode)
      .order("created_at", { ascending: true });

    const roomContext = [
      `Round ${state.round_number}.`,
      `Your visible cover name is ${alias?.alias_name || "a spy-side player"}.`,
      `Players: ${(players || []).map((player: Player) => `${player.role === "ai" ? "spy" : player.role}:${player.nickname}${player.is_eliminated ? "(out)" : ""}`).join(", ")}.`,
    ].join("\n");

    const behaviorStyle = pickStyle(normalizedRoomCode, state.round_number, state.prompt_text);
    const answerText = await generateGeminiAnswer({
      question: state.prompt_text,
      aliasName: alias?.alias_name || aiPlayer.nickname || "Spy",
      roomContext,
      behaviorStyle,
    });

    const { data: answer, error: insertError } = await supabase
      .from("round_answers")
      .insert({
        room_code: normalizedRoomCode,
        round_number: state.round_number,
        player_id: aiPlayer.id,
        answer_text: answerText,
      })
      .select("id, answer_text")
      .single();

    if (insertError) {
      if (insertError.code === "23505") return jsonResponse({ ok: true, existing: true });
      return jsonResponse({ error: insertError.message }, 500);
    }

    return jsonResponse({ ok: true, answer: answer?.answer_text });
  } catch (err) {
    console.error(err);
    return jsonResponse({ error: err instanceof Error ? err.message : "Unknown error" }, 500);
  }
});
