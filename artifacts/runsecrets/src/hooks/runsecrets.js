import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { legacyProfileId } from "../lib/profile-handle";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getAuthProviders, isSupabaseConfigured, requireSupabase, supabase, unwrap, uploadStorageFile } from "../lib/supabase";
import { requireDatabaseReady } from "../lib/database-readiness";
import useBackendStatus from "./useBackendStatus";
import { safeNextPath } from "../lib/auth-navigation";
import { getActivityScore } from "../lib/post-metrics";
import { inspectPostMediaFile, isVideoPostMedia } from "../lib/post-media";
import { inspectPrivateMessageMedia, PRIVATE_MESSAGE_MEDIA_BUCKET } from "../lib/private-message-media";

export { isSupabaseConfigured };
const SessionContext = createContext(null);
const publicProfile = "id,username,display_name,avatar_seed,bio,school,student_verified,created_at";
const ownProfileFields = `${publicProfile},handle_changed_at`;
const postFields = `id,author_id,body,category,content_warning,media_url,media_path,community_id,is_quote,quote_post_id,created_at,author:profiles!posts_author_id_fkey(${publicProfile}),community:communities!posts_community_id_fkey(name,slug,visibility),likes(user_id),bookmarks(user_id),reposts(user_id),comments(count)`;
const accountPreferenceFields = "private_account,show_sensitive_content,notify_likes,notify_comments,notify_follows,notify_reposts,notify_messages,message_permission,show_activity_status,story_visibility,notify_stories,reduce_motion";
export const defaultAccountPreferences = Object.freeze({
  private_account: false,
  show_sensitive_content: false,
  notify_likes: true,
  notify_comments: true,
  notify_follows: true,
  notify_reposts: true,
  notify_messages: true,
  message_permission: "everyone",
  show_activity_status: true,
  story_visibility: "everyone",
  notify_stories: true,
  reduce_motion: false,
});

async function resolvePostMedia(db, posts) {
  return Promise.all(posts.map(async (post) => {
    if (!post.media_path) return post;
    const bucket = post.community?.visibility === "private" ? "private-community-media" : "protected-post-media";
    const ttl = 60 * 60;
    const { data, error } = await db.storage.from(bucket).createSignedUrl(post.media_path, ttl);
    if (error) throw new Error("Protected post media could not be opened.");
    return { ...post, display_media_url: data.signedUrl };
  }));
}

async function loadPollDetails(db, postIds) {
  if (!postIds.length) return new Map();
  const rows = unwrap(await db.rpc("get_poll_details", { target_post_ids: postIds }));
  const polls = new Map();
  for (const row of rows) {
    let poll = polls.get(row.post_id);
    if (!poll) {
      poll = {
        ends_at: row.ends_at,
        viewer_option_id: row.viewer_option_id,
        results_visible: row.results_visible,
        options: [],
      };
      polls.set(row.post_id, poll);
    }
    poll.options.push({
      id: row.option_id,
      label: row.option_text,
      position: row.option_position,
      vote_count: row.vote_count,
      total_votes: row.total_votes,
    });
  }
  return polls;
}

