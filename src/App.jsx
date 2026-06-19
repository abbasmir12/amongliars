import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Bot,
  Check,
  CheckCheck,
  CircleHelp,
  Clock3,
  Eye,
  Lock,
  MessageSquare,
  MousePointer2,
  Search,
  Send,
  Shield,
  Skull,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { players, roles, transcript, wildcardQuestions } from "./gameData";
import {
  advanceRoundPhase,
  createRoom,
  ensureRoundState,
  invokeAiWildcardAnswer,
  joinRandomRoom,
  joinRoom,
  loadRoomState,
  repairLiveDetectiveFinishedRoom,
  sendMessage,
  startRoom,
  submitRoundAnswer,
  submitRoundGuess,
  submitRoundPrompt,
  subscribeToRoom,
} from "./lib/gameApi";

const ease = [0.22, 1, 0.36, 1];
const card = {
  hidden: { opacity: 0, y: 28, scale: 0.98 },
  show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.55, ease } },
};

function initials(name = "?") {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "?";
}

function avatarStyleFor(player = {}) {
  const seed = seededScore("avatar", player.id || player.name || "?");
  const palettes = [
    ["#050505", "#fffaf0", "#d8cfbf"],
    ["#fffaf0", "#050505", "#c7352c"],
    ["#1f7a3f", "#fffaf0", "#050505"],
    ["#c7352c", "#fffaf0", "#050505"],
    ["#d8cfbf", "#050505", "#fffaf0"],
    ["#171717", "#fffaf0", "#1f7a3f"],
  ];
  const [base, text, stripe] = palettes[seed % palettes.length];
  const angle = 25 + (seed % 120);
  const stripeSize = 8 + (seed % 9);
  return {
    "--avatar-bg": base,
    "--avatar-fg": text,
    "--avatar-stripe": stripe,
    "--avatar-angle": `${angle}deg`,
    "--avatar-stripe-size": `${stripeSize}px`,
  };
}

