import { createContext, createElement, useContext, useEffect, useState } from "react";
import { legacyProfileId } from "../lib/profile-handle";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getAuthProviders, isSupabaseConfigured, requireSupabase, supabase, unwrap } from "../lib/supabase";
import { requireDatabaseReady } from "../lib/database-readiness";
import useBackendStatus from "./useBackendStatus";
import { safeNextPath } from "../lib/auth-navigation";
import { getActivityScore } from "../lib/post-metrics";

export { isSupabaseConfigured };
const SessionContext = createContext(null);
const publicProfile = "id,username,display_name,avatar_seed,bio,school,created_at";
const postFields = `id,author_id,body,category,content_warning,media_url,media_path,created_at,author:profiles!posts_author_id_fkey(${publicProfile}),likes(user_id),bookmarks(user_id),reposts(user_id),comments(count)`;
const accountPreferenceFields = "private_account,show_sensitive_content,notify_likes,notify_comments,notify_follows,notify_reposts,reduce_motion";
export const defaultAccountPreferences = Object.freeze({
  private_account: false,
  show_sensitive_content: false,
  notify_likes: true,
  notify_comments: true,
  notify_follows: true,
  notify_reposts: true,
  reduce_motion: false,
});

async function resolvePostMedia(db, posts) {
  return Promise.all(posts.map(async (post) => {
    if (!post.media_path) return post;
    const { data, error } = await db.storage.from("protected-post-media")
      .createSignedUrl(post.media_path, 60 * 60);
    if (error) throw new Error("A protected post image could not be opened.");
    return { ...post, display_media_url: data.signedUrl };
  }));
}

export function SessionProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [sessionError, setSessionError] = useState(null);
  const client = useQueryClient();
  const userId = session?.user?.id;

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    let observedAuthEvent = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      if (!active) return;
      observedAuthEvent = true;
      setSession(next);
      setLoading(false);
      setSessionError(null);
    });
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active || observedAuthEvent) return;
      setSession(data.session);
      setSessionError(error?.message || null);
      setLoading(false);
    }).catch((error) => {
      if (active) {
        setSessionError(error.message);
        setLoading(false);
      }
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  const profileQuery = useQuery({
    queryKey: ["own-profile", session?.user?.id],
    queryFn: async () => unwrap(await requireSupabase().from("profiles").select(publicProfile).eq("id", session.user.id).single()),
    enabled: Boolean(session?.user),
    retry: false,
  });

  useEffect(() => {
    // Private query keys include the user ID; also clear prior-user data after logout.
    if (!session && !loading) client.removeQueries({ predicate: (q) => q.meta?.private === true });
  }, [session, loading, client]);

  useEffect(() => {
    if (!supabase) return;
    const channel = supabase.channel(`social-updates-${userId || "visitor"}`);
    for (const table of ["posts", "comments", "likes", "reposts"]) {
      channel.on("postgres_changes", { event: "*", schema: "public", table }, () => {
        client.invalidateQueries({ queryKey: ["feed"] });
        if (table === "comments") client.invalidateQueries({ queryKey: ["post-comments"] });
      });
    }
    if (userId) {
      channel.on("postgres_changes", {
        event: "*", schema: "public", table: "notifications",
        filter: `recipient_id=eq.${userId}`,
      }, () => client.invalidateQueries({ queryKey: ["notifications"] }));
    }
    channel.subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [userId, client]);

  async function refresh() {
    const { data, error } = await requireSupabase().auth.getSession();
    if (error) throw error;
    setSession(data.session);
    await profileQuery.refetch();
  }

  async function signOut() {
    const { error } = await requireSupabase().auth.signOut();
    if (error) throw error;
    client.clear();
    setSession(null);
  }

  return createElement(SessionContext.Provider, {
    value: {
      user: session?.user || null,
      profile: profileQuery.data || null,
      loading: loading || (Boolean(session?.user) && profileQuery.isLoading),
      configured: isSupabaseConfigured,
      error: sessionError || profileQuery.error?.message || null,
      refresh,
      signOut,
    },
  }, children);
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error("useSession must be used inside SessionProvider");
  return context;
}

export function useAuthActions() {
  return {
    async signInWithGoogle(next = "/") {
      const db = requireSupabase();
      await requireDatabaseReady(db);
      const providers = await getAuthProviders();
      if (!providers.google) throw new Error("Google sign-in is not configured yet. You can still use email and password.");
      const callback = new URL("/auth/callback", window.location.origin);
      callback.searchParams.set("next", safeNextPath(next));
      const { error } = await db.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: callback.href, queryParams: { prompt: "select_account" } },
      });
      if (error) throw error;
    },
    async signIn(email, password) {
      const { error } = await requireSupabase().auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
    },
    async signUp(email, password, school) {
      const db = requireSupabase();
      await requireDatabaseReady(db);
      const { data, error } = await db.auth.signUp({
        email: email.trim(), password,
        options: {
          data: { school: school?.trim() || "RUN campus" },
          emailRedirectTo: `${window.location.origin}/`,
        },
      });
      if (error) throw error;
      return { needsConfirmation: !data.session };
    },
    async resetPassword(email) {
      const { error } = await requireSupabase().auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) throw error;
    },
    async updatePassword(password) {
      const { error } = await requireSupabase().auth.updateUser({ password });
      if (error) throw error;
    },
  };
}

