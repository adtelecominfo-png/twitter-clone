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

export async function uploadStorageFile(bucket, objectPath, file, onProgress = () => {}) {
  const db = requireSupabase();
  const { data, error } = await db.auth.getSession();
  if (error) throw new Error(error.message);
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Sign in again before uploading media.");

  const encodedPath = objectPath.split("/").map(encodeURIComponent).join("/");
  const endpoint = `${url.replace(/\/$/, "")}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`;
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", endpoint);
    request.timeout = 180_000;
    request.setRequestHeader("apikey", key);
    request.setRequestHeader("Authorization", `Bearer ${accessToken}`);
    request.setRequestHeader("Content-Type", file.type);
    request.setRequestHeader("x-upsert", "false");
    request.upload.addEventListener("progress", (event) => {
      if (!event.lengthComputable || !event.total) return;
      onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
    });
    request.addEventListener("load", () => {
      let response = {};
      try { response = JSON.parse(request.responseText || "{}"); } catch { /* keep the generic storage error */ }
      if (request.status >= 200 && request.status < 300) {
        onProgress(100);
        resolve(response);
        return;
      }
      reject(new Error(response.message || response.error || "The media file could not be uploaded."));
    });
    request.addEventListener("error", () => reject(new Error("The upload was interrupted. Check your connection and try again.")));
    request.addEventListener("timeout", () => reject(new Error("The upload took too long. Try a smaller file or a stronger connection.")));
    request.addEventListener("abort", () => reject(new Error("The upload was cancelled.")));
    request.send(file);
  });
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