function seededScore(seed, value = "") {
  const text = `${seed}:${value}`;
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededShuffle(items, seed) {
  return [...items].sort((left, right) => seededScore(seed, left.id || left.player_id || left.name) - seededScore(seed, right.id || right.player_id || right.name));
}

function obfuscatedPlayerOrder(items, seed, localPlayerId = null) {
  const active = seededShuffle(items.filter((player) => player.state !== "eliminated"), `${seed}:active`);
  const eliminated = seededShuffle(items.filter((player) => player.state === "eliminated"), `${seed}:eliminated`);
  const ordered = [...active, ...eliminated];
  if (!localPlayerId) return ordered;
  const ownPlayer = ordered.find((player) => player.id === localPlayerId);
  if (!ownPlayer) return ordered;
  return [ownPlayer, ...ordered.filter((player) => player.id !== localPlayerId)];
}

function playerFromRow(row, index = 0, localPlayerId = null, aliasName = null) {
  if (!row) return players[index % players.length];
  const roleLabel = row.team === "detective" || row.role === "detective"
    ? "DETECTIVE"
    : row.team === "spy" || row.role === "spy" || row.role === "ai"
      ? "SPY"
      : "HUMAN";
  const displayName = aliasName || row.nickname;
  return {
    id: row.id,
    name: displayName?.toUpperCase() || "PLAYER",
    realName: row.nickname?.toUpperCase() || "PLAYER",
    aliasName,
    role: roleLabel,
    roleLabel,
    rawRole: row.role,
    team: row.team,
    state: row.is_eliminated ? "eliminated" : "online",
    mark: initials(displayName),
    raw: row,
  };
}

function formatTime(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function formatDuration(totalSeconds = 0) {
  const safeSeconds = Math.max(0, Math.ceil(totalSeconds));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function secondsUntil(value, now = Date.now()) {
  if (!value) return 0;
  return Math.max(0, Math.ceil((new Date(value).getTime() - now) / 1000));
}

function phaseTitle(phase) {
  const titles = {
    planning: "Team planning",
    question: "Detective question",
    answers: "Spy answers",
    guessing: "Final read",
    resolution: "Elimination",
    finished: "Game over",
  };
  return titles[phase] || "Round";
}

function Avatar({ player, large = false }) {
  return (
    <span className={large ? "avatar avatar-large" : "avatar"} style={avatarStyleFor(player)}>
      <span>{player.mark}</span>
    </span>
  );
}

const pages = [
  ["home", "Home"],
  ["room", "Play Room"],
  ["rules", "Rules"],
  ["roles", "Roles"],
  ["turing", "Turing"],
];

function Button({ children, variant = "black", className = "", onClick, type = "button", disabled = false }) {
  return (
    <motion.button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`button button-${variant} ${className}`}
      whileHover={{ y: -3, boxShadow: "8px 8px 0 #000" }}
      whileTap={{ y: 0, boxShadow: "3px 3px 0 #000" }}
    >
      {children}
    </motion.button>
  );
}

function SiteNav({ currentPage, navigate }) {
  return (
    <nav className="nav site-nav">
      <button className="brand brand-button" onClick={() => navigate("home")}>
        <span><Bot size={22} /></span>
        <strong>Among Liars</strong>
      </button>
      <div className="nav-links">
        {pages.map(([id, label]) => (
          <button
            key={id}
            className={currentPage === id ? "active" : ""}
            onClick={() => navigate(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <Button variant="white" onClick={() => navigate("room")}>Create Room</Button>
    </nav>
  );
}

function PageShell({ children, className = "" }) {
  return (
    <motion.main
      className={`app ${className}`}
      initial="hidden"
      animate="show"
      exit={{ opacity: 0, y: -18, transition: { duration: 0.2 } }}
      transition={{ staggerChildren: 0.08 }}
    >
      {children}
    </motion.main>
  );
}

function PageIntro({ kicker, title, text, dark = false }) {
  return (
    <motion.section className={dark ? "page-intro page-intro-dark" : "page-intro"} variants={card}>
      <span className="label">{kicker}</span>
      <h1>{title}</h1>
      <p>{text}</p>
    </motion.section>
  );
}

function Hero({ navigate }) {
  return (
    <motion.section className="hero" variants={card}>
      <div className="nav hero-nav">
        <button className="brand brand-button" onClick={() => navigate("home")}>
          <span><Bot size={22} /></span>
          <strong>Among Liars</strong>
        </button>
        <div className="nav-links">
          <button onClick={() => navigate("rules")}>Rules</button>
          <button onClick={() => navigate("room")}>Rooms</button>
          <button onClick={() => navigate("turing")}>Turing</button>
          <button onClick={() => navigate("roles")}>Roles</button>
        </div>
        <Button variant="white" onClick={() => navigate("room")}>Join Waitlist</Button>
      </div>

      <div className="hero-grid">
        <div className="hero-copy">
          <span className="label">Elimination / Turing test / Gemini AI</span>
          <h1>One player is not a player.</h1>
          <p>
            Six humans enter a public chat. One Gemini-powered liar slips into the spy side.
            Detectives win by reading tone, timing, and the suspicious parts of normal.
          </p>
          <div className="hero-actions">
            <Button onClick={() => navigate("room")}>Start a Room <ArrowRight size={18} /></Button>
            <Button variant="white" onClick={() => navigate("rules")}>Learn Rules</Button>
          </div>
        </div>

        <motion.div className="poster-card" whileHover={{ rotate: -1.5, y: -5 }}>
          <div className="poster-top">
            <span>ROOM</span>
            <strong>SOL621</strong>
          </div>
          <div className="face">
            <span className="face-eye left" />
            <span className="face-eye right" />
            <span className="face-dot left" />
            <span className="face-dot right" />
            <span className="face-mouth" />
            <span className="face-cut" />
          </div>
          <div className="poster-foot">
            <span>7 seats</span>
            <span>1 hidden machine</span>
          </div>
        </motion.div>
      </div>

      <div className="stat-strip">
        <article><strong>03</strong><span>Detectives</span></article>
        <article><strong>03</strong><span>Spies</span></article>
        <article><strong>01</strong><span>AI body</span></article>
        <article><strong>60s</strong><span>Guess window</span></article>
      </div>
    </motion.section>
  );
}

function Roster({ collapsed, setCollapsed, roomPlayers = players, localPlayerId }) {
  const activePlayers = roomPlayers.filter((player) => player.state !== "eliminated");
  const eliminatedPlayers = roomPlayers.filter((player) => player.state === "eliminated");

  function renderPlayer(player) {
    return (
      <motion.button
        key={player.id}
        className={`player-row ${player.id === localPlayerId ? "is-me" : ""}`}
        whileHover={{ x: 8 }}
      >
          <Avatar player={player} />
          <span className="player-copy">
            <strong>{player.name} {player.id === localPlayerId ? <CheckCheck size={15} /> : null}</strong>
          <small>{player.roleLabel || player.role} / {player.state}</small>
        </span>
      </motion.button>
    );
  }

  return (
    <motion.aside className={collapsed ? "panel roster roster-collapsed" : "panel roster"} variants={card}>
      <header>
        <span className="label">{collapsed ? "S" : "Suspects"}</span>
        <button className="collapse-button" onClick={() => setCollapsed((value) => !value)} aria-label={collapsed ? "Expand suspects" : "Collapse suspects"}>
          <Users size={18} />
        </button>
      </header>
      <div className="roster-sections">
        <section className="roster-section roster-section-active">
          <div className="roster-section-title">
            <span>{collapsed ? "Live" : "Active Suspects"}</span>
            <strong>{activePlayers.length}</strong>
          </div>
          <div className="player-list">
            {activePlayers.map(renderPlayer)}
          </div>
        </section>
        <section className="roster-section roster-section-eliminated">
          <div className="roster-section-title">
            <span>{collapsed ? "Out" : "Eliminated Players"}</span>
            <strong>{eliminatedPlayers.length}</strong>
          </div>
          <div className="player-list eliminated-player-list">
            {eliminatedPlayers.length ? eliminatedPlayers.map(renderPlayer) : (
              <p className="empty-eliminated">No one is out yet.</p>
            )}
          </div>
        </section>
      </div>
    </motion.aside>
  );
}

function Chat({ roomCode = "SOL621", roomMessages, roomPlayers = players, localPlayer, roundState, nowSeconds, onSendMessage }) {
  const [draft, setDraft] = useState("");
  const isEliminated = Boolean(localPlayer?.is_eliminated);
  const publicMessages = Array.isArray(roomMessages) ? roomMessages.filter((message) => message.chat_type === "public") : undefined;
  const displayMessages = publicMessages
    ? publicMessages.map((message) => {
        const rowPlayer = roomPlayers.find((player) => player.id === message.player_id);
        return {
          id: message.id,
          name: rowPlayer?.name || message.players?.nickname?.toUpperCase() || "UNKNOWN",
          text: message.message_text,
          time: formatTime(message.created_at),
          player: rowPlayer || { name: "UNKNOWN", mark: "?", role: "HUMAN", state: "online" },
        };
      })
    : transcript.map(([name, text, time], index) => ({
        id: `${name}-${time}-${index}`,
        name,
        text,
        time,
        player: players.find((item) => item.name === name),
      }));

  async function handleSubmit(event) {
    event.preventDefault();
    if (!draft.trim() || !localPlayer || isEliminated) return;
    await onSendMessage?.(draft, "public");
    setDraft("");
  }

  return (
    <motion.section className="panel chat" variants={card}>
      <div className="view-badge-row">
        <span className="view-badge">Public transcript</span>
        <span className="view-chip">{roomCode}</span>
        <span className="view-chip">Round {roundState?.round_number || 1}</span>
        <strong className="view-chip view-chip-dark"><Clock3 size={14} /> {formatDuration(nowSeconds)}</strong>
      </div>
      <div className="messages">
        {displayMessages.map((message, index) => {
          return (
            <motion.article
              key={message.id}
              className={message.name === "KITE" ? "message flagged" : "message"}
              initial={{ opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.25 + index * 0.08, ease }}
            >
              <Avatar player={message.player} />
              <div>
                <header><strong>{message.name}</strong><time>{message.time}</time></header>
                <p>{message.text}</p>
              </div>
            </motion.article>
          );
        })}
      </div>
      <form className="composer" onSubmit={handleSubmit}>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          disabled={!localPlayer || isEliminated}
          placeholder={isEliminated ? "You are eliminated. Spectator mode only." : localPlayer ? "Type like every word will be used against you..." : "Join a room to chat..."}
        />
        <Button className="send-button" type="submit" disabled={!localPlayer || isEliminated}><Send size={18} /></Button>
      </form>
    </motion.section>
  );
}

function PrivateChat({ team, roomCode = "SOL621", roomMessages, roomPlayers = players, localPlayer, roundState, nowSeconds, onSendMessage }) {
  const [draft, setDraft] = useState("");
  const isEliminated = Boolean(localPlayer?.is_eliminated);
  const chatType = team === "detective" ? "detective_private" : "spy_private";
  const fallbackLines = team === "detective"
    ? [
        ["MINA", "Kite keeps answering in balanced sentences. Feels rehearsed."],
        ["JULES", "Ask something sensory. If they get poetic, that's weird."],
        ["NOVA", "I want pressure on Kite and Vega next."],
      ]
    : [
        ["ROOK", "Don't all defend the same person. It looks staged."],
        ["VEGA", "Push Nova a little. They're leading too hard."],
        ["KITE", "yeah keep it messy. messy looks real"],
      ];
  const privateMessages = Array.isArray(roomMessages) ? roomMessages.filter((message) => message.chat_type === chatType) : undefined;
  const displayMessages = privateMessages
    ? privateMessages.map((message) => {
        const rowPlayer = roomPlayers.find((player) => player.id === message.player_id);
        return {
          id: message.id,
          name: rowPlayer?.name || message.players?.nickname?.toUpperCase() || "UNKNOWN",
          text: message.message_text,
          time: formatTime(message.created_at),
          player: rowPlayer || { name: "UNKNOWN", mark: "?", role: "HUMAN", state: "online" },
        };
      })
    : fallbackLines.map(([name, text], index) => ({
        id: `${team}-${name}-${index}`,
        name,
        text,
        time: "private",
        player: players.find((item) => item.name === name),
      }));

  async function handleSubmit(event) {
    event.preventDefault();
    if (!draft.trim() || !localPlayer || isEliminated) return;
    await onSendMessage?.(draft, chatType);
    setDraft("");
  }

  return (
    <motion.section className="panel chat private-workspace" variants={card}>
      <div className="view-badge-row">
        <span className="view-badge">{team === "detective" ? "Private line" : "Spy channel"}</span>
        <span className="view-chip">{roomCode}</span>
        <span className="view-chip">Round {roundState?.round_number || 1}</span>
        <strong className="view-chip view-chip-dark"><Lock size={14} /> {formatDuration(nowSeconds)}</strong>
      </div>
      <div className="messages">
        {displayMessages.map((message, index) => {
          return (
            <motion.article
              key={message.id}
              className={message.name === "KITE" ? "message flagged" : "message"}
              initial={{ opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.25 + index * 0.08, ease }}
            >
              <Avatar player={message.player} />
              <div>
                <header><strong>{message.name}</strong><time>{message.time}</time></header>
                <p>{message.text}</p>
              </div>
            </motion.article>
          );
        })}
      </div>
      <form className="composer" onSubmit={handleSubmit}>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          disabled={!localPlayer || isEliminated}
          placeholder={isEliminated ? "You are eliminated. Spectator mode only." : `Message ${team === "detective" ? "detectives" : "spies"} privately...`}
        />
        <Button className="send-button" type="submit" disabled={!localPlayer || isEliminated}><Send size={18} /></Button>
      </form>
    </motion.section>
  );
}

function UnreadBadge({ count }) {
  if (!count) return null;
  return <span className="unread-badge">{count > 9 ? "9+" : count}</span>;
}

function ControlColumn({ setActiveView, privateView, unreadCounts = {}, roomPlayers = [] }) {
  const remainingDetectives = roomPlayers.filter((player) => player.rawRole === "detective" && player.state !== "eliminated").length;
  const remainingSpies = roomPlayers.filter((player) => ["spy", "ai"].includes(player.rawRole) && player.state !== "eliminated").length;

  return (
    <motion.aside className="control-column" variants={card}>
      <section className="room-card black-card">
        <header><Lock size={18} /><span>Private rooms</span></header>
        <div className="remaining-grid">
          <article>
            <span>Detectives</span>
            <strong>{remainingDetectives}</strong>
          </article>
          <article>
            <span>Spy side</span>
            <strong>{remainingSpies}</strong>
          </article>
        </div>
        {privateView ? (
          <button onClick={() => setActiveView(privateView.id)}>
            {privateView.id === "detective" ? <Shield size={19} /> : <Skull size={19} />}
            <span><strong>{privateView.label} Room</strong><small>Your team line</small></span>
            <UnreadBadge count={unreadCounts[privateView.id]} />
          </button>
        ) : (
          <p className="private-room-empty">Role room unlocks after the match starts.</p>
        )}
      </section>

      <section className="room-card wildcard-card">
        <CircleHelp size={42} />
        <h3>Break the script.</h3>
        <p>Ask everyone one weird question. The AI has to answer too.</p>
        <Button onClick={() => setActiveView("wildcard")}>Use Wildcard</Button>
      </section>
    </motion.aside>
  );
}

function RoomWorkspace({
  activeView,
  setActiveView,
  privateView,
  unreadCounts = {},
  roomCode,
  roomPlayers,
  roomMessages,
  localPlayer,
  roundState,
  rounds,
  roundAliases,
  roundAnswers,
  nowSeconds,
  onSendMessage,
  onSubmitPrompt,
  onSubmitAnswer,
  onSubmitGuess,
}) {
  const views = [
    ["public", "Public"],
    ...(privateView ? [[privateView.id, privateView.label]] : []),
    ["wildcard", "Wildcard"],
    ["guess", "Guess"],
    ["result", "Result"],
  ];

  return (
    <motion.section className="workspace" variants={card}>
      <div className="workspace-topline">
        <div className="workspace-tabs" role="tablist" aria-label="Room views">
          {views.map(([id, label]) => (
            <button
              key={id}
              className={activeView === id ? "active" : ""}
              onClick={() => setActiveView(id)}
            >
              {label}
              <UnreadBadge count={unreadCounts[id]} />
            </button>
          ))}
        </div>
      </div>
      <div className="workspace-stage">
        <AnimatePresence mode="wait">
          {activeView === "public" && (
            <Chat
              key="public"
              roomCode={roomCode}
              roomPlayers={roomPlayers}
              roomMessages={roomMessages}
              localPlayer={localPlayer}
              roundState={roundState}
              nowSeconds={nowSeconds}
              onSendMessage={onSendMessage}
            />
          )}
          {activeView === "detective" && (
            <PrivateChat
              key="detective"
              team="detective"
              roomCode={roomCode}
              roomPlayers={roomPlayers}
              roomMessages={roomMessages}
              localPlayer={localPlayer}
              roundState={roundState}
              nowSeconds={nowSeconds}
              onSendMessage={onSendMessage}
            />
          )}
          {activeView === "spy" && (
            <PrivateChat
              key="spy"
              team="spy"
              roomCode={roomCode}
              roomPlayers={roomPlayers}
              roomMessages={roomMessages}
              localPlayer={localPlayer}
              roundState={roundState}
              nowSeconds={nowSeconds}
              onSendMessage={onSendMessage}
            />
          )}
          {activeView === "wildcard" && (
            <WildcardPanel
              key="wildcard"
              roundState={roundState}
              roundAnswers={roundAnswers}
              localPlayer={localPlayer}
              roomPlayers={roomPlayers}
              nowSeconds={nowSeconds}
              onSubmitPrompt={onSubmitPrompt}
              onSubmitAnswer={onSubmitAnswer}
            />
          )}
          {activeView === "guess" && (
            <GuessPanel
              key="guess"
              roundState={roundState}
              roundAnswers={roundAnswers}
              localPlayer={localPlayer}
              roomPlayers={roomPlayers}
              nowSeconds={nowSeconds}
              onSubmitGuess={onSubmitGuess}
            />
          )}
          {activeView === "result" && (
            <ResultPanel
              key="result"
              roundState={roundState}
              rounds={rounds}
              roundAliases={roundAliases}
              roomPlayers={roomPlayers}
            />
          )}
        </AnimatePresence>
      </div>
    </motion.section>
  );
}

function WildcardPanel({ roundState, roundAnswers = [], localPlayer, roomPlayers = players, nowSeconds, onSubmitPrompt, onSubmitAnswer }) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [actionError, setActionError] = useState("");
  const isAskingDetective = roundState?.asking_detective_id === localPlayer?.id;
  const localRole = localPlayer?.role;
  const isSpySide = localRole === "spy" || localRole === "ai";
  const isEliminated = Boolean(localPlayer?.is_eliminated);
  const currentRoundAnswers = roundAnswers.filter((item) => item.round_number === roundState?.round_number);
  const revealedAnswers = seededShuffle(currentRoundAnswers, `guess:answers:${roundState?.round_number || 1}:${roundState?.prompt_text || ""}`);
  const hasAnswered = currentRoundAnswers.some((item) => item.player_id === localPlayer?.id);
  const spySidePlayers = roomPlayers.filter((player) => (["SPY", "AI", "AI?"].includes(player.role) || ["spy", "ai"].includes(player.raw?.role)) && !player.raw?.is_eliminated);
  const visibleQuestion = roundState?.prompt_text || "Waiting for the detective to ask.";

  useEffect(() => {
    setAnswer("");
    setQuestion("");
  }, [roundState?.round_number]);

  function useRandomQuestion() {
    const nextQuestion = wildcardQuestions[Math.floor(Math.random() * wildcardQuestions.length)];
    setQuestion(nextQuestion);
  }

  async function handleQuestionSubmit(event) {
    event.preventDefault();
    if (!question.trim() || isEliminated) return;
    setActionError("");
    try {
      await onSubmitPrompt?.(question);
      setQuestion("");
    } catch (err) {
      setActionError(err.message || "Question could not be submitted.");
    }
  }

  async function handleAnswerSubmit(event) {
    event.preventDefault();
    if (!answer.trim() || isEliminated) return;
    setActionError("");
    try {
      await onSubmitAnswer?.(answer);
      setAnswer("");
    } catch (err) {
      setActionError(err.message || "Answer could not be submitted.");
    }
  }

  return (
    <motion.section className="panel wildcard" variants={card}>
      <header><span className="label">{phaseTitle(roundState?.phase)}</span><strong>{formatDuration(nowSeconds)}</strong></header>
      {roundState?.phase === "planning" ? (
        <div className="phase-card">
          <h3>Real battle starts after planning.</h3>
          <p>You and your team have 2 minutes to talk privately, watch public tone, and decide who feels too clean.</p>
        </div>
      ) : roundState?.phase === "question" && isAskingDetective && !isEliminated ? (
        <form className="phase-card action-card" onSubmit={handleQuestionSubmit}>
          <h3>Your turn. Ask the spy side one question.</h3>
          <p>Use a weird memory, emotion, or gut-reaction prompt. Submitting ends your 1:30 timer and starts the spy answer clock.</p>
          <textarea value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask something that is hard to fake quickly..." maxLength={240} />
          <div className="phase-actions">
            <Button type="button" variant="white" onClick={useRandomQuestion}>Random Wildcard</Button>
            <Button type="submit">Ask Now</Button>
          </div>
          {actionError ? <p className="phase-error">{actionError}</p> : null}
        </form>
      ) : roundState?.phase === "question" ? (
        <div className="phase-card">
          <h3>{roomPlayers.find((player) => player.id === roundState?.asking_detective_id)?.name || "Detective"} is choosing a question.</h3>
          <p>They have 1:30 to ask. Keep planning in your private room while the clock runs.</p>
        </div>
      ) : roundState?.phase === "question" && isAskingDetective && isEliminated ? (
        <div className="phase-card waiting-card">
          <span className="waiting-pulse" />
          <h3>You are out of the turn.</h3>
          <p>Your detective seat was eliminated, so you can watch the room but cannot ask the question.</p>
        </div>
      ) : roundState?.phase === "answers" && isSpySide && !isEliminated ? (
        <form className="phase-card action-card" onSubmit={handleAnswerSubmit}>
          <span className="prompt-label">Question</span>
          <h3>{visibleQuestion}</h3>
          <p>You have 45 seconds. Answer fast and human. Your answer goes to the detective for the final read.</p>
          <textarea value={answer} onChange={(event) => setAnswer(event.target.value)} disabled={hasAnswered} placeholder={hasAnswered ? "Answer submitted." : "Type your answer..."} maxLength={500} />
          <Button type="submit" disabled={hasAnswered}>{hasAnswered ? "Submitted" : "Submit Answer"}</Button>
          {actionError ? <p className="phase-error">{actionError}</p> : null}
        </form>
      ) : roundState?.phase === "answers" ? (
        <div className="phase-card waiting-card">
          <span className="waiting-pulse" />
          <span className="prompt-label">Question</span>
          <h3>{visibleQuestion}</h3>
          <p>{isEliminated ? "You are eliminated, so this is spectator mode. Live spy-side players are answering." : "Spy-side players are answering. Submitted answers appear in the Guess view when the timer ends."}</p>
          <div className="answer-progress">{currentRoundAnswers.length}/{spySidePlayers.length || 4} answers in</div>
        </div>
      ) : (
        <div className="answer-grid revealed-answer-grid">
          {revealedAnswers.length ? revealedAnswers.map((answerItem, index) => {
          const player = roomPlayers.find((item) => item.id === answerItem.player_id) || players.find((item) => item.name === answerItem.player_id);
          return (
            <motion.article
              key={answerItem.id || answerItem.player_id}
              className="revealed-answer-card"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.06, ease }}
            >
              <span className="answer-card-index">{String(index + 1).padStart(2, "0")}</span>
              <div className="answer-card-top">
                <Avatar player={player} />
                <span>
                  <strong>{player?.name || answerItem.players?.nickname?.toUpperCase() || "UNKNOWN"}</strong>
                  <small>{player?.roleLabel || "SPY"} / answer locked</small>
                </span>
              </div>
              <p>{answerItem.answer_text}</p>
              <footer>
                <span>Evidence</span>
                <strong>{formatTime(answerItem.created_at) || "Now"}</strong>
              </footer>
              <span className="evidence-mark" />
            </motion.article>
          );
        }) : (
          <article className="empty-answer-card">
            <strong>No answers yet</strong>
            <p>This round has not collected spy-side answers.</p>
          </article>
        )}
        </div>
      )}
      <footer><Check size={16} /> Round {roundState?.round_number || 1} / {phaseTitle(roundState?.phase)}</footer>
    </motion.section>
  );
}

function GuessPanel({ roundState, roundAnswers = [], localPlayer, roomPlayers = players, nowSeconds, onSubmitGuess }) {
  const [selectedId, setSelectedId] = useState("");
  const isAskingDetective = roundState?.asking_detective_id === localPlayer?.id;
  const currentRoundAnswers = useMemo(
    () => roundAnswers.filter((answer) => answer.round_number === roundState?.round_number),
    [roundAnswers, roundState?.round_number],
  );
  const answerCards = useMemo(
    () => seededShuffle(
      currentRoundAnswers.map((answer) => ({
        ...answer,
        player: roomPlayers.find((player) => player.id === answer.player_id),
      })),
      `guess:answers:${roundState?.round_number || 1}:${roundState?.prompt_text || ""}`,
    ),
    [currentRoundAnswers, roomPlayers, roundState?.round_number, roundState?.prompt_text],
  );

  useEffect(() => {
    setSelectedId("");
  }, [roundState?.round_number]);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!selectedId) return;
    await onSubmitGuess?.(selectedId);
  }

  return (
    <motion.section className="panel guess" variants={card}>
      <span className="label">Detective decision / {formatDuration(nowSeconds)}</span>
      <h3>{roundState?.phase === "guessing" ? "Who is the AI?" : "Answers unlock after spy time ends."}</h3>
      {roundState?.phase === "guessing" && isAskingDetective ? (
        <form className="guess-submit" onSubmit={handleSubmit}>
          <div className="answer-grid guess-answer-grid">
            {answerCards.length ? answerCards.map((answer, index) => {
              const player = answer.player;
              const selected = selectedId === answer.player_id;
              return (
                <motion.button
                  key={answer.id}
                  type="button"
                  className={selected ? "answer-card answer-card-selected" : "answer-card"}
                  onClick={() => setSelectedId(answer.player_id)}
                  whileHover={{ y: -4, boxShadow: "6px 6px 0 #050505" }}
                  whileTap={{ y: 0, boxShadow: "2px 2px 0 #050505" }}
                >
                  <span className="answer-card-index">{String(index + 1).padStart(2, "0")}</span>
                  <span className="answer-card-top">
                    <Avatar player={player} />
                    <span>
                      <strong>{player?.name || answer.players?.nickname?.toUpperCase() || "UNKNOWN"}</strong>
                      <small>{selected ? "Selected suspect" : "Click to select"}</small>
                    </span>
                  </span>
                  <p>{answer.answer_text}</p>
                </motion.button>
              );
            }) : (
              <article className="empty-answer-card">
                <strong>No current answers</strong>
                <p>Only answers from this round appear here.</p>
              </article>
            )}
          </div>
          <Button type="submit" disabled={!selectedId}>Guess Selected <MousePointer2 size={18} /></Button>
        </form>
      ) : (
        <>
          <div className="answer-grid guess-answer-grid">
            {answerCards.length ? answerCards.map((answer, index) => (
              <article key={answer.id} className="answer-card answer-card-readonly">
                <span className="answer-card-index">{String(index + 1).padStart(2, "0")}</span>
                <span className="answer-card-top">
                  <Avatar player={answer.player} />
                  <span>
                    <strong>{answer.player?.name || answer.players?.nickname?.toUpperCase() || "UNKNOWN"}</strong>
                    <small>Answer locked</small>
                  </span>
                </span>
                <p>{answer.answer_text}</p>
              </article>
            )) : (
              <article className="empty-answer-card">
                <strong>No current answers</strong>
                <p>Only answers from this round appear here.</p>
              </article>
            )}
          </div>
          <p>{isAskingDetective ? "Wait for the answer phase to finish." : "The selected detective makes this call privately."}</p>
        </>
      )}
      <p>Correct removes a spy bodyguard. Wrong eliminates the asking detective.</p>
    </motion.section>
  );
}

function ResultPanel({ roundState, rounds = [], roundAliases = [], roomPlayers = players }) {
  const activeResultRound = ["resolution", "finished"].includes(roundState?.phase) && typeof roundState?.is_correct === "boolean"
    ? {
        round_number: roundState.round_number,
        asking_detective_id: roundState.asking_detective_id,
        guessed_player_id: roundState.guessed_player_id,
        eliminated_player_id: roundState.eliminated_player_id,
        is_correct: roundState.is_correct,
      }
    : null;
  const previousResultRound = [...rounds]
    .filter((round) => typeof round.is_correct === "boolean")
    .sort((a, b) => b.round_number - a.round_number)[0];
  const result = activeResultRound || previousResultRound;

  if (!result) {
    return (
      <motion.section className="panel result" variants={card}>
        <div className="result-hero result-hero-pending">
          <span className="label">Previous round result</span>
          <div className="result-verdict-mark"><Clock3 size={38} /></div>
          <h3>No result yet.</h3>
          <p>The first elimination summary will appear here after a detective makes a guess.</p>
        </div>
      </motion.section>
    );
  }

  function playerForResult(playerId) {
    const player = roomPlayers.find((item) => item.id === playerId);
    if (!player) return null;
    if (!["spy", "ai"].includes(player.rawRole)) return player;
    const aliasName = aliasForPlayer(roundAliases, player.id, result.round_number) || maskedCoverName(player.raw || player, result.round_number);
    return {
      ...player,
      name: aliasName,
      aliasName,
      mark: initials(aliasName),
    };
  }

  const eliminated = playerForResult(result.eliminated_player_id);
  const guessed = playerForResult(result.guessed_player_id);
  const detective = roomPlayers.find((player) => player.id === result.asking_detective_id);
  const isFinished = roundState?.phase === "finished";
  const missedTimer = result.is_correct === false && !result.guessed_player_id;
  const eliminatedRoleLabel = eliminated?.roleLabel || eliminated?.role || "PLAYER";
  const eliminatedReason = eliminated?.rawRole === "spy" || eliminated?.rawRole === "ai"
    ? "eliminated spy-side bodyguard"
    : missedTimer
      ? "eliminated detective after timeout"
      : "eliminated detective";
  const resultTitle = isFinished
    ? `${roundState?.winner || "Game"} win.`
    : missedTimer
      ? "No guess submitted."
      : result.is_correct
        ? "Correct read."
        : "Wrong read.";

  return (
    <motion.section className="panel result" variants={card}>
      <div className={result.is_correct ? "result-hero result-hero-correct" : "result-hero result-hero-wrong"}>
        <span className="label">{isFinished ? "Final result" : activeResultRound ? "Current round result" : "Previous round result"}</span>
        <div className="result-verdict-mark">{result.is_correct ? <Check size={42} /> : <X size={42} />}</div>
        <h3>{resultTitle}</h3>
        <p>
          Round {result.round_number}: Detective {detective?.realName || detective?.name || "Unknown"} {missedTimer ? "ran out of time before locking a guess" : `guessed ${guessed?.name || "no one"}`}.
          {" "}{missedTimer ? "The turn counts as a miss." : result.is_correct ? "The read was right." : "The read was wrong."}
        </p>
      </div>
      <div className="result-facts">
        <article className="result-fact-card">
          <span>Detective</span>
          <strong>{detective?.realName || detective?.name || "Unknown"}</strong>
          <small>Round caller</small>
        </article>
        <article className="result-fact-card">
          <span>Guess</span>
          <strong>{missedTimer ? "Timed out" : guessed?.name || "No guess"}</strong>
          <small>{missedTimer ? "No lock" : "Suspect picked"}</small>
        </article>
        <article className={result.is_correct ? "result-fact-card fact-correct" : "result-fact-card fact-wrong"}>
          <span>Outcome</span>
          <strong>{missedTimer ? "Missed timer" : result.is_correct ? "Correct" : "Wrong"}</strong>
          <small>{result.is_correct ? "Spy side hit" : "Detective lost"}</small>
        </article>
      </div>
      {eliminated ? (
        <div className="elimination-card">
          <div className="elimination-stamp"><X size={18} /><span>Eliminated</span></div>
          <Avatar player={eliminated} large />
          <div className="elimination-copy">
            <span>{eliminatedRoleLabel}</span>
            <strong>{eliminated.realName || eliminated.name}</strong>
            <small>{eliminatedReason}{eliminated.aliasName ? ` / cover ${eliminated.name}` : ""}</small>
          </div>
        </div>
      ) : null}
    </motion.section>
  );
}

function RoundOverlay({ roundState, roomPlayers = players, nowMs }) {
  if (!roundState) return null;
  const noticeActive = roundState.notice_until && new Date(roundState.notice_until).getTime() > nowMs;
  const secondsLeft = secondsUntil(roundState.phase_ends_at, nowMs);
  const detective = roomPlayers.find((player) => player.id === roundState.asking_detective_id);
  const eliminated = roomPlayers.find((player) => player.id === roundState.eliminated_player_id);

  if (roundState.phase === "planning" && secondsLeft > 0 && secondsLeft <= 5) {
    return (
      <motion.div className="round-toast countdown-toast" initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.94 }}>
        <span className="label">Battle starts</span>
        <h3>{secondsLeft}</h3>
        <p>Lock in your read. A detective is about to be selected.</p>
      </motion.div>
    );
  }

  if (roundState.phase === "question" && noticeActive) {
    return (
      <motion.div className="round-toast" initial={{ opacity: 0, y: -18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }}>
        <span className="label">Round {roundState.round_number}</span>
        <h3>Detective {detective?.name || "selected"} is on the clock.</h3>
        <p>They have 1:30 to ask the spy side one question, use a wildcard, or force a fast read.</p>
      </motion.div>
    );
  }

  if ((roundState.phase === "resolution" || roundState.phase === "finished") && noticeActive && eliminated) {
    return (
      <motion.div className="round-toast elimination-toast" initial={{ opacity: 0, y: -18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }}>
        <span className="label">{roundState.is_correct ? "Correct read" : "Wrong read"}</span>
        <h3>{eliminated.name} was eliminated.</h3>
        <p>{roundState.is_correct ? "The AI stayed hidden, but lost a bodyguard." : "The accusation missed, so the detective is out."}</p>
      </motion.div>
    );
  }

  return null;
}