async function resolvePostDetails(db, posts) {
  const withMedia = await resolvePostMedia(db, posts);
  if (!withMedia.length) return withMedia;
  const quoteRows = unwrap(await db.rpc("get_quote_details", { target_post_ids: withMedia.map((post) => post.id) }));
  const quoteDetails = new Map();
  for (const row of quoteRows) {
    quoteDetails.set(row.post_id, {
      quote_count: Number(row.quote_count || 0),
      viewer_quoted: Boolean(row.viewer_quoted),
      quote_post_id: row.quoted_post_id,
      quoted_post: row.quoted_post_id && row.quoted_author_id ? {
        id: row.quoted_post_id,
        author_id: row.quoted_author_id,
        body: row.quoted_body,
        category: row.quoted_category,
        is_quote: row.quoted_is_quote,
        content_warning: row.quoted_content_warning,
        media_url: row.quoted_media_url,
        media_path: row.quoted_media_path,
        created_at: row.quoted_created_at,
        author: {
          id: row.quoted_author_id,
          username: row.quoted_username,
          display_name: row.quoted_display_name,
          avatar_seed: row.quoted_avatar_seed,
        },
      } : null,
    });
  }
  const quotedPosts = [...quoteDetails.values()].map((detail) => detail.quoted_post).filter(Boolean);
  const signedQuotedPosts = await resolvePostMedia(db, quotedPosts);
  const quotedPolls = await loadPollDetails(db, signedQuotedPosts.filter((post) => post.category === "poll").map((post) => post.id));
  const signedById = new Map(signedQuotedPosts.map((post) => [
    post.id,
    post.category === "poll" ? { ...post, poll: quotedPolls.get(post.id) || null } : post,
  ]));
  const withQuotes = withMedia.map((post) => {
    const detail = quoteDetails.get(post.id);
    if (!detail) return post;
    return {
      ...post,
      quote_count: detail.quote_count,
      viewer_quoted: detail.viewer_quoted,
      quoted_post: detail.quoted_post ? signedById.get(detail.quoted_post.id) : null,
    };
  });
  const pollPostIds = withQuotes.filter((post) => post.category === "poll").map((post) => post.id);
  const polls = await loadPollDetails(db, pollPostIds);
  return withQuotes.map((post) => post.category === "poll"
    ? { ...post, poll: polls.get(post.id) || null }
    : post);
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
    queryFn: async () => unwrap(await requireSupabase().from("profiles").select(ownProfileFields).eq("id", session.user.id).single()),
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
    const { error } = await requireSupabase().auth.signOut({ scope: "local" });
    if (error) throw error;
    client.clear();
    setSession(null);
  }

  async function signOutOtherSessions() {
    const { error } = await requireSupabase().auth.signOut({ scope: "others" });
    if (error) throw error;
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
      signOutOtherSessions,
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

export function useFeed({ mode = "latest", search = "", authorId = null, category = null, communityId = null, mediaType = null } = {}) {
  const { user } = useSession();
  const backend = useBackendStatus();
  const query = useQuery({
    queryKey: ["feed", user?.id, mode, search, authorId, category, communityId, mediaType],
    enabled: backend.status === "ready",
    queryFn: async () => {
      const db = requireSupabase();
      let query = db.from("posts").select(postFields);
      if (authorId) query = query.eq("author_id", authorId);
      if (category) query = query.eq("category", category);
      if (communityId) query = query.eq("community_id", communityId);
      if (mediaType === "video") {
        query = query.or("media_url.ilike.%.mp4,media_url.ilike.%.webm,media_path.ilike.%.mp4,media_path.ilike.%.webm");
      } else if (mediaType === "image") {
        query = query.or("media_url.not.is.null,media_path.not.is.null");
      }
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
      let rows = unwrap(await query.order("created_at", { ascending: false }).limit(50));
      if (mediaType === "image") rows = rows.filter((post) => !isVideoPostMedia(post));
      if (mode === "trending") rows.sort((a, b) => getActivityScore(b) - getActivityScore(a));
      return resolvePostDetails(db, rows);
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
    mutationFn: async ({ body, category = "post", content_warning = "", file, onUploadProgress, pollOptions = [], pollDurationHours = 24, quotedPostId = null, communityId = null, communityVisibility = "public" }) => {
      const userId = requireUser(user);
      if (!body?.trim() && !file) throw new Error("Write something or attach a photo or video.");
      if (body?.length > 2000) throw new Error("Keep your post within 2,000 characters.");
      const db = requireSupabase();
      if (quotedPostId) {
        if (file) throw new Error("Remove the media before publishing a quote.");
        if (!body?.trim()) throw new Error("Add your own thought before quoting a post.");
        const id = unwrap(await db.rpc("create_quote_post", {
          post_body: body.trim(),
          quoted_post_id: quotedPostId,
          content_warning: content_warning?.trim() || null,
        }));
        return { id };
      }
      if (category === "poll") {
        const labels = pollOptions.map((option) => option.trim());
        if (!body?.trim()) throw new Error("Add a question before publishing your poll.");
        if (file) throw new Error("Polls use text choices; remove the media before publishing.");
        if (labels.length < 2 || labels.length > 4 || labels.some((label) => !label || label.length > 80)) {
          throw new Error("Add two to four poll choices, each no longer than 80 characters.");
        }
        if (new Set(labels.map((label) => label.toLocaleLowerCase())).size !== labels.length) {
          throw new Error("Poll choices must be different.");
        }
        const id = unwrap(await db.rpc(communityId ? "create_community_poll_post" : "create_poll_post", {
          ...(communityId ? { target_community_id: communityId } : {}),
          post_body: body.trim(),
          option_labels: labels,
          duration_hours: Number(pollDurationHours),
          content_warning: content_warning?.trim() || null,
        }));
        return { id };
      }
      let media_url = null;
      let media_path = null;
      let uploadedPath = null;
      let mediaBucket = "post-media";
      let privateCommunity = false;
      let privateAccount = false;
      try {
        if (file) {
          const validation = inspectPostMediaFile(file);
          if (!validation.valid) throw new Error(validation.message);
          privateCommunity = Boolean(communityId && communityVisibility === "private");
          uploadedPath = privateCommunity
            ? `${communityId}/${userId}/${crypto.randomUUID()}.${validation.extension}`
            : `${userId}/${crypto.randomUUID()}.${validation.extension}`;
          const { data: preference, error: preferenceError } = await db.from("account_preferences")
            .select("private_account").eq("user_id", userId).maybeSingle();
          if (preferenceError) throw new Error(preferenceError.message);
          privateAccount = Boolean(preference?.private_account);
          mediaBucket = privateCommunity ? "private-community-media" : privateAccount ? "protected-post-media" : "post-media";
          onUploadProgress?.(0);
          await uploadStorageFile(mediaBucket, uploadedPath, file, onUploadProgress);
          if (privateCommunity || privateAccount) media_path = uploadedPath;
          else media_url = db.storage.from(mediaBucket).getPublicUrl(uploadedPath).data.publicUrl;
        }
        const result = await db.from("posts").insert({
          author_id: userId, body: body?.trim() || "", category,
          content_warning: content_warning?.trim() || null, media_url, media_path, community_id: communityId,
        }).select("id").single();
        if (result.error) throw new Error(result.error.message);
        return result.data;
      } catch (error) {
        if (uploadedPath) {
          const cleanup = await db.storage.from(mediaBucket).remove([uploadedPath]);
          if (cleanup.error) {
            throw new Error(`${error.message} The temporary media could not be removed; contact support if it remains visible.`);
          }
        }
        throw error;
      }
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
      return (await resolvePostDetails(db, [post]))[0];
    },
    retry: false,
  });
}

export function useCastPollVote() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ postId, optionId }) => {
      requireUser(user);
      return unwrap(await requireSupabase().rpc("cast_poll_vote", {
        target_post_id: postId,
        target_option_id: optionId,
      }));
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["feed"] }),
  });
}

