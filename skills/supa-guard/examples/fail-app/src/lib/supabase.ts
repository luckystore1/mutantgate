import { createClient } from "@supabase/supabase-js";
const key = import.meta.env.VITE_SUPABASE_SERVICE_ROLE_KEY;
export const sb = createClient("https://abcdefghij1234567890.supabase.co", key);