function RoleCards() {
  return (
    <motion.section className="panel roles" variants={card}>
      <header><span className="label">Private role brief</span><Sparkles size={20} /></header>
      <div className="role-grid">
        {roles.map((role) => (
          <article key={role.title}>
            <h3>{role.title}</h3>
            <p>{role.mission}</p>
            {role.bullets.map((bullet) => <span key={bullet}>+ {bullet}</span>)}
          </article>
        ))}
      </div>
    </motion.section>
  );
}

function HowItWorks() {
  const steps = [
    [MessageSquare, "Chat", "Everyone talks publicly."],
    [Eye, "Read", "Detectives study behavior."],
    [CircleHelp, "Wildcard", "One weird public question."],
    [Search, "Question", "A detective interrogates spies."],
    [Bot, "Guess", "Pick the hidden AI."],
  ];

  return (
    <motion.section className="panel how" variants={card}>
      <header><span className="label">How it plays</span></header>
      <div className="step-grid">
        {steps.map(([Icon, title, text]) => (
          <article key={title}>
            <Icon size={24} />
            <strong>{title}</strong>
            <p>{text}</p>
          </article>
        ))}
      </div>
    </motion.section>
  );
}

function LandingPage({ navigate }) {
  return (
    <PageShell>
      <Hero navigate={navigate} />
      <section className="home-teaser-grid">
        <motion.article className="panel teaser black-teaser" variants={card}>
          <span className="label">Live game</span>
          <h2>Public chat, private rooms, one bad read away from elimination.</h2>
          <Button variant="white" onClick={() => navigate("room")}>Open Room <ArrowRight size={18} /></Button>
        </motion.article>
        <motion.article className="panel teaser" variants={card}>
          <span className="label">Why it fits</span>
          <h2>A playable Turing Test.</h2>
          <p>Players are not just reading roles. They are reading language, timing, confidence, and how fake memories sound under pressure.</p>
        </motion.article>
      </section>
    </PageShell>
  );
}