export function usePostAction() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ action, postId, body, parentCommentId = null, commentId = null }) => {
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
      if (action === "edit-comment") {
        if (!commentId || !body?.trim() || body.length > 1000) {
          throw new Error("Keep your reply between 1 and 1,000 characters.");
        }
        return unwrap(await db.from("comments").update({ body: body.trim() })
          .eq("id", commentId).eq("author_id", userId).select("id,edited_at").single());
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
        .select(`id,post_id,author_id,parent_comment_id,reply_count,body,created_at,edited_at,author:profiles!comments_author_id_fkey(${publicProfile})`, { count: "exact" })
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
      const [followers, following, ownFollow, privacy, followRequest, ownMute] = await Promise.all([
        db.from("follows").select("*", { count: "exact", head: true }).eq("following_id", profile.id),
        db.from("follows").select("*", { count: "exact", head: true }).eq("follower_id", profile.id),
        user ? db.from("follows").select("following_id").eq("follower_id", user.id).eq("following_id", profile.id).maybeSingle() : Promise.resolve({ data: null }),
        db.rpc("is_private_account", { target_profile_id: profile.id }),
        user && user.id !== profile.id
          ? db.from("follow_requests").select("id").eq("requester_id", user.id).eq("target_id", profile.id).maybeSingle()
          : Promise.resolve({ data: null }),
        user && user.id !== profile.id
          ? db.from("user_mutes").select("muted_id").eq("muter_id", user.id).eq("muted_id", profile.id).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
      for (const result of [followers, following, ownFollow, privacy, followRequest, ownMute]) {
        if (result.error) throw new Error(result.error.message);
      }
      const isPrivate = Boolean(privacy.data);
      const canSeePrivateStats = !isPrivate || profile.id === user?.id || Boolean(ownFollow.data);
      return {
        ...profile,
        followers: canSeePrivateStats ? (followers.count || 0) : null,
        following: canSeePrivateStats ? (following.count || 0) : null,
        is_following: Boolean(ownFollow.data),
        is_private: isPrivate,
        is_requested: Boolean(followRequest.data),
        is_muted: Boolean(ownMute.data),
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

const safetyRelationship = {
  blocked: { table: "user_blocks", owner: "blocker_id", target: "blocked_id" },
  muted: { table: "user_mutes", owner: "muter_id", target: "muted_id" },
};

export function useUserSafetyList(kind) {
  const { user } = useSession();
  const relationship = safetyRelationship[kind];
  return useQuery({
    queryKey: ["user-safety-list", kind, user?.id],
    enabled: Boolean(user && relationship),
    queryFn: async () => {
      if (!relationship) throw new Error("Choose a supported safety list.");
      return unwrap(await requireSupabase().rpc("my_safety_list", { relationship_kind: kind }));
    },
    retry: false,
    meta: { private: true },
  });
}

export function useSetUserSafetyRelation(kind) {
  const { user } = useSession();
  const client = useQueryClient();
  const relationship = safetyRelationship[kind];
  return useMutation({
    mutationFn: async ({ profileId, enabled }) => {
      const userId = requireUser(user);
      if (!relationship) throw new Error("Choose a supported safety action.");
      if (!profileId || profileId === userId) throw new Error("Choose another student.");
      const db = requireSupabase();
      if (kind === "blocked") {
        return unwrap(await db.rpc("set_user_block", {
          target_profile_id: profileId,
          should_block: Boolean(enabled),
        }));
      }
      const relation = { [relationship.owner]: userId, [relationship.target]: profileId };
      if (enabled) {
        const { error } = await db.from(relationship.table).insert(relation);
        if (error && error.code !== "23505") throw new Error(error.message);
        return;
      }
      unwrap(await db.from(relationship.table).delete()
        .eq(relationship.owner, userId).eq(relationship.target, profileId));
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["user-safety-list"] }),
        client.invalidateQueries({ queryKey: ["profile"] }),
        client.invalidateQueries({ queryKey: ["feed"] }),
        client.invalidateQueries({ queryKey: ["people"] }),
        client.invalidateQueries({ queryKey: ["notifications"] }),
        client.invalidateQueries({ queryKey: ["post-comments"] }),
      ]);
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

export function useChangeStudentHandle() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (requestedHandle) => {
      requireUser(user);
      const rows = unwrap(await requireSupabase().rpc("change_student_handle", {
        requested_handle: requestedHandle,
      }));
      const result = Array.isArray(rows) ? rows[0] : rows;
      if (!result?.username) throw new Error("Your handle could not be changed. Refresh and try again.");
      return result;
    },
    onSuccess: async () => { await client.invalidateQueries(); },
  });
}

export function useMyAccountRestrictionAppeal() {
  const { user } = useSession();
  return useQuery({
    queryKey: ["account-restriction-appeal", user?.id],
    enabled: isSupabaseConfigured && Boolean(user),
    queryFn: async () => {
      const rows = unwrap(await requireSupabase().rpc("my_account_restriction_appeal"));
      return rows?.[0] || {
        restricted: false, restriction_reason: null, restriction_expires_at: null,
        appeal_id: null, appeal_text: null, appeal_status: null,
        submitted_at: null, decision_reason: null, decided_at: null,
      };
    },
    retry: false,
    meta: { private: true },
  });
}

export function useSubmitAccountRestrictionAppeal() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (appealText) => {
      requireUser(user);
      const text = String(appealText || "").trim();
      if (text.length < 10 || text.length > 2000) {
        throw new Error("Write an appeal between 10 and 2,000 characters.");
      }
      return unwrap(await requireSupabase().rpc("submit_account_restriction_appeal", {
        appeal_body: text,
      }));
    },
    onSuccess: () => client.invalidateQueries({
      queryKey: ["account-restriction-appeal", user?.id],
    }),
  });
}

