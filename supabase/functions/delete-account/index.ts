import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const PAGE_SIZE = 500;
const MAX_FILES = 5000;
const MAX_COMMUNITIES = 2000;
const MAX_CONVERSATIONS = 2000;
const buckets = ["post-media", "protected-post-media", "story-media"];

function respond(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function fail(message: string, status: number) {
  return respond({ error: message }, status);
}

async function listFilesAtPrefix(
  storage: ReturnType<typeof createClient>["storage"],
  bucket: string,
  prefix: string,
  result: string[],
  visited: Set<string>,
  depth = 0,
) {
  if (depth > 3 || visited.has(`${bucket}:${prefix}`)) return;
  visited.add(`${bucket}:${prefix}`);
  let offset = 0;

  while (true) {
    const { data, error } = await storage.from(bucket).list(prefix, {
      limit: PAGE_SIZE,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) throw new Error(`Could not inspect stored media in ${bucket}.`);
    for (const item of data || []) {
      const path = `${prefix}/${item.name}`;
      if (typeof item.id === "string") {
        result.push(path);
        if (result.length > MAX_FILES) throw new Error("This account has too many stored files for automatic cleanup.");
      } else if (depth < 3) {
        await listFilesAtPrefix(storage, bucket, path, result, visited, depth + 1);
      }
    }
    if (!data || data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return fail("Use POST to manage an account.", 405);

  const authorization = request.headers.get("Authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return fail("Sign in again before continuing.", 401);

  const body = await request.json().catch(() => null);
  if (body?.confirmation !== "DELETE") return fail("Type DELETE to confirm account removal.", 400);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return fail("Account deletion is not configured.", 503);

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userResult, error: userError } = await userClient.auth.getUser(tokenMatch[1]);
  const user = userResult.user;
  if (userError || !user) return fail("Sign in again before continuing.", 401);

  const lastSignIn = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : NaN;
  if (!Number.isFinite(lastSignIn) || Date.now() - lastSignIn > 10 * 60 * 1000) {
    return fail("For safety, sign out and sign in again before deleting your account.", 403);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: staffRecord, error: staffError } = await admin.from("moderators")
    .select("user_id").eq("user_id", user.id).maybeSingle();
  if (staffError) return fail("Staff access could not be checked; nothing was deleted.", 503);
  if (staffRecord) return fail("Staff accounts must use the staff offboarding process.", 403);

  try {
    const files: { bucket: string; path: string }[] = [];
    const visited = new Set<string>();
    for (const bucket of buckets) {
      const paths: string[] = [];
      await listFilesAtPrefix(admin.storage, bucket, user.id, paths, visited);
      files.push(...paths.map((path) => ({ bucket, path })));
    }

    const communityIds = new Set<string>();
    const ownedCommunityIds = new Set<string>();
    for (const table of ["communities", "posts", "community_members"]) {
      const column = table === "communities" ? "id" : "community_id";
      const filterColumn = table === "communities" ? "created_by" : table === "posts" ? "author_id" : "user_id";
      for (let offset = 0; ; offset += PAGE_SIZE) {
        const { data, error } = await admin.from(table).select(column)
          .eq(filterColumn, user.id).range(offset, offset + PAGE_SIZE - 1);
        if (error) throw new Error("Could not inspect private-community media.");
        for (const row of data || []) {
          if (!row[column]) continue;
          communityIds.add(row[column]);
          if (table === "communities") ownedCommunityIds.add(row[column]);
        }
        if (!data || data.length < PAGE_SIZE) break;
        if (communityIds.size > MAX_COMMUNITIES) throw new Error("This account is part of too many communities for automatic cleanup.");
      }
    }

    if (communityIds.size > MAX_COMMUNITIES) throw new Error("This account is part of too many communities for automatic cleanup.");
    for (const communityId of communityIds) {
      const paths: string[] = [];
      await listFilesAtPrefix(
        admin.storage, "private-community-media",
        `${communityId}/${user.id}`, paths, visited,
      );
      files.push(...paths.map((path) => ({ bucket: "private-community-media", path })));
      if (files.length > MAX_FILES) throw new Error("This account has too many stored files for automatic cleanup.");
    }

    const conversationIds = new Set<string>();
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await admin.from("private_conversation_members")
        .select("conversation_id").eq("user_id", user.id).range(offset, offset + PAGE_SIZE - 1);
      if (error) throw new Error("Could not inspect private conversations before cleanup.");
      for (const row of data || []) {
        if (row.conversation_id) conversationIds.add(row.conversation_id);
      }
      if (conversationIds.size > MAX_CONVERSATIONS) {
        throw new Error("This account has too many private conversations for automatic media cleanup.");
      }
      if (!data || data.length < PAGE_SIZE) break;
    }
    for (const conversationId of conversationIds) {
      const paths: string[] = [];
      await listFilesAtPrefix(admin.storage, "private-message-media", conversationId, paths, visited);
      files.push(...paths.map((path) => ({ bucket: "private-message-media", path })));
      if (files.length > MAX_FILES) throw new Error("This account has too many stored files for automatic cleanup.");
    }

    for (let index = 0; index < files.length; index += 100) {
      const group = files.slice(index, index + 100);
      const byBucket = new Map<string, string[]>();
      for (const file of group) byBucket.set(file.bucket, [...(byBucket.get(file.bucket) || []), file.path]);
      for (const [bucket, paths] of byBucket) {
        const { error } = await admin.storage.from(bucket).remove(paths);
        if (error) throw new Error(`Stored media cleanup stopped in ${bucket}.`);
      }
    }

    const ownedIds = [...ownedCommunityIds];
    if (ownedIds.length) {
      const { error } = await admin.from("communities").update({ created_by: null }).in("id", ownedIds);
      if (error) throw new Error("Your communities could not be preserved safely; the account was not deleted.");
    }

    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
    if (deleteError) {
      if (ownedIds.length) {
        const { error: restoreError } = await admin.from("communities")
          .update({ created_by: user.id }).in("id", ownedIds).is("created_by", null);
        if (restoreError) {
          return fail("The account was not deleted, but community ownership needs administrator repair.", 503);
        }
      }
      return fail("Media cleanup finished, but the account could not be removed. Please retry or ask the RUNSecrets administrator for help.", 503);
    }
    return respond({ deleted: true, removedFiles: files.length });
  } catch (error) {
    return fail(
      `${error instanceof Error ? error.message : "Media cleanup could not be completed."} The account was not deleted; retry to finish cleanup.`,
      503,
    );
  }
});