function RoomAccess({ onCreate, onJoin, onRandom, busy, error }) {
  const [nickname, setNickname] = useState("");
  const [roomCode, setRoomCode] = useState("");

  return (
    <motion.section className="room-access" variants={card}>
      <div>
        <span className="label">Realtime room</span>
        <h1>Enter the table.</h1>
        <p>Create a room, or join an existing six-character room code. No login required for this MVP.</p>
      </div>
      <form onSubmit={(event) => { event.preventDefault(); onCreate(nickname); }}>
        <label>Nickname</label>
        <input value={nickname} onChange={(event) => setNickname(event.target.value)} placeholder="Nova" maxLength={24} />
        <Button type="submit">{busy ? "Creating..." : "Create Room"}</Button>
      </form>
      <form onSubmit={(event) => { event.preventDefault(); onRandom(nickname); }}>
        <label>Quick Match</label>
        <input value={nickname} onChange={(event) => setNickname(event.target.value)} placeholder="Nickname" maxLength={24} />
        <Button type="submit">Random Room</Button>
      </form>
      <form onSubmit={(event) => { event.preventDefault(); onJoin(roomCode, nickname); }}>
        <label>Room Code</label>
        <input value={roomCode} onChange={(event) => setRoomCode(event.target.value.toUpperCase())} placeholder="SOL621" maxLength={6} />
        <Button type="submit" variant="white">{busy ? "Joining..." : "Join Room"}</Button>
      </form>
      {error ? <p className="form-error">{error}</p> : null}
    </motion.section>
  );
}