export function useDeleteStudentAccount() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (confirmation) => {
      requireUser(user);
      if (confirmation !== "DELETE") throw new Error("Type DELETE to confirm account removal.");
      const db = requireSupabase();
      const { data, error } = await db.functions.invoke("delete-account", {
        body: { confirmation },
      });
      if (error) {
        let message = error.message || "Your account could not be deleted.";
        if (error.context instanceof Response) {
          const details = await error.context.clone().json().catch(() => null);
          if (typeof details?.error === "string") message = details.error;
        }
        throw new Error(message);
      }
      if (data?.deleted !== true) throw new Error("The account service did not confirm deletion.");
      await db.auth.signOut({ scope: "local" });
      client.clear();
      return data;
    },
  });
}

export function useMySchoolVerificationStatus() {
  const { user } = useSession();
  return useQuery({
    queryKey: ["school-verification-status", user?.id],
    enabled: isSupabaseConfigured && Boolean(user),
    queryFn: async () => {
      const rows = unwrap(await requireSupabase().rpc("my_student_verification_status"));
      return rows?.[0] || { status: "unverified", submitted_at: null, reviewed_at: null };
    },
    retry: false,
    meta: { private: true },
  });
}

export function useSubmitStudentVerification() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (schoolEmail) => {
      requireUser(user);
      const value = String(schoolEmail || "").trim();
      if (!value || value.length > 254) throw new Error("Enter your school-issued email address.");
      return unwrap(await requireSupabase().rpc("submit_student_verification", {
        school_email: value,
      }));
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["school-verification-status", user?.id] });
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
      if (!entries.length || entries.some(([key, value]) => !allowed.includes(key)
        || (key === "message_permission" ? !["everyone", "following", "none"].includes(value)
          : key === "story_visibility" ? !["everyone", "followers"].includes(value)
            : typeof value !== "boolean"))) {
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
      .select(`id,kind,created_at,read,post_id,private_message_request_id,private_conversation_id,story_id,actor:profiles!notifications_actor_id_fkey(${publicProfile})`)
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
      return unwrap(await db.rpc("list_communities"));
    },
    placeholderData: [], retry: false,
  });
}

export function useCommunityBySlug(slug) {
  const { user } = useSession();
  return useQuery({
    queryKey: ["community", user?.id, slug],
    enabled: isSupabaseConfigured && Boolean(slug),
    queryFn: async () => {
      const rows = unwrap(await requireSupabase().rpc("get_community_by_slug", { target_slug: slug }));
      return rows?.[0] || null;
    },
    retry: false,
  });
}