export function useAuthProviders() {
  return useQuery({
    queryKey: ["auth-providers"],
    queryFn: getAuthProviders,
    staleTime: 60_000,
    retry: false,
  });
}

function requireUser(user) {
  requireSupabase();
  if (!user) throw new Error("Sign in to continue.");
  return user.id;
}

export function useFeed({ mode = "latest", search = "", authorId = null, category = null } = {}) {
  const { user } = useSession();
  const backend = useBackendStatus();
  const query = useQuery({
    queryKey: ["feed", user?.id, mode, search, authorId, category],
    enabled: backend.status === "ready",
    queryFn: async () => {
      const db = requireSupabase();
      let query = db.from("posts").select(postFields);
      if (authorId) query = query.eq("author_id", authorId);
      if (category) query = query.eq("category", category);
      if (search.trim()) query = query.ilike("body", `%${search.trim().replace(/[%_\\]/g, "\\$&")}%`);
      if (mode === "following") {
        if (!user) return [];
        const following = unwrap(await db.from("follows").select("following_id").eq("follower_id", user.id));
        if (!following.length) return [];
        query = query.in("author_id", following.map((row) => row.following_id));
      }
      if (mode === "bookmarks") {
        if (!user) return [];
        const saved = unwrap(await db.from("bookmarks").select("post_id").eq("user_id", user.id));
        if (!saved.length) return [];
        query = query.in("id", saved.map((row) => row.post_id));
      }
      const rows = unwrap(await query.order("created_at", { ascending: false }).limit(50));
      if (mode === "trending") rows.sort((a, b) => getActivityScore(b) - getActivityScore(a));
      return resolvePostMedia(db, rows);
    },
    retry: false,
    placeholderData: [],
    meta: { private: mode === "bookmarks" || mode === "following" },
  });
  return { ...query, isLoading: backend.isLoading || query.isLoading };
}

export function useCreatePost() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ body, category = "post", content_warning = "", file }) => {
      const userId = requireUser(user);
      if (!body?.trim() && !file) throw new Error("Write something or attach an image.");
      if (body?.length > 2000) throw new Error("Keep your post within 2,000 characters.");
      const db = requireSupabase();
      let media_url = null;
      let media_path = null;
      let uploadedPath = null;
      let mediaBucket = "post-media";
      if (file) {
        const allowed = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
        if (!allowed[file.type]) throw new Error("Choose a JPG, PNG, WebP, or GIF image.");
        if (file.size > 5 * 1024 * 1024) throw new Error("Images must be smaller than 5 MB.");
        uploadedPath = `${userId}/${crypto.randomUUID()}.${allowed[file.type]}`;
        const { data: preference, error: preferenceError } = await db.from("account_preferences")
          .select("private_account").eq("user_id", userId).maybeSingle();
        if (preferenceError) throw new Error(preferenceError.message);
        const privateAccount = Boolean(preference?.private_account);
        mediaBucket = privateAccount ? "protected-post-media" : "post-media";
        unwrap(await db.storage.from(mediaBucket).upload(uploadedPath, file, { contentType: file.type, upsert: false }));
        if (privateAccount) media_path = uploadedPath;
        else media_url = db.storage.from(mediaBucket).getPublicUrl(uploadedPath).data.publicUrl;
      }
      const result = await db.from("posts").insert({
        author_id: userId, body: body?.trim() || "", category,
        content_warning: content_warning?.trim() || null, media_url, media_path,
      }).select("id").single();
      if (result.error) {
        if (uploadedPath) {
          await db.storage.from(mediaBucket).remove([uploadedPath]);
        }
        throw new Error(result.error.message);
      }
      return result.data;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["feed"] }),
  });
}