function WaitingRoom({ roomCode, roomPlayers, countdown }) {
  const seats = Array.from({ length: 6 }, (_, index) => roomPlayers[index] || null);

  return (
    <motion.section className="waiting-room" variants={card}>
      <div className="waiting-copy">
        <span className="label">Room {roomCode}</span>
        <h1>{countdown ? `Starting in ${countdown}` : "Waiting for players"}</h1>
        <p>{roomPlayers.length}/6 humans connected. The game starts automatically when the sixth player joins.</p>
      </div>
      <div className="waiting-seats">
        {seats.map((player, index) => (
          <article key={player?.id || `seat-${index}`} className={player ? "seat filled" : "seat"}>
            {player ? <Avatar player={playerFromRow(player)} /> : <span className="empty-seat">{index + 1}</span>}
            <strong>{player?.nickname || "Open seat"}</strong>
            <small>{player ? "connected" : "waiting"}</small>
          </article>
        ))}
      </div>
    </motion.section>
  );
}

const roleBriefs = {
  detective: {
    title: "Detective",
    mission: "Find the hidden AI before all detectives are eliminated.",
    steps: ["Use public chat to read tone and timing.", "Coordinate with detectives privately.", "Ask direct questions during your turn.", "A wrong final guess eliminates you."],
  },
  spy: {
    title: "Spy",
    mission: "Protect the hidden AI and keep detectives uncertain.",
    steps: ["Blend in naturally.", "Make suspicious answers look normal.", "Use spy chat to coordinate.", "Survive until detectives run out of guesses."],
  },
  ai: {
    title: "AI",
    mission: "Imitate a human well enough to survive.",
    steps: ["Answer casually, not perfectly.", "Use messy human details.", "Avoid sounding like an assistant.", "Stay hidden among the spy side."],
  },
  unassigned: {
    title: "Assigned soon",
    mission: "Waiting for role assignment.",
    steps: ["Stay ready."],
  },
};

function privateViewForRole(role) {
  if (role === "detective") return { id: "detective", label: "Detective" };
  if (role === "spy" || role === "ai") return { id: "spy", label: "Spy" };
  return null;
}

function viewForChatType(chatType) {
  if (chatType === "detective_private") return "detective";
  if (chatType === "spy_private") return "spy";
  return "public";
}