export function useCreateCommunity() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, slug, description, rules, visibility = "public" }) => unwrap(await requireSupabase()
      .rpc("create_community_with_visibility", {
        community_name: name.trim(),
        community_slug: slug.trim(),
        community_description: description.trim(),
        community_rules: rules.trim(),
        community_visibility: visibility,
      })),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["communities"] });
      client.invalidateQueries({ queryKey: ["community"] });
    },
  });
}

export function useUpdateCommunity() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, name, description, rules, visibility }) => unwrap(await requireSupabase()
      .rpc("update_community_settings", {
        target_community_id: id,
        community_name: name.trim(),
        community_description: description.trim(),
        community_rules: rules.trim(),
        community_visibility: visibility,
      })),
    onSuccess: (_result, input) => {
      client.invalidateQueries({ queryKey: ["community"] });
      client.invalidateQueries({ queryKey: ["communities"] });
      client.invalidateQueries({ queryKey: ["feed"] });
    },
  });
}

export function useCommunityMembership() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ communityId, join, visibility = "public", requestPending = false }) => {
      const id = requireUser(user);
      const db = requireSupabase();
      if (join) {
        return visibility === "private"
          ? unwrap(await db.rpc("request_community_membership", { target_community_id: communityId }))
          : unwrap(await db.from("community_members").insert({ community_id: communityId, user_id: id }));
      }
      if (requestPending) {
        return unwrap(await db.rpc("cancel_community_membership_request", { target_community_id: communityId }));
      }
      return unwrap(await db.from("community_members").delete().eq("community_id", communityId).eq("user_id", id));
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["communities"] });
      client.invalidateQueries({ queryKey: ["community"] });
    },
  });
}

export function useCommunityJoinRequests(communityId, enabled = true) {
  const { user } = useSession();
  return useQuery({
    queryKey: ["community-join-requests", user?.id, communityId],
    enabled: isSupabaseConfigured && Boolean(communityId) && Boolean(user) && enabled,
    queryFn: async () => unwrap(await requireSupabase()
      .rpc("get_community_join_requests", { target_community_id: communityId })),
    retry: false,
  });
}

export function useResolveCommunityJoinRequest() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ requestId, approve }) => unwrap(await requireSupabase()
      .rpc("resolve_community_join_request", { target_request_id: requestId, approve_request: approve })),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["community-join-requests"] });
      client.invalidateQueries({ queryKey: ["communities"] });
      client.invalidateQueries({ queryKey: ["community"] });
    },
  });
}

export function useDirectProfile(profileId) {
  return useQuery({
    queryKey: ["direct-profile", profileId],
    enabled: isSupabaseConfigured && Boolean(profileId),
    queryFn: async () => unwrap(await requireSupabase().from("profiles")
      .select(publicProfile).eq("id", profileId).single()),
    retry: false,
  });
}

export function usePrivateMessageRequests() {
  const { user } = useSession();
  return useQuery({
    queryKey: ["private-message-requests", user?.id],
    enabled: isSupabaseConfigured && Boolean(user),
    queryFn: async () => unwrap(await requireSupabase().from("private_message_requests")
      .select(`id,sender_id,recipient_id,first_message,status,created_at,conversation_id,
        sender:profiles!private_message_requests_sender_id_fkey(${publicProfile}),
        recipient:profiles!private_message_requests_recipient_id_fkey(${publicProfile})`)
      .order("created_at", { ascending: false }).limit(100)),
    placeholderData: [], retry: false, meta: { private: true },
  });
}

export function usePrivateConversations() {
  const { user } = useSession();
  return useQuery({
    queryKey: ["private-conversations", user?.id],
    enabled: isSupabaseConfigured && Boolean(user),
    queryFn: async () => unwrap(await requireSupabase().rpc("list_private_conversations")),
    placeholderData: [], refetchInterval: 15_000, retry: false, meta: { private: true },
  });
}