export function usePost(postId) {
  const { user } = useSession();
  return useQuery({
    queryKey: ["feed", "post", postId, user?.id],
    enabled: isSupabaseConfigured && Boolean(postId),
    queryFn: async () => {
      const db = requireSupabase();
      const post = unwrap(await db.from("posts").select(postFields).eq("id", postId).single());
      return (await resolvePostMedia(db, [post]))[0];
    },
    retry: false,
  });
}

export function usePostAction() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ action, postId, body, parentCommentId = null }) => {
      const userId = requireUser(user);
      const db = requireSupabase();
      if (["like", "bookmark", "repost"].includes(action)) {
        const table = { like: "likes", bookmark: "bookmarks", repost: "reposts" }[action];
        const existing = unwrap(await db.from(table).select("post_id").eq("post_id", postId).eq("user_id", userId).maybeSingle());
        return unwrap(await (existing
          ? db.from(table).delete().eq("post_id", postId).eq("user_id", userId)
          : db.from(table).insert({ post_id: postId, user_id: userId })));
      }
      if (action === "comment") {
        if (!body?.trim() || body.length > 1000) throw new Error("Write a reply of 1–1,000 characters.");
        return unwrap(await db.from("comments").insert({ post_id: postId, author_id: userId, body: body.trim(), parent_comment_id: parentCommentId }));
      }
      if (action === "delete") return unwrap(await db.from("posts").delete().eq("id", postId).eq("author_id", userId));
      if (action === "report") {
        if (!body?.trim() || body.length > 1000) throw new Error("Please explain the concern in up to 1,000 characters.");
        return unwrap(await db.from("reports").insert({ post_id: postId, reporter_id: userId, reason: body.trim() }));
      }
      throw new Error("This action is not supported.");
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["feed"] });
      client.invalidateQueries({ queryKey: ["post-comments"] });
      client.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

export function usePostComments(postId, parentCommentId = null) {
  return useInfiniteQuery({
    queryKey: ["post-comments", postId, parentCommentId],
    enabled: isSupabaseConfigured && Boolean(postId),
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      let query = requireSupabase().from("comments")
        .select(`id,post_id,author_id,parent_comment_id,reply_count,body,created_at,author:profiles!comments_author_id_fkey(${publicProfile})`, { count: "exact" })
        .eq("post_id", postId);
      query = parentCommentId ? query.eq("parent_comment_id", parentCommentId) : query.is("parent_comment_id", null);
      const { data, error, count } = await query
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(pageParam, pageParam + 24);
      if (error) throw new Error(error.message);
      return { rows: data, count };
    },
    getNextPageParam: (lastPage, pages) => {
      const loaded = pages.reduce((total, page) => total + page.rows.length, 0);
      return loaded < lastPage.count ? loaded : undefined;
    },
    retry: false,
  });
}

export function usePeople(search = "") {
  return useQuery({
    queryKey: ["people", search],
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      let query = requireSupabase().from("profiles").select(publicProfile);
      if (search.trim()) query = query.ilike("username", `%${search.trim().replace(/^@/, "").replace(/[%_\\]/g, "\\$&")}%`);
      return unwrap(await query.order("created_at", { ascending: false }).limit(20));
    },
    placeholderData: [], retry: false,
  });
}

