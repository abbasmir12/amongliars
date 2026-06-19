import { createClient } from "@supabase/supabase-js";

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "https://jkklqdxpgyuvxovssrkx.supabase.co";
export const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_U6tzVSZtWTdFzISe2FLB3Q_E2weKuvd";

export const supabase = createClient(supabaseUrl, supabaseKey);