export function usePrivateMessages(conversationId) {
  const { user } = useSession();
  return useQuery({
    queryKey: ["private-messages", user?.id, conversationId],
    enabled: isSupabaseConfigured && Boolean(user && conversationId),
    queryFn: async () => {
      const db = requireSupabase();
      const messages = unwrap(await db.from("private_messages")
        .select(`id,conversation_id,sender_id,body,attachment_path,attachment_kind,created_at,delivered_at,deleted_at,reply_to_id,
          sender:profiles!private_messages_sender_id_fkey(${publicProfile})`)
        .eq("conversation_id", conversationId).order("created_at", { ascending: true }).limit(200));
      if (!messages.length) return [];
      const replyIds = [...new Set(messages.map((message) => message.reply_to_id).filter(Boolean))];
      const [reactionRows, replyRows] = await Promise.all([
        db.rpc("list_private_message_reactions", { target_message_ids: messages.map((message) => message.id) }),
        replyIds.length
          ? db.from("private_messages").select("id,sender_id,body,attachment_kind,deleted_at").in("id", replyIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      const reactions = unwrap(reactionRows);
      const replies = unwrap(replyRows);
      const reactionsByMessage = new Map();
      for (const reaction of reactions) {
        const reactions = reactionsByMessage.get(reaction.message_id) || [];
        reactions.push({
          emoji: reaction.emoji,
          count: Number(reaction.reaction_count),
          viewerReacted: Boolean(reaction.viewer_reacted),
        });
        reactionsByMessage.set(reaction.message_id, reactions);
      }
      const repliesById = new Map(replies.map((reply) => [reply.id, reply]));
      return messages.map((message) => ({
        ...message,
        reply_to: repliesById.get(message.reply_to_id) || null,
        reactions: reactionsByMessage.get(message.id) || [],
      }));
    },
    placeholderData: [], refetchInterval: 5_000, retry: false, meta: { private: true },
  });
}

export function usePrivateConversationRealtime(conversationId, username, showActivityStatus = true) {
  const { user } = useSession();
  const [otherOnline, setOtherOnline] = useState(false);
  const [otherTyping, setOtherTyping] = useState(false);
  const channelsRef = useRef({
    typing: null, connected: false, username: "", lastTypingAt: 0, stopTimer: null,
  });

  useEffect(() => {
    const current = { typing: null, connected: false, username, lastTypingAt: 0, stopTimer: null };
    channelsRef.current = current;
    setOtherOnline(false);
    setOtherTyping(false);
    if (!isSupabaseConfigured || !user || !conversationId || !username) return undefined;

    let active = true;
    const client = requireSupabase();
    const typingChannel = client.channel(`runsecrets:typing:${conversationId}`, {
      config: { private: true },
    });
    current.typing = typingChannel;
    typingChannel.on("broadcast", { event: "typing" }, (event) => {
      if (!active) return;
      const payload = event?.payload || {};
      if (!payload.username || payload.username === username) return;
      setOtherTyping(Boolean(payload.typing));
      if (current.stopTimer) clearTimeout(current.stopTimer);
      current.stopTimer = payload.typing
        ? window.setTimeout(() => setOtherTyping(false), 4_000)
        : null;
    });
    let presenceChannel;
    if (showActivityStatus) {
      presenceChannel = client.channel(`runsecrets:presence:${conversationId}`, {
        config: { private: true, presence: { key: username } },
      });
      presenceChannel.on("presence", { event: "sync" }, () => {
        if (!active) return;
        const state = presenceChannel.presenceState();
        const isOnline = Object.entries(state).some(([key, entries]) =>
          key !== username && entries.some((entry) => entry?.username));
        setOtherOnline(isOnline);
      });
    }

    void (async () => {
      try {
        await client.realtime.setAuth();
      } catch {
        return;
      }
      if (!active) return;
      typingChannel.subscribe((status) => {
        if (active) current.connected = status === "SUBSCRIBED";
      });
      presenceChannel?.subscribe((status) => {
        if (active && status === "SUBSCRIBED") {
          void presenceChannel.track({ username, onlineAt: new Date().toISOString() });
        }
      });
    })();
    return () => {
      active = false;
      if (current.stopTimer) clearTimeout(current.stopTimer);
      current.connected = false;
      current.typing = null;
      setOtherOnline(false);
      setOtherTyping(false);
      if (presenceChannel) {
        void presenceChannel.untrack().catch(() => {});
        void client.removeChannel(presenceChannel).catch(() => {});
      }
      void client.removeChannel(typingChannel).catch(() => {});
    };
  }, [user?.id, conversationId, username, showActivityStatus]);

  const sendTyping = useCallback((typing) => {
    const current = channelsRef.current;
    const channel = current.typing;
    if (!channel || !current.connected) return;
    const broadcast = (isTyping) => {
      void channel.send({
        type: "broadcast",
        event: "typing",
        payload: { username, typing: isTyping },
      }).catch(() => {});
    };
    if (!typing) {
      if (current.stopTimer) clearTimeout(current.stopTimer);
      current.stopTimer = null;
      broadcast(false);
      return;
    }
    if (Date.now() - current.lastTypingAt >= 1_000) {
      current.lastTypingAt = Date.now();
      broadcast(true);
    }
    if (current.stopTimer) clearTimeout(current.stopTimer);
    current.stopTimer = window.setTimeout(() => {
      current.stopTimer = null;
      broadcast(false);
    }, 3_000);
  }, [username]);

  return { otherOnline: Boolean(showActivityStatus && otherOnline), otherTyping, sendTyping };
}

export function usePrivateMessageMedia(conversationId, messages = []) {
  const { user } = useSession();
  const attachmentPaths = useMemo(
    () => [...new Set(messages.filter((message) => !message.deleted_at && message.attachment_path)
      .map((message) => message.attachment_path))],
    [messages],
  );
  return useQuery({
    queryKey: ["private-message-media", user?.id, conversationId, attachmentPaths],
    enabled: isSupabaseConfigured && Boolean(user && conversationId && attachmentPaths.length),
    queryFn: async () => {
      const rows = unwrap(await requireSupabase().storage.from(PRIVATE_MESSAGE_MEDIA_BUCKET)
        .createSignedUrls(attachmentPaths, 15 * 60));
      const media = Object.fromEntries(rows.filter((row) => row.path && row.signedUrl)
        .map((row) => [row.path, row.signedUrl]));
      if (Object.keys(media).length !== attachmentPaths.length) {
        throw new Error("A private message attachment could not be opened.");
      }
      return media;
    },
    staleTime: 14 * 60 * 1000,
    placeholderData: {},
    retry: false,
    meta: { private: true },
  });
}

export function useRequestPrivateMessage() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ profileId, body }) => {
      requireUser(user);
      return unwrap(await requireSupabase().rpc("request_private_message", {
        target_user_id: profileId, first_message: body,
      }));
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["private-message-requests"] });
      client.invalidateQueries({ queryKey: ["private-conversations"] });
      client.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

