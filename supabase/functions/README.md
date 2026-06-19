# Supabase Edge Functions

## ai-wildcard-answer

Generates the hidden AI player's answer during the round answer phase.

Required secret:

- `GEMINI_API_KEY`

Optional secret:

- `GEMINI_MODEL`, defaults to `gemini-2.5-flash`

The function uses Supabase-provided project environment variables for database access.
It has `verify_jwt = false` in `supabase/config.toml` because the current client invokes
it directly during game flow; the function still validates the room and round state before
writing an answer.