export function useProfile(username) {
  const { user } = useSession();
  return useQuery({
    queryKey: ["profile", username, user?.id],
    enabled: isSupabaseConfigured && Boolean(username),
    queryFn: async () => {
      const db = requireSupabase();
      let profile = unwrap(await db.from("profiles").select(publicProfile).eq("username", username).maybeSingle());
      const oldId = !profile && legacyProfileId(username);
      if (oldId) {
        profile = unwrap(await db.from("profiles").select(publicProfile).eq("id", oldId).maybeSingle());
        if (profile && profile.username.split("_")[0] !== username.split("_")[0]) profile = null;
      }
      if (!profile) throw new Error("This profile could not be found.");
      const [followers, following, ownFollow, privacy, followRequest] = await Promise.all([
        db.from("follows").select("*", { count: "exact", head: true }).eq("following_id", profile.id),
        db.from("follows").select("*", { count: "exact", head: true }).eq("follower_id", profile.id),
        user ? db.from("follows").select("following_id").eq("follower_id", user.id).eq("following_id", profile.id).maybeSingle() : Promise.resolve({ data: null }),
        db.rpc("is_private_account", { target_profile_id: profile.id }),
        user && user.id !== profile.id
          ? db.from("follow_requests").select("id").eq("requester_id", user.id).eq("target_id", profile.id).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
      for (const result of [followers, following, ownFollow, privacy, followRequest]) if (result.error) throw new Error(result.error.message);
      const isPrivate = Boolean(privacy.data);
      const canSeePrivateStats = !isPrivate || profile.id === user?.id || Boolean(ownFollow.data);
      return {
        ...profile,
        followers: canSeePrivateStats ? (followers.count || 0) : null,
        following: canSeePrivateStats ? (following.count || 0) : null,
        is_following: Boolean(ownFollow.data),
        is_private: isPrivate,
        is_requested: Boolean(followRequest.data),
      };
    },
    retry: false,
  });
}

export function useFollow() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ profileId, following, privateAccount = false, requested = false }) => {
      const userId = requireUser(user);
      if (profileId === userId) throw new Error("You cannot follow yourself.");
      const db = requireSupabase();
      if (requested && !following) {
        return unwrap(await db.from("follow_requests").delete()
          .eq("requester_id", userId).eq("target_id", profileId));
      }
      if (following && privateAccount) {
        return unwrap(await db.from("follow_requests").insert({ requester_id: userId, target_id: profileId }));
      }
      return unwrap(await (following
        ? db.from("follows").insert({ follower_id: userId, following_id: profileId })
        : db.from("follows").delete().eq("follower_id", userId).eq("following_id", profileId)));
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["profile"] });
      client.invalidateQueries({ queryKey: ["feed"] });
      client.invalidateQueries({ queryKey: ["people"] });
    },
  });
}

export function useUpdateProfile() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ display_name, bio, school }) => {
      const id = requireUser(user);
      const updates = { display_name: display_name?.trim(), bio: bio?.trim() || "", school: school?.trim() };
      if (!updates.display_name || updates.display_name.length > 40) throw new Error("Display names must contain 1–40 characters.");
      if (updates.bio.length > 240) throw new Error("Keep your bio within 240 characters.");
      if (!updates.school || updates.school.length > 100) throw new Error("Enter a school name within 100 characters.");
      return unwrap(await requireSupabase().from("profiles").update(updates).eq("id", id));
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["own-profile"] });
      client.invalidateQueries({ queryKey: ["profile"] });
      client.invalidateQueries({ queryKey: ["feed"] });
    },
  });
}

export function useAccountPreferences() {
  const { user } = useSession();
  return useQuery({
    queryKey: ["account-preferences", user?.id],
    enabled: isSupabaseConfigured && Boolean(user),
    queryFn: async () => {
      const { data, error } = await requireSupabase().from("account_preferences")
        .select(accountPreferenceFields).eq("user_id", user.id).maybeSingle();
      if (error) throw new Error(error.message);
      return { ...defaultAccountPreferences, ...data };
    },
    placeholderData: defaultAccountPreferences,
    retry: false,
    meta: { private: true },
  });
}