export function useRespondPrivateMessageRequest() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ requestId, accept }) => unwrap(await requireSupabase()
      .rpc("respond_private_message_request", { target_request_id: requestId, accept_request: accept })),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["private-message-requests"] });
      client.invalidateQueries({ queryKey: ["private-conversations"] });
      client.invalidateQueries({ queryKey: ["private-messages"] });
      client.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

export function useSendPrivateMessage() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ conversationId, body, replyToId = null, attachment = null, onUploadProgress = () => {} }) => {
      requireUser(user);
      const db = requireSupabase();
      if (attachment) {
        const media = inspectPrivateMessageMedia(attachment);
        const fileId = globalThis.crypto?.randomUUID?.();
        if (!fileId) throw new Error("This browser cannot create a secure private upload.");
        const attachmentPath = `${conversationId}/${user.id}/${fileId}.${media.extension}`;
        let uploaded = false;
        try {
          await uploadStorageFile(PRIVATE_MESSAGE_MEDIA_BUCKET, attachmentPath, new File(
            [attachment],
            `${fileId}.${media.extension}`,
            { type: media.mime },
          ), onUploadProgress);
          uploaded = true;
          return unwrap(await db.rpc("send_private_message_with_attachment", {
            target_conversation_id: conversationId,
            message_body: body || null,
            target_attachment_path: attachmentPath,
            target_attachment_kind: media.kind,
            target_reply_id: replyToId,
          }));
        } catch (error) {
          if (uploaded) {
            const { error: cleanupError } = await db.storage.from(PRIVATE_MESSAGE_MEDIA_BUCKET).remove([attachmentPath]);
            if (cleanupError) {
              throw new Error(`${error?.message || "The message could not be sent."} Its private upload could not be cleaned up.`);
            }
          }
          throw error;
        }
      }
      if (replyToId) {
        return unwrap(await db.rpc("send_private_message_reply", {
          target_conversation_id: conversationId,
          message_body: body,
          target_reply_id: replyToId,
        }));
      }
      return unwrap(await db.rpc("send_private_message", {
        target_conversation_id: conversationId, message_body: body,
      }));
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["private-messages"] });
      client.invalidateQueries({ queryKey: ["private-conversations"] });
      client.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

export function useTogglePrivateMessageReaction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ messageId, emoji }) => unwrap(await requireSupabase()
      .rpc("toggle_private_message_reaction", { target_message_id: messageId, target_emoji: emoji })),
    onSuccess: () => client.invalidateQueries({ queryKey: ["private-messages"] }),
  });
}

export function useReportPrivateMessage() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ messageId, reason }) => {
      requireUser(user);
      return unwrap(await requireSupabase().rpc("create_private_message_report", {
        target_message_id: messageId,
        report_reason: reason,
      }));
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["private-message-reports", user?.id] }),
  });
}

export function useMarkPrivateConversationRead() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ conversationId }) => {
      requireUser(user);
      return unwrap(await requireSupabase().rpc("mark_private_conversation_read", {
        target_conversation_id: conversationId,
      }));
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["private-conversations"] }),
  });
}

export function useDeletePrivateMessage() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ messageId }) => {
      requireUser(user);
      const db = requireSupabase();
      const message = unwrap(await db.from("private_messages").select("attachment_path")
        .eq("id", messageId).maybeSingle());
      const result = unwrap(await db.rpc("delete_private_message", { target_message_id: messageId }));
      if (!message?.attachment_path) return { result, cleanupPending: false };
      const { error } = await db.storage.from(PRIVATE_MESSAGE_MEDIA_BUCKET).remove([message.attachment_path]);
      return { result, cleanupPending: Boolean(error) };
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["private-messages"] });
      client.invalidateQueries({ queryKey: ["private-conversations"] });
    },
  });
}

