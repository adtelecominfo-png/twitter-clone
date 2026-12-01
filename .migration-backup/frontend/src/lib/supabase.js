import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(url && key);
export const supabase = isSupabaseConfigured
  ? createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: "pkce",
      },
    })
  : null;

export function requireSupabase() {
  if (!supabase) {
    throw new Error("RUNSecrets is not connected yet. The site owner needs to finish Supabase setup.");
  }
  return supabase;
}

export function unwrap({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

export async function getAuthProviders() {
  if (!isSupabaseConfigured) return { google: false };
  const response = await fetch(`${url.replace(/\/$/, "")}/auth/v1/settings`, {
    headers: { apikey: key },
  });
  if (!response.ok) throw new Error("Sign-in options could not be loaded. Please try again.");
  const settings = await response.json();
  return { google: settings.external?.google === true };
}
