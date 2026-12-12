import { createClient } from "@supabase/supabase-js";
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
export const admin = createClient("https://abcdefghij1234567890.supabase.co", key);