export function useStories() {
  const { user } = useSession();
  return useQuery({
    queryKey: ["stories", user?.id],
    enabled: isSupabaseConfigured && Boolean(user),
    queryFn: async () => {
      const db = requireSupabase();
      const expiredPaths = unwrap(await db.rpc("cleanup_my_expired_stories"));
      const paths = (expiredPaths || []).filter(Boolean);
      if (paths.length) {
        unwrap(await db.storage.from("story-media").remove(paths));
      }
      const stories = unwrap(await db.rpc("list_story_feed"));
      return Promise.all(stories.map(async (story) => {
        if (!story.media_path) return story;
        const { data, error } = await db.storage.from("story-media").createSignedUrl(story.media_path, 60);
        if (error) throw new Error("A story video or image could not be opened.");
        return { ...story, media_url: data.signedUrl };
      }));
    },
    placeholderData: [],
    retry: false,
    staleTime: 10_000,
    refetchInterval: 30_000,
    meta: { private: true },
  });
}

export function useCreateStory() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ storyKind, body = "", caption = "", contentWarning = "", audience = null, file = null }) => {
      const userId = requireUser(user);
      const db = requireSupabase();
      let mediaPath = null;
      if (storyKind === "text") {
        if (file) throw new Error("Text stories don’t use a media file.");
        if (!body.trim() || body.length > 600) throw new Error("Text stories need 1–600 characters.");
      } else if (storyKind === "image" || storyKind === "video") {
        const allowed = storyKind === "image"
          ? { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" }
          : { "video/mp4": "mp4", "video/webm": "webm" };
        if (!file || !allowed[file.type]) throw new Error(storyKind === "image"
          ? "Choose a JPG, PNG, WebP, or GIF image."
          : "Choose an MP4 or WebM video.");
        if (file.size > (storyKind === "image" ? 5 : 50) * 1024 * 1024) {
          throw new Error(storyKind === "image" ? "Images must be smaller than 5 MB." : "Videos must be smaller than 50 MB.");
        }
        mediaPath = `${userId}/${crypto.randomUUID()}.${allowed[file.type]}`;
        unwrap(await db.storage.from("story-media").upload(mediaPath, file, { contentType: file.type, upsert: false }));
      } else {
        throw new Error("Choose text, image, or video for your story.");
      }
      try {
        return unwrap(await db.rpc("create_story", {
          story_kind: storyKind,
          story_body: body.trim() || null,
          story_caption: caption.trim() || null,
          story_media_path: mediaPath,
          story_content_warning: contentWarning.trim() || null,
          story_audience: audience || null,
        }));
      } catch (error) {
        if (mediaPath) await db.storage.from("story-media").remove([mediaPath]);
        throw error;
      }
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["stories"] }),
  });
}

export function useRecordStoryView() {
  return useMutation({
    mutationFn: async (storyId) => unwrap(await requireSupabase().rpc("record_story_view", { target_story_id: storyId })),
  });
}

export function useToggleStoryReaction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ storyId, reaction }) => unwrap(await requireSupabase()
      .rpc("toggle_story_reaction", { target_story_id: storyId, reaction_value: reaction })),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["stories"] });
      client.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

export function useStoryReplies(storyId) {
  const { user } = useSession();
  return useQuery({
    queryKey: ["story-replies", user?.id, storyId],
    enabled: isSupabaseConfigured && Boolean(user && storyId),
    queryFn: async () => unwrap(await requireSupabase().from("story_replies")
      .select(`id,story_id,sender_id,body,created_at,sender:profiles!story_replies_sender_id_fkey(${publicProfile})`)
      .eq("story_id", storyId).order("created_at", { ascending: true }).limit(100)),
    placeholderData: [],
    retry: false,
    refetchInterval: 15_000,
    meta: { private: true },
  });
}

export function useSendStoryReply() {
  const { user } = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ storyId, body }) => {
      requireUser(user);
      return unwrap(await requireSupabase().rpc("send_story_reply", { target_story_id: storyId, reply_body: body.trim() }));
    },
    onSuccess: (_data, variables) => {
      client.invalidateQueries({ queryKey: ["story-replies", user?.id, variables.storyId] });
      client.invalidateQueries({ queryKey: ["stories"] });
      client.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

export function useDeleteStory() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (storyId) => {
      const db = requireSupabase();
      const mediaPath = unwrap(await db.rpc("delete_story", { target_story_id: storyId }));
      if (mediaPath) {
        const { error } = await db.storage.from("story-media").remove([mediaPath]);
        if (error) throw new Error("Story deleted, but its media file could not be removed.");
      }
      return storyId;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["stories"] }),
  });
}

export function useReportStory() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ storyId, reason }) => unwrap(await requireSupabase()
      .rpc("create_story_report", { target_story_id: storyId, report_reason: reason.trim() })),
    onSuccess: () => client.invalidateQueries({ queryKey: ["reports"] }),
  });
}
