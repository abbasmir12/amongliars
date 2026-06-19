export const players = [
  { id: "p1", name: "NOVA", role: "DETECTIVE", state: "typing", mark: "N", accent: "#111111" },
  { id: "p2", name: "MINA", role: "DETECTIVE", state: "watching", mark: "M", accent: "#111111" },
  { id: "p3", name: "JULES", role: "DETECTIVE", state: "quiet 38s", mark: "J", accent: "#111111" },
  { id: "p4", name: "ROOK", role: "SPY", state: "answered fast", mark: "R", accent: "#111111" },
  { id: "p5", name: "VEGA", role: "SPY", state: "online", mark: "V", accent: "#111111" },
  { id: "p6", name: "ASH", role: "SPY", state: "online", mark: "A", accent: "#111111" },
  { id: "p7", name: "KITE", role: "AI?", state: "typing", mark: "?", accent: "#111111" },
];

export const transcript = [
  ["VEGA", "ngl Nova asking about breakfast felt like bait", "10:21"],
  ["NOVA", "it was bait. bad bait maybe but still bait.", "10:21"],
  ["KITE", "wait why would ai care about breakfast tho lol", "10:22"],
  ["ROOK", "because fake memories are easy to overdo", "10:23"],
  ["MINA", "Kite answered too clean last round. not proof.", "10:24"],
];

export const wildcardAnswers = [
  ["NOVA", "Teleportation. I hate waiting rooms and airport lighting."],
  ["MINA", "Pause time. I need like four extra minutes before every choice."],
  ["JULES", "Talk to dogs. Zero strategy reason. Just vibes."],
  ["ROOK", "Invisible for exactly ten seconds. Enough for snacks."],
  ["VEGA", "Perfect memory, but only for passwords and birthdays."],
  ["ASH", "Flight. Basic answer, but I stand by it."],
  ["KITE", "I would pick learning faster. There is always more to understand."],
];

export const wildcardQuestions = [
  "What's something embarrassing that happened to you this week?",
  "What did you eat for dinner three days ago?",
  "When was the last time you genuinely laughed out loud?",
  "What's something small that made you sad recently?",
  "If your left shoe could talk, what would it say about you?",
  "What sound does Tuesday feel like?",
  "Ketchup on everything or no ketchup ever - pick one, no explaining.",
  "Would you rather fight one horse-sized duck or 100 duck-sized horses?",
  "Who in this chat do you think is most likely to go quiet right now?",
  "Name a tiny lie you told recently.",
  "What smell instantly reminds you of summer?",
  "What is the most suspiciously normal thing someone said today?",
  "Pick one: sunrise forever or sunset forever.",
  "What would your phone accuse you of if it could talk?",
  "What is a food opinion you will defend badly?",
  "Who here would survive a silent group project?",
  "Describe your morning using only three words.",
  "What is the least believable true thing about you?",
];

export const roles = [
  {
    title: "Detective",
    mission: "Find the machine before your team runs out of guesses.",
    bullets: ["Read behavior", "Use private notes", "Ask one direct question", "Wrong guess eliminates you"],
  },
  {
    title: "Spy",
    mission: "Protect the hidden AI and make normal sound suspicious.",
    bullets: ["Blend in", "Deflect pressure", "Protect the AI", "Survive until detectives fall"],
  },
  {
    title: "AI",
    mission: "Imitate a messy human well enough to survive.",
    bullets: ["Answer casually", "Avoid being too perfect", "Use private spy chat", "Stay hidden"],
  },
];