function canPlayerReadChat(chatType, role) {
  if (chatType === "public") return true;
  if (chatType === "detective_private") return role === "detective";
  if (chatType === "spy_private") return role === "spy" || role === "ai";
  return false;
}

function aliasForPlayer(roundAliases = [], playerId, roundNumber) {
  if (!playerId || !roundNumber) return null;
  return roundAliases.find((alias) => alias.player_id === playerId && alias.round_number === roundNumber)?.alias_name || null;
}

function maskedCoverName(player, roundNumber) {
  const number = String((seededScore("masked-cover", `${roundNumber}:${player?.id || player?.nickname || "spy"}`) % 90) + 10);
  return `COVER ${number}`;
}

function RoleRevealDialog({ player, onClose }) {
  const brief = roleBriefs[player?.role] || roleBriefs.unassigned;

  return (
    <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.section className="role-reveal" initial={{ y: 30, scale: 0.96 }} animate={{ y: 0, scale: 1 }} exit={{ y: 20, scale: 0.98 }}>
        <span className="label">Your role</span>
        <h1>{brief.title}</h1>
        <p>{brief.mission}</p>
        <p className="role-timer-copy">Real battle starts after 2 minutes. Use that time with your team to plan, read the public chat, and decide who sounds too perfect.</p>
        <div className="role-steps">
          {brief.steps.map((step) => <span key={step}>+ {step}</span>)}
        </div>
        <Button onClick={onClose}>Enter Room</Button>
      </motion.section>
    </motion.div>
  );
}

function CoverNameDialog({ aliasName, roundNumber, onClose }) {
  return (
    <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.section className="role-reveal cover-reveal" initial={{ y: 30, scale: 0.96 }} animate={{ y: 0, scale: 1 }} exit={{ y: 20, scale: 0.98 }}>
        <span className="label">Round {roundNumber} cover</span>
        <h1>{aliasName}</h1>
        <p>You are now {aliasName}. Use this name in public pressure and keep your real identity buried.</p>
        <p className="role-timer-copy">Detectives keep their real names. Spy-side names rotate every round, including the hidden AI.</p>
        <Button onClick={onClose}>Use Cover</Button>
      </motion.section>
    </motion.div>
  );
}