export function useUpdateAccountPreferences() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (patch) => {
      const userId = requireUser(user);
      const allowed = Object.keys(defaultAccountPreferences);
      const entries = Object.entries(patch || {});
      if (!entries.length || entries.some(([key, value]) => !allowed.includes(key) || typeof value !== "boolean")) {
        throw new Error("That preference could not be saved.");
      }
      const db = requireSupabase();
      const values = Object.fromEntries(entries);
      const existing = unwrap(await db.from("account_preferences")
        .select("user_id").eq("user_id", userId).maybeSingle());
      if (existing) {
        return unwrap(await db.from("account_preferences").update(values)
          .eq("user_id", userId).select(accountPreferenceFields).single());
      }
      const inserted = await db.from("account_preferences")
        .insert({ user_id: userId, ...values }).select(accountPreferenceFields).single();
      if (inserted.error?.code === "23505") {
        return unwrap(await db.from("account_preferences").update(values)
          .eq("user_id", userId).select(accountPreferenceFields).single());
      }
      return unwrap(inserted);
    },
    onSuccess: (data) => {
      client.setQueryData(["account-preferences", user?.id], (previous) => ({
        ...defaultAccountPreferences, ...previous, ...data,
      }));
      client.invalidateQueries({ queryKey: ["feed"] });
      client.invalidateQueries({ queryKey: ["profile"] });
      client.invalidateQueries({ queryKey: ["people"] });
    },
  });
}

export function useIncomingFollowRequests() {
  const { user } = useSession();
  return useQuery({
    queryKey: ["follow-requests", user?.id],
    enabled: isSupabaseConfigured && Boolean(user),
    queryFn: async () => unwrap(await requireSupabase().from("follow_requests")
      .select(`id,created_at,requester:profiles!follow_requests_requester_id_fkey(${publicProfile})`)
      .eq("target_id", user.id).order("created_at", { ascending: false }).limit(100)),
    placeholderData: [],
    retry: false,
    meta: { private: true },
  });
}

export function useRespondToFollowRequest() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ requestId, accept }) => unwrap(await requireSupabase()
      .rpc("respond_to_follow_request", { request_id: requestId, accept_request: accept })),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["follow-requests"] });
      client.invalidateQueries({ queryKey: ["notifications"] });
      client.invalidateQueries({ queryKey: ["profile"] });
      client.invalidateQueries({ queryKey: ["feed"] });
    },
  });
}

export function useNotifications() {
  const { user } = useSession();
  return useQuery({
    queryKey: ["notifications", user?.id],
    enabled: isSupabaseConfigured && Boolean(user),
    queryFn: async () => unwrap(await requireSupabase().from("notifications")
      .select(`id,kind,created_at,read,post_id,actor:profiles!notifications_actor_id_fkey(${publicProfile})`)
      .eq("recipient_id", user.id).order("created_at", { ascending: false }).limit(100)),
    placeholderData: [], retry: false, meta: { private: true },
  });
}

export function useReadNotifications() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const id = requireUser(user);
      return unwrap(await requireSupabase().from("notifications").update({ read: true }).eq("recipient_id", id).eq("read", false));
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

export function useCommunities() {
  const { user } = useSession();
  return useQuery({
    queryKey: ["communities", user?.id],
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const db = requireSupabase();
      const communities = unwrap(await db.from("communities").select("id,name,slug,description,community_members(user_id)").order("name"));
      return communities.map(({ community_members, ...community }) => ({
        ...community, member_count: community_members.length,
        is_member: community_members.some((member) => member.user_id === user?.id),
      }));
    },
    placeholderData: [], retry: false,
  });
}

export function useCommunityMembership() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ communityId, join }) => {
      const id = requireUser(user);
      const db = requireSupabase();
      return unwrap(await (join
        ? db.from("community_members").insert({ community_id: communityId, user_id: id })
        : db.from("community_members").delete().eq("community_id", communityId).eq("user_id", id)));
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["communities"] }),
  });
}