function GameRoomPage({ currentPage, navigate }) {
  const [activeView, setActiveView] = useState("public");
  const [rosterCollapsed, setRosterCollapsed] = useState(false);
  const [room, setRoom] = useState(null);
  const [roomCode, setRoomCode] = useState("");
  const [roomPlayers, setRoomPlayers] = useState([]);
  const [roomMessages, setRoomMessages] = useState([]);
  const [roundState, setRoundState] = useState(null);
  const [roundAnswers, setRoundAnswers] = useState([]);
  const [roundAliases, setRoundAliases] = useState([]);
  const [rounds, setRounds] = useState([]);
  const [localPlayer, setLocalPlayer] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [countdown, setCountdown] = useState(null);
  const [showRoleReveal, setShowRoleReveal] = useState(false);
  const [revealedRole, setRevealedRole] = useState(null);
  const [showCoverReveal, setShowCoverReveal] = useState(false);
  const [revealedCoverKey, setRevealedCoverKey] = useState("");
  const [unreadCounts, setUnreadCounts] = useState({ public: 0, detective: 0, spy: 0 });
  const [nowMs, setNowMs] = useState(Date.now());
  const phaseAdvanceRef = useRef(false);
  const aiAnswerRequestRef = useRef("");
  const phaseFocusRef = useRef("");

  const localPlayerRow = useMemo(
    () => roomPlayers.find((player) => player.id === localPlayer?.id) || localPlayer,
    [localPlayer, roomPlayers],
  );
  const localRole = localPlayerRow?.role;
  const privateView = privateViewForRole(localRole);
  const currentRoundNumber = roundState?.round_number || room?.current_round || 1;
  const localAliasName = aliasForPlayer(roundAliases, localPlayerRow?.id, currentRoundNumber);
  const displayPlayers = useMemo(() => {
    const mappedPlayers = roomPlayers.length
      ? roomPlayers.map((player, index) => {
          const isSpySide = ["spy", "ai"].includes(player.role);
          const aliasName = isSpySide
            ? aliasForPlayer(roundAliases, player.id, currentRoundNumber) || maskedCoverName(player, currentRoundNumber)
            : null;
          return playerFromRow(player, index, localPlayer?.id, aliasName);
        })
      : players;
    return obfuscatedPlayerOrder(mappedPlayers, `roster:${roomCode}:${currentRoundNumber}:v2`, localPlayer?.id);
  }, [currentRoundNumber, localPlayer?.id, roomCode, roomPlayers, roundAliases]);

  async function enterRoom(action, codeOrName, maybeName) {
    setBusy(true);
    setError("");
    try {
      const result = action === "create"
        ? await createRoom(codeOrName)
        : action === "random"
          ? await joinRandomRoom(codeOrName)
          : await joinRoom(codeOrName, maybeName);
      setRoomCode(result.room.room_code);
      setRoom(result.room);
      setLocalPlayer(result.player);
      setUnreadCounts({ public: 0, detective: 0, spy: 0 });
      setActiveView("public");
      const state = await loadRoomState(result.room.room_code);
      setRoom(state.room);
      setRoomPlayers(state.players);
      setRoomMessages(state.messages);
      setRoundState(state.roundState);
      setRoundAnswers(state.roundAnswers);
      setRoundAliases(state.roundAliases);
      setRounds(state.rounds);
    } catch (err) {
      setError(err.message || "Could not enter room.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!roomCode) return undefined;
    let cancelled = false;

    loadRoomState(roomCode)
      .then((state) => {
        if (cancelled) return;
        setRoom(state.room);
        setRoomPlayers(state.players);
        setRoomMessages(state.messages);
        setRoundState(state.roundState);
        setRoundAnswers(state.roundAnswers);
        setRoundAliases(state.roundAliases);
        setRounds(state.rounds);
      })
      .catch((err) => setError(err.message || "Could not load room."));

    const unsubscribe = subscribeToRoom({
      roomCode,
      onRoomChange: async () => {
        const state = await loadRoomState(roomCode);
        if (cancelled) return;
        setRoom(state.room);
        setRoomPlayers(state.players);
        setRoomMessages(state.messages);
        setRoundState(state.roundState);
        setRoundAnswers(state.roundAnswers);
        setRoundAliases(state.roundAliases);
        setRounds(state.rounds);
      },
      onPlayerChange: async () => {
        const state = await loadRoomState(roomCode);
        if (!cancelled) {
          setRoom(state.room);
          setRoomPlayers(state.players);
        }
      },
      onMessageInsert: async (payload) => {
        const state = await loadRoomState(roomCode);
        if (cancelled) return;
        setRoomMessages(state.messages);

        const insertedMessage = payload.new;
        const messageView = viewForChatType(insertedMessage.chat_type);
        const isOwnMessage = insertedMessage.player_id === localPlayer?.id;
        if (!isOwnMessage && messageView !== activeView && canPlayerReadChat(insertedMessage.chat_type, localRole)) {
          setUnreadCounts((counts) => ({
            ...counts,
            [messageView]: (counts[messageView] || 0) + 1,
          }));
        }
      },
      onRoundChange: async () => {
        const state = await loadRoomState(roomCode);
        if (cancelled) return;
        setRoom(state.room);
        setRoomPlayers(state.players);
        setRoundState(state.roundState);
        setRoundAnswers(state.roundAnswers);
        setRoundAliases(state.roundAliases);
        setRounds(state.rounds);
        phaseAdvanceRef.current = false;
      },
      onAnswerChange: async () => {
        const state = await loadRoomState(roomCode);
        if (cancelled) return;
        setRoundAnswers(state.roundAnswers);
        setRoundState(state.roundState);
        setRounds(state.rounds);
      },
      onAliasChange: async () => {
        const state = await loadRoomState(roomCode);
        if (cancelled) return;
        setRoundAliases(state.roundAliases);
        setRoundState(state.roundState);
      },
      onRoundRecordChange: async () => {
        const state = await loadRoomState(roomCode);
        if (cancelled) return;
        setRounds(state.rounds);
        setRoomPlayers(state.players);
        setRoundState(state.roundState);
      },
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [activeView, localPlayer?.id, localRole, roomCode]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!roomCode || room?.status !== "playing" || roundState) return;
    ensureRoundState(roomCode)
      .then(async () => {
        const state = await loadRoomState(roomCode);
        setRoundState(state.roundState);
        setRoundAliases(state.roundAliases);
        setRounds(state.rounds);
      })
      .catch((err) => setError(err.message || "Could not initialize round."));
  }, [room?.status, roomCode, roundState]);

  const roundSecondsLeft = secondsUntil(roundState?.phase_ends_at, nowMs);

  useEffect(() => {
    if (!roomCode || !roundState || room?.status !== "playing" || roundState.phase === "finished") return;
    if (!roundState.phase_ends_at || roundSecondsLeft > 0 || phaseAdvanceRef.current) return;
    phaseAdvanceRef.current = true;
    advanceRoundPhase(roomCode)
      .then(async () => {
        const state = await loadRoomState(roomCode);
        setRoom(state.room);
        setRoomPlayers(state.players);
        setRoundState(state.roundState);
        setRoundAnswers(state.roundAnswers);
        setRoundAliases(state.roundAliases);
        setRounds(state.rounds);
      })
      .catch((err) => setError(err.message || "Could not advance round."))
      .finally(() => {
        window.setTimeout(() => {
          phaseAdvanceRef.current = false;
        }, 1200);
      });
  }, [room?.status, roomCode, roundSecondsLeft, roundState]);

  useEffect(() => {
    setUnreadCounts((counts) => ({ ...counts, [activeView]: 0 }));
  }, [activeView]);

  useEffect(() => {
    if ((activeView === "detective" || activeView === "spy") && activeView !== privateView?.id) {
      setActiveView("public");
    }
  }, [activeView, privateView?.id]);

  useEffect(() => {
    if (!roundState || !localPlayerRow) return;
    const isAskingDetective = roundState.asking_detective_id === localPlayerRow.id;
    const isSpySide = localPlayerRow.role === "spy" || localPlayerRow.role === "ai";
    const focusKey = `${roundState.round_number}:${roundState.phase}:${localPlayerRow.id}`;
    if (phaseFocusRef.current === focusKey) return;

    if (roundState.phase === "question" && isAskingDetective) {
      phaseFocusRef.current = focusKey;
      setActiveView("wildcard");
    } else if (roundState.phase === "answers" && isSpySide) {
      phaseFocusRef.current = focusKey;
      setActiveView("wildcard");
    } else if (roundState.phase === "guessing" && isAskingDetective) {
      phaseFocusRef.current = focusKey;
      setActiveView("guess");
    } else if (roundState.phase === "resolution" || roundState.phase === "finished") {
      phaseFocusRef.current = focusKey;
      setActiveView("result");
    }
  }, [localPlayerRow, roundState]);

  useEffect(() => {
    if (!roomCode || !roundState || roundState.phase !== "answers" || !roundState.prompt_text) return;
    const requestKey = `${roomCode}:${roundState.round_number}:${roundState.prompt_text}`;
    if (aiAnswerRequestRef.current === requestKey) return;
    aiAnswerRequestRef.current = requestKey;
    invokeAiWildcardAnswer({ roomCode, roundNumber: roundState.round_number })
      .catch((err) => {
        console.warn("AI wildcard answer failed", err);
        aiAnswerRequestRef.current = "";
      });
  }, [roomCode, roundState]);

  useEffect(() => {
    if (!roomCode || roundState?.phase !== "finished" || roundState?.winner !== "spies") return;
    const detectivesAlive = roomPlayers.some((player) => player.role === "detective" && !player.is_eliminated);
    if (!detectivesAlive) return;

    repairLiveDetectiveFinishedRoom(roomCode)
      .then(async () => {
        const state = await loadRoomState(roomCode);
        setRoom(state.room);
        setRoomPlayers(state.players);
        setRoundState(state.roundState);
        setRoundAnswers(state.roundAnswers);
        setRoundAliases(state.roundAliases);
        setRounds(state.rounds);
      })
      .catch((err) => setError(err.message || "Could not repair round state."));
  }, [roomCode, roomPlayers, roundState]);

  useEffect(() => {
    const humanCount = roomPlayers.filter((player) => player.role !== "ai").length;
    if (!roomCode || room?.status !== "waiting" || humanCount < 6 || countdown !== null) return undefined;
    setCountdown(5);
    return undefined;
  }, [countdown, room?.status, roomCode, roomPlayers]);

  useEffect(() => {
    if (countdown === null) return undefined;
    if (room?.status !== "waiting") {
      setCountdown(null);
      return undefined;
    }

    if (countdown <= 0) {
      startRoom(roomCode)
        .then(async (updatedRoom) => {
          setRoom(updatedRoom);
          await ensureRoundState(roomCode);
          const state = await loadRoomState(roomCode);
          setRoundState(state.roundState);
          setRoundAliases(state.roundAliases);
          setRounds(state.rounds);
        })
        .catch((err) => setError(err.message || "Could not start room."));
      setCountdown(null);
      return undefined;
    }

    const timer = window.setTimeout(() => setCountdown((value) => (value ?? 1) - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown, roomCode]);

  async function handleSendMessage(text, chatType = "public") {
    if (!roomCode || !localPlayer || localPlayerRow?.is_eliminated) return;
    await sendMessage({ roomCode, playerId: localPlayer.id, text, chatType });
  }

  async function handleSubmitPrompt(promptText) {
    if (!roomCode || !localPlayer) return;
    try {
      const state = await submitRoundPrompt({ roomCode, playerId: localPlayer.id, promptText });
      setRoundState(state);
      invokeAiWildcardAnswer({ roomCode, roundNumber: state.round_number }).catch((err) => {
        console.warn("AI wildcard answer failed", err);
      });
      setActiveView("wildcard");
    } catch (err) {
      const state = await loadRoomState(roomCode);
      setRoom(state.room);
      setRoomPlayers(state.players);
      setRoundState(state.roundState);
      setRoundAnswers(state.roundAnswers);
      setRoundAliases(state.roundAliases);
      setRounds(state.rounds);
      throw err;
    }
  }

  async function handleSubmitAnswer(answerText) {
    if (!roomCode || !localPlayer || !roundState || localPlayerRow?.is_eliminated) return;
    await submitRoundAnswer({
      roomCode,
      roundNumber: roundState.round_number,
      playerId: localPlayer.id,
      answerText,
    });
  }

  async function handleSubmitGuess(guessedPlayerId) {
    if (!roomCode || !localPlayer) return;
    const state = await submitRoundGuess({ roomCode, playerId: localPlayer.id, guessedPlayerId });
    setRoundState(state);
    setActiveView("result");
  }

  useEffect(() => {
    if (!localPlayerRow || room?.status !== "playing") return;
    if (localPlayerRow.role === "unassigned" || revealedRole === localPlayerRow.role) return;
    setLocalPlayer(localPlayerRow);
    setRevealedRole(localPlayerRow.role);
    setShowRoleReveal(true);
  }, [localPlayerRow, revealedRole, room?.status]);

  useEffect(() => {
    if (!localPlayerRow || room?.status !== "playing") return;
    if (showRoleReveal) return;
    if (!["spy", "ai"].includes(localPlayerRow.role) || !localAliasName) return;
    const coverKey = `${currentRoundNumber}:${localAliasName}`;
    if (revealedCoverKey === coverKey) return;
    setRevealedCoverKey(coverKey);
    setShowCoverReveal(true);
  }, [currentRoundNumber, localAliasName, localPlayerRow, revealedCoverKey, room?.status, showRoleReveal]);

  return (
    <PageShell className={rosterCollapsed ? "game-page game-viewport roster-is-collapsed" : "game-page game-viewport"}>
      <SiteNav currentPage={currentPage} navigate={navigate} />
      {localPlayer && (room?.status === "playing" || room?.status === "finished") ? (
        <section className="game-board">
          <Roster collapsed={rosterCollapsed} setCollapsed={setRosterCollapsed} roomPlayers={displayPlayers} localPlayerId={localPlayer?.id} />
          <RoomWorkspace
            activeView={activeView}
            setActiveView={setActiveView}
            privateView={privateView}
            unreadCounts={unreadCounts}
            roomCode={roomCode}
            roomPlayers={displayPlayers}
            roomMessages={roomMessages}
            localPlayer={localPlayerRow}
            roundState={roundState}
            rounds={rounds}
            roundAliases={roundAliases}
            roundAnswers={roundAnswers}
            nowSeconds={roundSecondsLeft}
            onSendMessage={handleSendMessage}
            onSubmitPrompt={handleSubmitPrompt}
            onSubmitAnswer={handleSubmitAnswer}
            onSubmitGuess={handleSubmitGuess}
          />
          <ControlColumn setActiveView={setActiveView} privateView={privateView} unreadCounts={unreadCounts} roomPlayers={displayPlayers} />
          <AnimatePresence>
            <RoundOverlay roundState={roundState} roomPlayers={displayPlayers} nowMs={nowMs} />
          </AnimatePresence>
        </section>
      ) : localPlayer ? (
        <WaitingRoom roomCode={roomCode} roomPlayers={roomPlayers} countdown={countdown} />
      ) : (
        <RoomAccess
          busy={busy}
          error={error}
          onCreate={(nickname) => enterRoom("create", nickname)}
          onRandom={(nickname) => enterRoom("random", nickname)}
          onJoin={(code, nickname) => enterRoom("join", code, nickname)}
        />
      )}
      <AnimatePresence>
        {showRoleReveal ? <RoleRevealDialog player={localPlayerRow} onClose={() => setShowRoleReveal(false)} /> : null}
        {!showRoleReveal && showCoverReveal ? <CoverNameDialog aliasName={localAliasName} roundNumber={currentRoundNumber} onClose={() => setShowCoverReveal(false)} /> : null}
      </AnimatePresence>
    </PageShell>
  );
}

function RulesPage({ currentPage, navigate }) {
  const ruleCards = [
    {
      title: "1. Join",
      text: "Six humans enter a room. The app secretly assigns 3 Detectives and 3 Spies, then adds one hidden Gemini AI to the spy side.",
      example: "Example: you may see Detective, but everyone else only sees your behavior, timing, and answers.",
    },
    {
      title: "2. Plan",
      text: "Every round starts with planning. Detectives get a private room for reads and suggestions. Spies get their own private room to protect the AI.",
      example: "Example: Detectives can suggest who to pressure next. Spies can agree to answer messily so the AI does not stand out.",
    },
    {
      title: "3. Hide",
      text: "Spy-side players receive rotating cover names each round. Their original names stay hidden so Detectives cannot track the AI by position or identity.",
      example: "Example: a spy may be TAVI in Round 1 and ORION in Round 2. Results keep the old round name frozen.",
    },
    {
      title: "4. Ask",
      text: "One living Detective is selected. They can use private-room advice, then ask the spy side one pressure question or choose a random wildcard prompt.",
      example: "Example: \"What sound does Tuesday feel like?\" or \"What did you eat three days ago?\" is better than \"Are you AI?\"",
    },
    {
      title: "5. Read",
      text: "Every living spy-side player answers, including Gemini. The answers become evidence cards for everyone, and the selected Detective gets a final read window.",
      example: "Example: a too-perfect memory, a weird dodge, a fake casual typo, or overexplaining can all become tells.",
    },
    {
      title: "6. Guess",
      text: "The selected Detective clicks the answer card they think belongs to the AI. Teammate suggestions can guide the call, but only that Detective locks the guess.",
      example: "Example: clicking TAVI means the Detective believes TAVI is the hidden AI for this round.",
    },
    {
      title: "7. Resolve",
      text: "A correct read removes one human spy bodyguard. A wrong read eliminates the asking Detective. Then the next round begins with new spy covers.",
      example: "Example: even if the AI is identified, it survives until every human spy bodyguard is gone.",
    },
  ];
  const quickRules = [
    ["Wildcard", "A strange prompt forces fast, human-feeling answers. Use it when normal chat feels too clean or too rehearsed."],
    ["Private rooms", "Detectives and spies each have separate team rooms. Use them to plan, suggest targets, and coordinate pressure."],
    ["Correct guess", "A spy-side bodyguard is eliminated. The AI stays hidden and covers rotate next round."],
    ["Wrong guess", "The asking Detective is eliminated. Spy side loses nothing."],
    ["Detectives win", "All human spies are gone, leaving the AI with nowhere left to hide."],
    ["Spies win", "All Detectives are eliminated before the AI is exposed."],
  ];

  return (
    <PageShell>
      <SiteNav currentPage={currentPage} navigate={navigate} />
      <PageIntro
        kicker="Rules"
        title="Simple turns. Hard reads."
        text="Among Liars keeps the core loop direct so the pressure stays on the humans and the hidden AI."
      />
      <HowItWorks />
      <motion.section className="rules-grid" variants={card}>
        {ruleCards.map((rule) => (
          <article key={rule.title}>
            <h3>{rule.title}</h3>
            <p>{rule.text}</p>
            <small>{rule.example}</small>
          </article>
        ))}
      </motion.section>
      <motion.section className="rule-note-grid" variants={card}>
        {quickRules.map(([title, text]) => (
          <article key={title}>
            <span>{title}</span>
            <p>{text}</p>
          </article>
        ))}
      </motion.section>
    </PageShell>
  );
}

function RolesPage({ currentPage, navigate }) {
  const rolePlaybooks = [
    {
      title: "Detective",
      mission: "Your job is not to find every spy. Your job is to find the AI before your team runs out of wrong reads.",
      tips: ["Ask questions that create texture.", "Compare private notes before guessing.", "Do not trust confidence by itself."],
    },
    {
      title: "Spy",
      mission: "Your job is to make the AI look like one more weird human in a messy room.",
      tips: ["Answer with personality.", "Do not all defend the same person.", "Let suspicion spread instead of clumping."],
    },
    {
      title: "Hidden AI",
      mission: "Gemini answers as a spy-side player under pressure. It must survive tone reads, wildcard questions, and rotating cover names.",
      tips: ["Short can be suspicious.", "Perfect can be suspicious.", "The safest answer depends on the room."],
    },
  ];

  return (
    <PageShell>
      <SiteNav currentPage={currentPage} navigate={navigate} />
      <PageIntro
        kicker="Roles"
        title="Everyone has something to hide."
        text="Role information is private. The UI should make your own mission clear without leaking what other players know."
      />
      <RoleCards />
      <motion.section className="role-playbook-grid" variants={card}>
        {rolePlaybooks.map((role) => (
          <article key={role.title}>
            <span className="label">{role.title}</span>
            <h2>{role.mission}</h2>
            {role.tips.map((tip) => <p key={tip}>+ {tip}</p>)}
          </article>
        ))}
      </motion.section>
      <motion.section className="role-detail-grid" variants={card}>
        {players.map((player) => (
          <article key={player.id}>
            <Avatar player={player} />
            <strong>{player.name}</strong>
            <span>{player.role}</span>
            <p>{player.state}</p>
          </article>
        ))}
      </motion.section>
    </PageShell>
  );
}

function TuringPage({ currentPage, navigate }) {
  const turingDetails = [
    ["The test", "Instead of asking whether AI can answer correctly, Among Liars asks whether AI can survive socially."],
    ["The pressure", "Memory questions, emotional prompts, and nonsense choices expose patterns that normal trivia cannot."],
    ["The twist", "Human spies may intentionally sound artificial, so Detectives cannot simply pick the cleanest or strangest answer."],
    ["The Gemini role", "Gemini is called server-side for wildcard answers and receives game context so the answer belongs to the current round."],
  ];

  return (
    <PageShell>
      <SiteNav currentPage={currentPage} navigate={navigate} />
      <PageIntro
        kicker="Turing angle"
        title="The imitation game becomes the game."
        text="The AI is not a side feature. Gemini is the hidden participant, forced to survive social pressure while humans test whether its words feel lived-in."
        dark
      />
      <section className="turing-layout">
        <motion.article className="panel turing-card" variants={card}>
          <span className="label">Alan Turing</span>
          <h2>Can a machine pass as one of us?</h2>
          <p>Among Liars turns that question into a live group interaction. The machine has to improvise, remember the room, and sound imperfect enough to pass.</p>
        </motion.article>
        <motion.article className="panel turing-card black-teaser" variants={card}>
          <span className="label">Gemini usage</span>
          <h2>Core mechanic, not decoration.</h2>
          <p>Gemini drives the hidden AI player in public chat, private spy chat, wildcard answers, and detective interrogations.</p>
        </motion.article>
      </section>
      <motion.section className="turing-detail-grid" variants={card}>
        {turingDetails.map(([title, text]) => (
          <article key={title}>
            <span>{title}</span>
            <p>{text}</p>
          </article>
        ))}
      </motion.section>
    </PageShell>
  );
}

export default function App() {
  const [currentPage, setCurrentPage] = useState("home");

  function navigate(page) {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const pageProps = { currentPage, navigate };

  return (
    <AnimatePresence mode="wait">
      {currentPage === "home" && <LandingPage key="home" navigate={navigate} />}
      {currentPage === "room" && <GameRoomPage key="room" {...pageProps} />}
      {currentPage === "rules" && <RulesPage key="rules" {...pageProps} />}
      {currentPage === "roles" && <RolesPage key="roles" {...pageProps} />}
      {currentPage === "turing" && <TuringPage key="turing" {...pageProps} />}
    </AnimatePresence>
  );
}
