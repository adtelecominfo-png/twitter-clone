import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { FiArrowLeft, FiArrowUpRight, FiBell, FiCheck, FiLock, FiLogOut, FiPlus, FiSearch, FiSettings, FiShield, FiTrash2, FiUserCheck, FiUserX, FiUsers, FiVolumeX, FiZap, FiMessageCircle } from "react-icons/fi";
import { useAuthActions, useChangeStudentHandle, useCommunities, useCommunityBySlug, useCommunityJoinRequests, useCommunityMembership, useCreateCommunity, useDeleteStudentAccount, useFeed, useFollow, useMyAccountRestrictionAppeal, useNotifications, usePeople, useProfile, useReadNotifications, useResolveCommunityJoinRequest, useSession, useSetUserSafetyRelation, useSubmitAccountRestrictionAppeal, useUpdateCommunity, useUpdateProfile } from "../../hooks/runsecrets";
import useBackendStatus from "../../hooks/useBackendStatus";
import Avatar from "../../components/runsecrets/Avatar";
import Brand from "../../components/runsecrets/Brand";
import Feed, { ConnectionNotice } from "../../components/runsecrets/Feed";
import PostCard from "../../components/runsecrets/PostCard";
import PasswordInput from "../../components/common/PasswordInput";
import { safeNextPath } from "../../lib/auth-navigation";
import { useAuthProviders } from "../../hooks/runsecrets";
import { FcGoogle } from "react-icons/fc";
import { SettingsNavigation } from "../settings/SettingsPreferences";

const pageTop = "reference-page-header";
const fieldClass = "field px-4 py-3 text-sm";

export function HomePage() {
  const [mode, setMode] = useState("latest");
  return <><div className={pageTop}><div className="flex items-center justify-between"><div><h1 className="font-display text-[21px] font-extrabold tracking-[-.055em]">The lounge</h1><p className="mt-1 text-xs text-[#898293]">Campus life, with the volume turned up.</p></div><span className="acid-chip rounded-full px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[.12em]">a little less polished</span></div>
    <div className="mt-4 flex gap-2"><button onClick={() => setMode("latest")} className={`rounded-full px-4 py-2 text-xs font-bold transition ${mode === "latest" ? "bg-[#c9adff] text-[#251b31]" : "bg-white/[.045] text-[#aaa2b4]"}`}>For everyone</button><button onClick={() => setMode("following")} className={`rounded-full px-4 py-2 text-xs font-bold transition ${mode === "following" ? "bg-[#c9adff] text-[#251b31]" : "bg-white/[.045] text-[#aaa2b4]"}`}>My orbit</button></div>
  </div><ConnectionNotice/><Feed mode={mode}/></>;
}

export function FeedPage({ mode, title, subtitle, category }) {
  return <Feed mode={mode} category={category} title={title} subtitle={subtitle}/>;
}

export function ExplorePage() {
  const [query, setQuery] = useState("");
  const { data: people, isLoading: peopleLoading, error: peopleError } = usePeople(query.trim());
  const [tab, setTab] = useState("voices");
  const mediaType = tab === "images" || tab === "videos" ? (tab === "images" ? "image" : "video") : null;
  const { data: posts, isLoading: postsLoading, error: postsError } = useFeed({ search: query.trim(), mediaType });
  const anyLoading = peopleLoading || postsLoading;
  return <><header className={`${pageTop} explore-page-header`}><h1 className="font-display">Explore</h1>
    <label className="field explore-search flex items-center gap-3 px-4 py-3"><FiSearch className="shrink-0 text-[#aa91d7]"/><input value={query} onChange={(e) => setQuery(e.target.value)} className="w-full bg-transparent text-sm outline-none placeholder:text-[#777083]" placeholder="Search people or posts" aria-label="Search posts and people"/>{query && <button type="button" onClick={() => setQuery("")} className="min-h-11 text-xs text-[#b9a5d9]">Clear</button>}</label>
    <div className="explore-tabs" role="tablist" aria-label="Explore results"><button role="tab" aria-selected={tab === "voices"} onClick={() => setTab("voices")} className={tab === "voices" ? "active" : ""}>People</button><button role="tab" aria-selected={tab === "thoughts"} onClick={() => setTab("thoughts")} className={tab === "thoughts" ? "active" : ""}>Posts</button><button role="tab" aria-selected={tab === "images"} onClick={() => setTab("images")} className={tab === "images" ? "active" : ""}>Images</button><button role="tab" aria-selected={tab === "videos"} onClick={() => setTab("videos")} className={tab === "videos" ? "active" : ""}>Videos</button></div>
  </header>
  {anyLoading && <div className="animate-pulse space-y-4 p-6"><div className="h-14 rounded-2xl bg-white/[.06]"/><div className="h-14 rounded-2xl bg-white/[.06]"/></div>}
  {(peopleError || postsError) && <p role="alert" className="p-6 text-sm text-[#ff9caa]">Search isn’t feeling it right now. Please try again.</p>}
  {!anyLoading && !peopleError && !postsError && tab === "voices" && (people || []).map((person) => <PersonRow key={person.id} person={person}/>)}
  {!anyLoading && !peopleError && !postsError && tab !== "voices" && (posts || []).map((post) => <PostCard key={post.id} post={post}/>)}
  {!anyLoading && !peopleError && !postsError && !(tab === "voices" ? people?.length : posts?.length) && <div className="px-7 py-16 text-center"><div className="font-display text-xl font-extrabold tracking-[-.05em]">{query.trim() ? "No results yet." : tab === "voices" ? "Find a campus voice." : tab === "images" ? "No photos in the feed yet." : tab === "videos" ? "No videos in the feed yet." : "No posts yet."}</div><p className="mt-2 text-sm text-[#91899c]">{query.trim() ? "Try a different phrase or handle." : tab === "voices" ? "Search people or conversations to get started." : "Check back when campus has something to share."}</p></div>}
  </>;
}

function PersonRow({ person }) {
  return <Link to={`/profile/${person.username}`} className="person-row flex min-w-0 items-center gap-3 border-b border-white/[.06] px-5 py-4 transition hover:bg-white/[.025] sm:px-6"><Avatar profile={person}/><span className="min-w-0 flex-1"><b className="block truncate text-sm">{person.display_name || person.username}</b><small title={`@${person.username}`} aria-label={`@${person.username}`} className="person-handle block truncate text-xs text-[#898293]">@{person.username}</small>{person.bio && <span className="mt-1 block truncate text-xs text-[#b5adbd]">{person.bio}</span>}</span><FiArrowUpRight className="shrink-0 text-[#a795c4]"/></Link>;
}

export function ProfilePage() {
  const { username } = useParams();
  const { profile: viewer } = useSession();
  const navigate = useNavigate();
  const { data: person, isLoading, error } = useProfile(username);
  const follow = useFollow();
  const block = useSetUserSafetyRelation("blocked");
  const mute = useSetUserSafetyRelation("muted");
  const [followMessage, setFollowMessage] = useState("");
  const [safetyMessage, setSafetyMessage] = useState("");
  if (isLoading) return <ProfileSkeleton/>;
  if (error || !person) return <div className="p-8"><h1 className="font-display text-2xl font-extrabold">Can’t find that corner.</h1><p className="mt-2 text-sm text-[#91899c]">This handle may have moved, or isn’t here yet.</p><Link className="mt-5 inline-block text-sm font-bold text-[#c9adff]" to="/explore">Back to exploring →</Link></div>;
  const own = viewer?.id === person.id;
  const toggleBlock = async () => {
    if (!viewer) { navigate("/login"); return; }
    if (!window.confirm(`Block @${person.username}? This removes follow links and pending requests in both directions.`)) return;
    setSafetyMessage("");
    try {
      await block.mutateAsync({ profileId: person.id, enabled: true });
      navigate("/");
    } catch (err) { setSafetyMessage(err?.message || "Could not update this block."); }
  };
  const toggleMute = async () => {
    if (!viewer) { navigate("/login"); return; }
    setSafetyMessage("");
    try {
      await mute.mutateAsync({ profileId: person.id, enabled: !person.is_muted });
    } catch (err) { setSafetyMessage(err?.message || "Could not update this mute."); }
  };
  return <><section className="profile-cover" aria-label="Profile banner"><Link to="/" className="profile-cover-back" aria-label="Back to home"><FiArrowLeft/></Link></section><section className="profile-intro">
   <div className="profile-header-row flex items-start justify-between gap-4"><div className="flex min-w-0 items-start gap-4"><div className="profile-avatar-wrap"><Avatar profile={person} size="lg"/></div><div className="profile-identity"><h1 className="font-display text-xl font-extrabold tracking-[-.04em]">{person.display_name || person.username}</h1><p className="profile-full-handle">@{person.username}</p></div></div>
    {own ? <Link to="/settings" className="profile-edit-pill">Edit profile</Link>
       : <div className="flex flex-wrap gap-2"><button type="button" data-testid="button-follow-profile" disabled={follow.isPending} onClick={async () => { if (!viewer) { navigate("/login"); return; } setFollowMessage(""); try { await follow.mutateAsync({ profileId: person.id, following: !(person.is_following || person.is_requested), privateAccount: person.is_private, requested: person.is_requested }); } catch (err) { setFollowMessage(err.message || "Could not update your orbit."); } }} className={`pill-button rounded-full px-4 py-2.5 text-xs font-extrabold ${person.is_following ? "border border-white/10 bg-white/[.05] text-[#d5cedd]" : "bg-[#c7f36b] text-[#1b2011]"}`}>{follow.isPending ? "One sec…" : person.is_following ? "Following" : person.is_requested ? "Requested" : person.is_private ? "Request follow" : "Follow"}</button>{viewer && (!person.is_private || person.is_following) && <Link to={`/messages?to=${encodeURIComponent(person.id)}`} className="pill-button inline-flex min-h-11 items-center gap-2 rounded-full border border-white/10 px-4 py-2.5 text-xs font-bold text-[#d5c9e7] hover:bg-white/[.05]"><FiMessageCircle/>Message</Link>}</div>}
  </div>
  {person.bio && <p className="mt-4 max-w-xl text-sm leading-6 text-[#d3ccd9]">{person.bio}</p>}
  {person.school && <p className="mt-2 text-xs text-[#938c9d]">{person.school}</p>}
  {person.created_at && <p className="profile-joined">Joined {new Date(person.created_at).toLocaleDateString(undefined, { month: "long", year: "numeric" })}</p>}
   <div className="profile-counts">{person.followers === null ? <span>Followers hidden</span> : <span><b>{person.followers}</b> followers</span>}{person.following === null ? <span>Following hidden</span> : <span><b>{person.following}</b> following</span>}</div>
  {followMessage && <p role="alert" className="mt-3 text-xs text-[#ff9caa]">{followMessage}</p>}
    {safetyMessage && <p role="status" aria-live="polite" className="mt-3 text-xs text-[#ffabb7]">{safetyMessage}</p>}
    {!own && <div className="mt-4 flex flex-wrap gap-2">
      <button type="button" data-testid="button-toggle-mute-profile" disabled={mute.isPending} onClick={toggleMute}
        className="pill-button inline-flex min-h-10 items-center gap-2 rounded-full border border-white/10 px-3 py-2 text-xs font-bold text-[#d5cedd] hover:bg-white/[.05] disabled:opacity-50">
        <FiVolumeX aria-hidden="true"/>{mute.isPending ? "Saving…" : person.is_muted ? "Unmute" : "Mute"}
      </button>
      <button type="button" data-testid="button-block-profile" disabled={block.isPending} onClick={toggleBlock}
        className="pill-button inline-flex min-h-10 items-center gap-2 rounded-full border border-[#ff9caa]/20 px-3 py-2 text-xs font-bold text-[#ffabb7] hover:bg-[#ff9caa]/[.06] disabled:opacity-50">
        <FiUserX aria-hidden="true"/>{block.isPending ? "Saving…" : "Block"}
      </button>
    </div>}
    <div className="mt-5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-[#c7f36b]"><span className="h-1.5 w-1.5 rounded-full bg-[#c7f36b]"/> {person.is_private ? "Protected corner · approved followers only" : "Public corner · no email shown"}</div>
    </section>
    {person.is_muted && <p className="px-5 py-4 text-xs text-[#b7abc9]" data-testid="status-muted-profile">You muted this account. Their posts and replies are hidden from your feed.</p>}
    <div className="profile-timeline-label">Posts</div><Feed mode="latest" authorId={person.id} showHeader={false}/>
    </>;
}
function ProfileSkeleton() { return <div className="animate-pulse p-7"><div className="h-8 w-36 rounded bg-white/[.06]"/><div className="mt-7 h-20 rounded-2xl bg-white/[.06]"/><div className="mt-5 h-32 rounded-2xl bg-white/[.04]"/></div>; }

export function CommunitiesPage() {
  const { data: communities, isLoading, error, refetch } = useCommunities();
  const membership = useCommunityMembership();
  const createCommunity = useCreateCommunity();
  const { profile } = useSession();
  const navigate = useNavigate();
  const [membershipError, setMembershipError] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [draft, setDraft] = useState({ name: "", slug: "", description: "", rules: "", visibility: "public" });
  const [slugEdited, setSlugEdited] = useState(false);
  const [createError, setCreateError] = useState("");
  const updateDraft = (field, value) => setDraft((current) => ({
    ...current,
    [field]: value,
    ...(field === "name" && !slugEdited ? { slug: value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) } : {}),
  }));
  const create = async (event) => {
    event.preventDefault();
    if (!profile) { navigate(`/login?next=${encodeURIComponent("/communities")}`); return; }
    setCreateError("");
    try {
      await createCommunity.mutateAsync(draft);
      navigate(`/communities/${draft.slug}`);
    } catch (err) { setCreateError(err.message || "Could not create this community."); }
  };
  return <><header className={pageTop}><h1 className="font-display">Communities</h1></header>
    <section className="px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="font-display text-lg font-extrabold">Find your people</h2><p className="mt-1 text-xs text-[#91899c]">Public circles for shared campus interests.</p></div>
        <button type="button" onClick={() => { if (!profile) { navigate(`/login?next=${encodeURIComponent("/communities")}`); return; } setShowCreate((value) => !value); }}
          className="pill-button inline-flex min-h-11 items-center gap-2 rounded-full bg-[#c7f36b] px-4 py-2 text-xs font-extrabold text-[#1b2011]"><FiPlus/>Start a circle</button>
      </div>
      {showCreate && <form onSubmit={create} className="mt-5 space-y-3 rounded-[22px] border border-white/[.08] bg-[#1b1723] p-4 sm:p-5">
        <h3 className="font-display font-extrabold">Give it a name and some care</h3>
        <label className="block text-xs font-semibold text-[#bcb3c7]">Circle name<input required minLength={1} maxLength={80} value={draft.name} onChange={(event) => updateDraft("name", event.target.value)} className={`${fieldClass} mt-1.5 w-full`} placeholder="Late-night study lounge"/></label>
        <label className="block text-xs font-semibold text-[#bcb3c7]">Circle link<input required pattern="[a-z0-9-]{1,80}" maxLength={80} value={draft.slug} onChange={(event) => { setSlugEdited(true); updateDraft("slug", event.target.value); }} className={`${fieldClass} mt-1.5 w-full`} placeholder="late-night-study"/></label>
        <label className="block text-xs font-semibold text-[#bcb3c7]">What’s this circle about?<textarea maxLength={400} rows={2} value={draft.description} onChange={(event) => updateDraft("description", event.target.value)} className={`${fieldClass} mt-1.5 w-full`} placeholder="A place to share notes, questions, and late-night wins."/></label>
        <label className="block text-xs font-semibold text-[#bcb3c7]">House rules<textarea maxLength={1000} rows={3} value={draft.rules} onChange={(event) => updateDraft("rules", event.target.value)} className={`${fieldClass} mt-1.5 w-full`} placeholder="Be kind. Keep personal details private."/></label>
        <label className="block text-xs font-semibold text-[#bcb3c7]">Who can see this circle?
          <select aria-label="Community visibility" value={draft.visibility} onChange={(event) => updateDraft("visibility", event.target.value)} className={`${fieldClass} mt-1.5 w-full`}>
            <option value="public">Public — anyone can read</option><option value="private">Private — moderators approve members</option>
          </select>
        </label>
        <p className="text-xs leading-5 text-[#91899c]">{draft.visibility === "private" ? "Private posts, polls, and uploaded photos are restricted to approved members." : "Public posts and polls can be read outside this circle."}</p>
        {createError && <p role="alert" className="text-xs text-[#ff9caa]">{createError}</p>}
        <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={() => setShowCreate(false)} className="pill-button min-h-11 rounded-full border border-white/10 px-4 text-xs font-bold text-[#c9c1d1]">Cancel</button><button type="submit" disabled={createCommunity.isPending || !draft.slug} className="pill-button min-h-11 rounded-full bg-[#c7f36b] px-4 text-xs font-extrabold text-[#1b2011] disabled:opacity-50">{createCommunity.isPending ? "Starting…" : "Create circle"}</button></div>
      </form>}
    </section>
    {isLoading && <div className="animate-pulse space-y-4 p-6">{[0,1,2].map((n) => <div key={n} className="h-28 rounded-[20px] bg-white/[.05]"/>)}</div>}
    {error && <div className="p-7 text-sm text-[#ff9caa]">Circles didn’t load. <button onClick={() => refetch()} className="font-bold underline">Try again</button></div>}
    {!isLoading && !error && !communities?.length && <div className="px-7 py-16 text-center"><FiUsers className="mx-auto text-3xl text-[#b69aff]"/><h2 className="font-display mt-4 text-xl font-extrabold">No circles yet.</h2><p className="mt-2 text-sm text-[#91899c]">The best ones start with a shared “wait, you too?”</p></div>}
    {membershipError && <p role="alert" className="px-6 pt-4 text-xs text-[#ff9caa]">{membershipError}</p>}
    {(communities || []).map((item, i) => {
      const membershipAction = item.is_member ? "Leave circle" : item.request_pending ? "Cancel request" : item.visibility === "private" ? "Request to join" : "Join the circle";
      return <article key={item.id} className="border-b border-white/[.06] px-5 py-5 sm:px-6"><div className="flex items-start gap-3"><span className={`grid h-12 w-12 shrink-0 place-items-center rounded-[17px] text-lg font-extrabold ${i % 2 ? "bg-[#f09dd3]/10 text-[#f0a9d5]" : "bg-[#b69aff]/10 text-[#c7b2f0]"}`}>{item.name?.slice(0,1)?.toUpperCase()}</span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><Link to={`/communities/${item.slug}`} className="font-display font-extrabold tracking-tight hover:text-[#d8c7ff]">{item.name}</Link>{item.visibility === "private" && <span className="inline-flex items-center gap-1 rounded-full bg-[#b69aff]/10 px-2 py-1 text-[10px] font-bold text-[#d4c2ff]"><FiLock/>Private</span>}</div><p className="mt-1 text-xs text-[#8f879a]">{item.member_count == null ? "Members-only details" : `${item.member_count} around this circle`}</p><p className="mt-3 text-sm leading-6 text-[#b9b1c2]">{item.description}</p><div className="mt-4 flex flex-wrap items-center gap-2"><Link to={`/communities/${item.slug}`} className="pill-button min-h-11 rounded-full border border-white/10 px-4 py-2 text-xs font-bold text-[#d4c2ff]">Open circle</Link><button disabled={membership.isPending} onClick={async () => { if (!profile) { navigate(`/login?next=${encodeURIComponent(`/communities/${item.slug}`)}`); return; } setMembershipError(""); try { await membership.mutateAsync({ communityId: item.id, join: !item.is_member && !item.request_pending, visibility: item.visibility, requestPending: item.request_pending }); } catch (err) { setMembershipError(err.message || "Could not update this circle."); } }} className={`pill-button min-h-11 rounded-full px-4 py-2 text-xs font-extrabold ${item.is_member ? "border border-white/10 bg-white/[.04] text-[#c9c1d1]" : "bg-[#c7f36b] text-[#1b2011]"}`}>{membership.isPending ? "One sec…" : membershipAction}</button></div></div></div></article>;
    })}
  </>;
}

export function CommunityPage() {
  const { slug } = useParams();
  const { data: community, isLoading, error, refetch } = useCommunityBySlug(slug);
  const { profile } = useSession();
  const navigate = useNavigate();
  const membership = useCommunityMembership();
  const updateCommunity = useUpdateCommunity();
  const requests = useCommunityJoinRequests(community?.id, Boolean(community?.is_moderator));
  const resolveRequest = useResolveCommunityJoinRequest();
  const [membershipError, setMembershipError] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [draft, setDraft] = useState(null);
  useEffect(() => {
    if (community) setDraft({ name: community.name, description: community.description || "", rules: community.rules || "", visibility: community.visibility || "public" });
  }, [community?.id, community?.name, community?.description, community?.rules, community?.visibility]);
  if (isLoading) return <div className="animate-pulse space-y-4 p-6"><div className="h-8 w-52 rounded bg-white/[.06]"/><div className="h-24 rounded-2xl bg-white/[.04]"/></div>;
  if (error) return <div className="p-7 text-sm text-[#ff9caa]">This circle didn’t load. <button onClick={() => refetch()} className="font-bold underline">Try again</button></div>;
  if (!community) return <div className="px-7 py-16 text-center"><h1 className="font-display text-xl font-extrabold">Circle not found.</h1><Link to="/communities" className="mt-4 inline-block text-sm font-bold text-[#c9adff]">Browse communities</Link></div>;
  const toggleMembership = async () => {
    if (!profile) { navigate(`/login?next=${encodeURIComponent(`/communities/${slug}`)}`); return; }
    setMembershipError("");
    try {
      await membership.mutateAsync({
        communityId: community.id,
        join: !community.is_member && !community.request_pending,
        visibility: community.visibility,
        requestPending: community.request_pending,
      });
    }
    catch (err) { setMembershipError(err.message || "Could not update your membership."); }
  };
  const saveDetails = async (event) => {
    event.preventDefault();
    if (community.visibility === "private" && draft.visibility === "public"
      && !window.confirm("Make this circle public? Its posts and polls will become readable outside the circle.")) return;
    try { await updateCommunity.mutateAsync({ id: community.id, ...draft }); setEditOpen(false); }
    catch (err) { setMembershipError(err.message || "Could not update this circle."); }
  };
  return <>
     <header className={pageTop}><Link to="/communities" className="mb-3 inline-flex min-h-11 items-center gap-2 whitespace-nowrap text-xs font-bold text-[#b9b1c2]"><FiArrowLeft/>All communities</Link><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h1 className="font-display break-words">{community.name}</h1><p className="mt-1 break-all text-xs text-[#91899c]">/{community.slug}{community.member_count != null ? ` · ${community.member_count} members` : " · Private circle"}</p></div><div className="flex flex-wrap gap-2"><button type="button" disabled={membership.isPending} onClick={toggleMembership} className={`pill-button min-h-11 rounded-full px-4 text-xs font-extrabold ${community.is_member ? "border border-white/10 bg-white/[.04] text-[#c9c1d1]" : "bg-[#c7f36b] text-[#1b2011]"}`}>{membership.isPending ? "Saving…" : community.is_member ? "Leave circle" : community.request_pending ? "Cancel request" : community.visibility === "private" ? "Request to join" : "Join circle"}</button>{community.is_moderator && <button type="button" onClick={() => setEditOpen((value) => !value)} className="pill-button min-h-11 rounded-full border border-white/10 px-4 text-xs font-bold text-[#d4c2ff]">{editOpen ? "Close editor" : "Edit details"}</button>}</div></div></header>
    <section className="space-y-5 border-b border-white/[.07] px-5 py-5 sm:px-6">
      <p className="whitespace-pre-wrap break-words text-sm leading-6 text-[#c9c1d1]">{community.description || "A public corner for students with this interest."}</p>
       <div className="rounded-[18px] border border-[#c7f36b]/10 bg-[#c7f36b]/[.035] p-4"><h2 className="text-xs font-extrabold uppercase tracking-[.12em] text-[#c7f36b]">House rules</h2><p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-[#b9b1c2]">{community.visibility === "private" && !community.is_member ? "Rules are visible to approved members." : community.rules || "No rules posted yet. Keep it kind and protect each other’s personal details."}</p></div>
      {community.is_moderator && editOpen && draft && <form onSubmit={saveDetails} className="space-y-3 rounded-[20px] border border-white/[.08] bg-[#1b1723] p-4">
        <h3 className="font-display font-extrabold">Update your circle</h3>
        <label className="block text-xs font-semibold text-[#bcb3c7]">Name<input required maxLength={80} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className={`${fieldClass} mt-1.5 w-full`}/></label>
        <label className="block text-xs font-semibold text-[#bcb3c7]">Description<textarea maxLength={400} rows={2} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} className={`${fieldClass} mt-1.5 w-full`}/></label>
        <label className="block text-xs font-semibold text-[#bcb3c7]">House rules<textarea maxLength={1000} rows={3} value={draft.rules} onChange={(event) => setDraft({ ...draft, rules: event.target.value })} className={`${fieldClass} mt-1.5 w-full`}/></label>
        <label className="block text-xs font-semibold text-[#bcb3c7]">Access
          <select aria-label="Community visibility" value={draft.visibility} onChange={(event) => setDraft({ ...draft, visibility: event.target.value })} className={`${fieldClass} mt-1.5 w-full`}>
            <option value="public">Public — anyone can read</option><option value="private">Private — moderator approval required</option>
          </select>
        </label>
        <p className="text-xs leading-5 text-[#91899c]">Existing public posts cannot be switched to private; create a new private circle to protect them.</p>
        <button type="submit" disabled={updateCommunity.isPending} className="pill-button min-h-11 rounded-full bg-[#c7f36b] px-4 text-xs font-extrabold text-[#1b2011]">{updateCommunity.isPending ? "Saving…" : "Save community details"}</button>
      </form>}
      {membershipError && <p role="alert" className="text-xs text-[#ff9caa]">{membershipError}</p>}
      <p className="text-xs text-[#8f879a]">{community.is_member ? community.visibility === "private" ? "Only approved members can read posts and polls here. Use the floating + button to post to this circle." : "You’re in. Use the floating + button to post to this circle." : community.request_pending ? "Your request is waiting for a moderator. Circle posts stay hidden until you’re approved." : community.visibility === "private" ? "Request access to read or post. Moderators approve each new member." : "Join this circle to post here. Public posts also appear in the main feed."}</p>
      {community.is_moderator && <section className="space-y-3 rounded-[18px] border border-white/[.07] bg-white/[.015] p-4">
        <div className="flex items-center justify-between gap-3"><h2 className="text-sm font-extrabold">Membership requests</h2>{requests.data?.length > 0 && <span className="rounded-full bg-[#b69aff]/10 px-2.5 py-1 text-[10px] font-bold text-[#d4c2ff]">{requests.data.length} waiting</span>}</div>
        {requests.isLoading && <p className="text-xs text-[#91899c]">Checking requests…</p>}
        {requests.error && <p role="alert" className="text-xs text-[#ff9caa]">Couldn’t load requests. Refresh and try again.</p>}
        {!requests.isLoading && !requests.error && !requests.data?.length && <p className="text-xs text-[#91899c]">No one is waiting to join.</p>}
        {(requests.data || []).map((request) => <div key={request.request_id} className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[.06] pt-3">
          <div className="min-w-0"><p className="truncate text-sm font-bold">{request.display_name || "Campus voice"}</p><p className="truncate text-xs text-[#91899c]">@{request.username} · requested {new Date(request.requested_at).toLocaleDateString()}</p></div>
          <div className="flex gap-2"><button type="button" disabled={resolveRequest.isPending} onClick={() => resolveRequest.mutate({ requestId: request.request_id, approve: false })} className="pill-button min-h-11 rounded-full border border-white/10 px-3 text-xs font-bold text-[#c9c1d1]">Decline</button><button type="button" disabled={resolveRequest.isPending} onClick={() => resolveRequest.mutate({ requestId: request.request_id, approve: true })} className="pill-button min-h-11 rounded-full bg-[#c7f36b] px-3 text-xs font-extrabold text-[#1b2011]">Approve</button></div>
        </div>)}
        {resolveRequest.error && <p role="alert" className="text-xs text-[#ff9caa]">{resolveRequest.error.message || "Could not update this request."}</p>}
      </section>}
    </section>
    {(community.visibility === "public" || community.is_member) && <Feed mode="latest" communityId={community.id} showHeader={false} showNotice={false}/>}
  </>;
}

export function NotificationsPage() {
  const { data: notifications, isLoading, error, refetch } = useNotifications();
  const readAll = useReadNotifications();
  const markedRef = useRef(false);
  const markRead = readAll.mutateAsync;
  useEffect(() => { if (!markedRef.current && notifications?.some((item) => !item.read)) { markedRef.current = true; markRead().catch(() => { markedRef.current = false; }); } }, [notifications, markRead]);
  return <><header className={pageTop}><h1 className="font-display">Notifications</h1></header>
     {isLoading && <div aria-label="Loading notifications" className="animate-pulse space-y-4 p-6">{[0,1,2].map((n) => <div key={n} className="h-16 border-b border-white/[.06] bg-white/[.025]"/>)}</div>}
    {error && <div className="p-7 text-sm text-[#ff9caa]">Pings aren’t loading. <button onClick={() => refetch()} className="font-bold underline">Try again</button></div>}
     {!isLoading && !error && !notifications?.length && <div className="notification-empty"><h2 className="font-display">No notifications yet</h2><p>When someone interacts with your corner, you’ll see it here.</p></div>}
      {(notifications || []).map((item) => <Link key={item.id} to={notificationTarget(item)} className={`flex min-w-0 items-center gap-3 border-b border-white/[.06] px-5 py-4 hover:bg-white/[.025] sm:px-6 ${item.read ? "" : "bg-[#b69aff]/[.035]"}`}><Avatar profile={item.actor} size="sm"/><p className="min-w-0 flex-1 break-words text-sm leading-6"><b className="break-all">{item.actor?.display_name || item.actor?.username || "Someone"}</b> {notificationText(item.kind)}</p><small className="shrink-0 text-[10px] text-[#81798d]">{new Date(item.created_at).toLocaleDateString()}</small>{!item.read && <span aria-label="Unread" className="h-2 w-2 shrink-0 rounded-full bg-[#c7f36b]"/>}</Link>)}
  </>;
}
function notificationTarget(item) {
  if (item.kind === "follow_request") return "/settings/privacy";
  if (item.kind === "message_request") return "/messages?tab=requests";
  if (item.kind === "message" && item.private_conversation_id) return `/messages/${item.private_conversation_id}`;
  if ((item.kind === "story_reply" || item.kind === "story_reaction") && item.story_id) return `/?story=${item.story_id}`;
  if (item.post_id) return `/post/${item.post_id}`;
  return item.actor?.username ? `/profile/${item.actor.username}` : "/";
}
function notificationText(kind) { return ({
  like: "liked one of your thoughts.", comment: "left you a reply.", follow: "found your corner.",
  follow_request: "requested to follow your private corner.", follow_accepted: "approved your follow request.",
  repost: "passed your thought along.", message_request: "sent you a private message request.",
  message: "sent you a private message.",
  story_reaction: "reacted to your story.", story_reply: "replied to your story.",
})[kind] || "stopped by your corner."; }

export function SettingsPage() {
  const { profile, refresh, signOut, signOutOtherSessions } = useSession();
  const updateProfile = useUpdateProfile();
  const changeHandle = useChangeStudentHandle();
  const restrictionAppeal = useMyAccountRestrictionAppeal();
  const submitRestrictionAppeal = useSubmitAccountRestrictionAppeal();
  const deleteAccount = useDeleteStudentAccount();
  const auth = useAuthActions();
  const navigate = useNavigate();
  const [form, setForm] = useState({ display_name: profile?.display_name || "", bio: profile?.bio || "", school: profile?.school || "" });
  const [handle, setHandle] = useState(profile?.username || "");
  const [handleNotice, setHandleNotice] = useState("");
  const [handleNoticeError, setHandleNoticeError] = useState(false);
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeError, setNoticeError] = useState(false);
  const [passwordPending, setPasswordPending] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signingOutOthers, setSigningOutOthers] = useState(false);
  const [sessionNotice, setSessionNotice] = useState("");
  const [sessionNoticeError, setSessionNoticeError] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleteNotice, setDeleteNotice] = useState("");
  const [appealDraft, setAppealDraft] = useState("");
  const [appealNotice, setAppealNotice] = useState("");
  const [appealError, setAppealError] = useState(false);
  useEffect(() => {
    setForm({ display_name: profile?.display_name || "", bio: profile?.bio || "", school: profile?.school || "" });
    setHandle(profile?.username || "");
  }, [profile]);
  const save = async (event) => { event.preventDefault(); setNotice(""); setNoticeError(false); try { await updateProfile.mutateAsync(form); await refresh(); setNotice("Your corner is updated."); } catch (error) { setNoticeError(true); setNotice(error.message || "Could not save your profile."); } };
  const saveHandle = async (event) => {
    event.preventDefault();
    setHandleNotice("");
    setHandleNoticeError(false);
    const requested = handle.trim().replace(/^@/, "").toLowerCase();
    if (requested === profile?.username) {
      setHandleNotice("That is already your handle.");
      return;
    }
    if (!window.confirm("Changing your handle updates the name on your existing posts and replies. Your old profile link will stop working, the old handle cannot be reused, and old screenshots or copied posts may still connect the two. Continue?")) return;
    try {
      const result = await changeHandle.mutateAsync(requested);
      await refresh();
      setHandle(result.username);
      setHandleNotice("Your new handle is live.");
    } catch (error) {
      setHandleNoticeError(true);
      setHandleNotice(error.message || "Could not change your handle.");
    }
  };
  const nextHandleChange = profile?.handle_changed_at
    ? Date.parse(profile.handle_changed_at) + 30 * 24 * 60 * 60 * 1000
    : null;
  const handleCoolingDown = Boolean(nextHandleChange && nextHandleChange > Date.now());
  const updatePass = async (event) => { event.preventDefault(); setNotice(""); setNoticeError(false); setPasswordPending(true); try { await auth.updatePassword(password); setPassword(""); setNotice("Password updated."); } catch (error) { setNoticeError(true); setNotice(error.message || "Could not update password."); } finally { setPasswordPending(false); } };
  const logout = async () => { setSigningOut(true); try { await signOut(); navigate("/"); } catch { setNoticeError(true); setNotice("Could not sign out right now."); setSigningOut(false); } };
  const logoutOtherSessions = async () => {
    setSigningOutOthers(true);
    setSessionNotice("");
    setSessionNoticeError(false);
    try {
      await signOutOtherSessions();
      setSessionNotice("Other sessions were signed out. This device stays connected.");
    } catch (error) {
      setSessionNoticeError(true);
      setSessionNotice(error.message || "Could not sign out other sessions.");
    } finally {
      setSigningOutOthers(false);
    }
  };
  const removeAccount = async (event) => {
    event.preventDefault();
    setDeleteNotice("");
    try {
      await deleteAccount.mutateAsync(deleteConfirmation);
      navigate("/account-deleted", { replace: true, state: { accountDeleted: true } });
    } catch (error) {
      setDeleteNotice(error.message || "Your account could not be deleted.");
    }
  };
  const submitAppeal = async (event) => {
    event.preventDefault();
    setAppealNotice("");
    setAppealError(false);
    try {
      await submitRestrictionAppeal.mutateAsync(appealDraft);
      setAppealDraft("");
      setAppealNotice("Your appeal was sent for administrator review.");
    } catch (error) {
      setAppealError(true);
      setAppealNotice(error.message || "Your appeal could not be sent.");
    }
  };
  return <><header className={pageTop}><h1 className="font-display">Settings</h1><p className="settings-page-subtitle">Make this corner work for you.</p></header>
      <SettingsNavigation active="/settings"/>
      <section className="settings-shortcuts" aria-label="More settings">
        <Link to="/settings/privacy"><FiShield/><span><b>Privacy & safety</b><small>Protected posts, blocks and mutes</small></span><FiArrowUpRight/></Link>
        <Link to="/settings/notifications"><FiBell/><span><b>Notifications</b><small>Choose which activity reaches you</small></span><FiArrowUpRight/></Link>
        <Link to="/settings/accessibility"><FiLock/><span><b>Accessibility</b><small>Motion and comfort preferences</small></span><FiArrowUpRight/></Link>
        <Link to="/settings/verification"><FiUserCheck/><span><b>Campus verification</b><small>Request manual student review</small></span><FiArrowUpRight/></Link>
      </section>
     <form onSubmit={save} className="settings-section space-y-4 border-b border-white/[.07] px-5 py-6 sm:px-7"><h2 className="settings-section-title">Account</h2><div className="settings-identity flex gap-3"><Avatar profile={profile}/><div className="settings-identity-copy"><p className="settings-identity-handle text-sm font-bold">{profile?.username ? `@${profile.username}` : "Your handle"}</p><p className="mt-1 text-xs leading-5 text-[#898293]">Your public handle stays separate from your email.</p></div></div>
      <label className="block text-xs font-bold text-[#c5bdce]">Display name<input required className={`${fieldClass} mt-2`} maxLength={40} value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} placeholder="What should people call you?"/></label>
      <label className="block text-xs font-bold text-[#c5bdce]">A little about you<textarea className={`${fieldClass} mt-2 min-h-24 resize-y`} maxLength={180} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} placeholder="A sentence, an interest, a mood…"/></label>
      <label className="block text-xs font-bold text-[#c5bdce]">Campus / school<input required className={`${fieldClass} mt-2`} maxLength={100} value={form.school} onChange={(e) => setForm({ ...form, school: e.target.value })} placeholder="Your campus"/></label>
      <button disabled={updateProfile.isPending} className="pill-button rounded-full bg-[#c7f36b] px-5 py-3 text-xs font-extrabold text-[#1b2011] disabled:opacity-50">{updateProfile.isPending ? "Saving…" : "Save my corner"}</button>
    </form>
      <form onSubmit={saveHandle} data-testid="form-handle-change" className="settings-section space-y-4 border-b border-white/[.07] px-5 py-6 sm:px-7">
        <h2 className="settings-section-title">Anonymous handle</h2>
        <p className="max-w-[620px] text-xs leading-5 text-[#898293]">Choose a short public tag that does not identify you. Use 3–24 lowercase letters, numbers, or underscores.</p>
        <label className="block max-w-[620px] text-xs font-bold text-[#c5bdce]" htmlFor="public-handle">
          Public handle
          <div className="mt-2 flex min-w-0 items-center rounded-[15px] border border-white/[.12] bg-[rgba(18,15,25,.76)] pl-4 focus-within:border-[#b69aff]/70 focus-within:ring-2 focus-within:ring-[#b69aff]/10">
            <span aria-hidden="true" className="text-sm text-[#a795c4]">@</span>
            <input id="public-handle" aria-label="New public handle" autoCapitalize="none" autoComplete="off" spellCheck="false"
              required minLength={3} maxLength={24} pattern="[a-zA-Z0-9_]{3,24}" value={handle}
              onChange={(event) => setHandle(event.target.value.replace(/^@/, "").slice(0, 24))}
              className="min-w-0 flex-1 bg-transparent px-2 py-3 text-sm text-[#f2edf7] outline-none"
              placeholder="your_handle" disabled={handleCoolingDown || changeHandle.isPending}/>
          </div>
        </label>
        <p className="max-w-[620px] text-xs leading-5 text-[#b7abc9]">
          Your new handle appears on your existing posts and replies. Your old profile URL will stop working, and an old handle cannot be claimed again. Handle changes are limited to once every 30 days; screenshots and copied posts are not changed.
        </p>
        {handleCoolingDown && <p className="text-xs text-[#898293]">You can change it again after {new Date(nextHandleChange).toLocaleDateString()}.</p>}
        {handleNotice && <p role={handleNoticeError ? "alert" : "status"} className={`text-xs ${handleNoticeError ? "text-[#ff9caa]" : "text-[#c7f36b]"}`}>{handleNotice}</p>}
        <button type="submit" disabled={handleCoolingDown || changeHandle.isPending || handle.trim().replace(/^@/, "").toLowerCase() === profile?.username}
          className="pill-button min-h-11 rounded-full border border-white/10 px-5 py-3 text-xs font-extrabold text-[#e3d9ed] disabled:opacity-40">
          {changeHandle.isPending ? "Changing…" : "Change my handle"}
        </button>
      </form>
      {(restrictionAppeal.isLoading || restrictionAppeal.error || restrictionAppeal.data?.restricted || restrictionAppeal.data?.appeal_id) && <section className="settings-section space-y-4 border-b border-white/[.07] px-5 py-6 sm:px-7" data-testid="account-restriction-status">
        <h2 className="settings-section-title">Account status & appeals</h2>
        {restrictionAppeal.isLoading && <p className="text-xs text-[#898293]">Checking your account status…</p>}
        {restrictionAppeal.error && <p role="alert" className="text-xs text-[#ff9caa]">Your account status could not be loaded. Refresh and try again.</p>}
        {restrictionAppeal.data?.restricted && <div className="rounded-2xl border border-[#ff9caa]/20 bg-[#ff9caa]/[.045] p-4">
          <p className="text-sm font-bold text-[#ffb8c0]">Your account has a participation restriction.</p>
          <p className="mt-2 text-xs leading-5 text-[#c9bfcc]">Reason: {restrictionAppeal.data.restriction_reason}</p>
          {restrictionAppeal.data.restriction_expires_at && <p className="mt-1 text-xs text-[#a79fad]">Scheduled to end {new Date(restrictionAppeal.data.restriction_expires_at).toLocaleString()}.</p>}
        </div>}
        {restrictionAppeal.data?.appeal_id && <div className="rounded-2xl border border-white/[.08] bg-white/[.025] p-4">
          <p className="text-sm font-bold text-[#e8e0ef]">
            {restrictionAppeal.data.appeal_status === "pending" ? "Your appeal is awaiting review."
              : restrictionAppeal.data.appeal_status === "accepted" ? "Your appeal was accepted."
                : restrictionAppeal.data.appeal_status === "declined" ? "Your appeal was declined."
                  : "This appeal no longer matches the active restriction."}
          </p>
          <p className="mt-2 text-xs leading-5 text-[#aaa1b2]">Submitted {restrictionAppeal.data.submitted_at ? new Date(restrictionAppeal.data.submitted_at).toLocaleString() : "recently"}.</p>
          {restrictionAppeal.data.decision_reason && <p className="mt-2 text-xs leading-5 text-[#c9bfcc]">Review note: {restrictionAppeal.data.decision_reason}</p>}
        </div>}
        {restrictionAppeal.data?.restricted && !restrictionAppeal.data?.appeal_id && <form onSubmit={submitAppeal} className="space-y-3">
          <label htmlFor="restriction-appeal" className="block text-xs font-bold text-[#c5bdce]">Tell the safety team why this restriction should be reviewed
            <textarea id="restriction-appeal" required minLength={10} maxLength={2000} value={appealDraft}
              onChange={(event) => setAppealDraft(event.target.value)}
              className={`${fieldClass} mt-2 min-h-28 resize-y`}
              placeholder="Share relevant context. Avoid including your real name, email, or other identifying details."/>
          </label>
          <p className="text-xs leading-5 text-[#898293]">This appeal is private to you and administrators. One appeal is allowed for each restriction. Sending it does not automatically remove the restriction.</p>
          {appealNotice && <p role={appealError ? "alert" : "status"} className={`text-xs ${appealError ? "text-[#ff9caa]" : "text-[#c7f36b]"}`}>{appealNotice}</p>}
          <button type="submit" disabled={submitRestrictionAppeal.isPending || appealDraft.trim().length < 10}
            className="pill-button min-h-11 rounded-full border border-white/10 px-5 py-3 text-xs font-extrabold text-[#e3d9ed] disabled:opacity-40">
            {submitRestrictionAppeal.isPending ? "Sending appeal…" : "Submit appeal"}
          </button>
        </form>}
      </section>}
     <form onSubmit={updatePass} className="settings-section space-y-3 border-b border-white/[.07] px-5 py-6 sm:px-7"><h2 className="settings-section-title flex items-center gap-2"><FiLock className="text-[#c9adff]"/>Password</h2><p className="text-xs leading-5 text-[#898293]">Choose a new password for your account.</p><PasswordInput autoComplete="new-password" minLength={8} required className={fieldClass} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" aria-label="New password"/><button disabled={!password || passwordPending} className="rounded-full border border-white/10 px-4 py-2.5 text-xs font-bold text-[#d5c9e7] disabled:opacity-40">{passwordPending ? "Updating…" : "Update password"}</button></form>
    <section className="settings-section space-y-3 border-b border-white/[.07] px-5 py-6 sm:px-7" data-testid="session-controls">
      <h2 className="settings-section-title">Sessions</h2>
      <p className="max-w-[620px] text-xs leading-5 text-[#898293]">Sign out on this device, or revoke other sessions while keeping this one open. Revoked access tokens may remain valid until they expire.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={logoutOtherSessions} disabled={signingOutOthers}
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/10 px-4 py-2.5 text-xs font-bold text-[#d5c9e7] hover:bg-white/[.06] disabled:opacity-50">
          <FiLogOut aria-hidden="true"/>{signingOutOthers ? "Revoking sessions…" : "Sign out other devices"}
        </button>
        <button type="button" onClick={logout} disabled={signingOut}
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#ff9caa]/20 px-4 py-2.5 text-xs font-bold text-[#ffabb7] hover:bg-[#ff9caa]/[.06] disabled:opacity-50">
          <FiLogOut aria-hidden="true"/>{signingOut ? "Signing out…" : "Sign out on this device"}
        </button>
      </div>
      {sessionNotice && <p role={sessionNoticeError ? "alert" : "status"} className={`text-xs ${sessionNoticeError ? "text-[#ff9caa]" : "text-[#c7f36b]"}`}>{sessionNotice}</p>}
    </section>
    <section className="settings-section space-y-3 border-b border-white/[.07] px-5 py-6 sm:px-7" data-testid="account-deletion">
      <h2 className="settings-section-title flex items-center gap-2 text-[#ffabb7]"><FiTrash2 aria-hidden="true"/>Delete account</h2>
      <p className="max-w-[620px] text-xs leading-5 text-[#b4aab7]">This permanently removes your student account, posts and replies you authored, follows, private conversations, stories, and uploaded media. Replies from other students on your posts will also disappear. Communities you created stay available, but your account and moderator access are removed; a community with no other moderator may need staff help. Screenshots or copied content cannot be recalled. Staff accounts must contact the RUNSecrets administrator so moderation records remain intact.</p>
      <p className="max-w-[620px] text-xs leading-5 text-[#898293]">For safety, sign in again immediately before deleting. Then type <strong className="text-[#ffabb7]">DELETE</strong> below. This cannot be undone.</p>
      <form onSubmit={removeAccount} className="max-w-[620px] space-y-3">
        <label htmlFor="delete-account-confirmation" className="block text-xs font-bold text-[#c5bdce]">Type DELETE to confirm
          <input id="delete-account-confirmation" autoComplete="off" autoCapitalize="characters" spellCheck="false"
            required value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)}
            className={`${fieldClass} mt-2 w-full`} placeholder="DELETE"/>
        </label>
        {deleteNotice && <p role="alert" className="text-xs leading-5 text-[#ff9caa]">{deleteNotice}</p>}
        <button type="submit" disabled={deleteAccount.isPending || deleteConfirmation !== "DELETE"}
          className="pill-button inline-flex min-h-11 items-center gap-2 rounded-full bg-[#ff9caa] px-5 py-3 text-xs font-extrabold text-[#35141a] disabled:opacity-40">
          <FiTrash2 aria-hidden="true"/>{deleteAccount.isPending ? "Deleting account…" : "Permanently delete my account"}
        </button>
      </form>
    </section>
  </>;
}

export function AccountDeletedPage() {
  const location = useLocation();
  if (location.state?.accountDeleted !== true) return <Navigate to="/" replace/>;
  return <main className="app-shell grid min-h-[100dvh] place-items-center px-5 py-12">
    <section className="w-full max-w-lg rounded-[28px] border border-white/[.08] bg-[#1b1723] p-6 text-center shadow-2xl sm:p-10" data-testid="account-deleted-confirmation">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#c7f36b]/10 text-[#c7f36b]"><FiCheck size={24}/></span>
      <h1 className="mt-5 font-display text-2xl font-extrabold tracking-[-.04em]">Account deleted</h1>
      <p className="mt-3 text-sm leading-6 text-[#aaa2b3]">Your RUNSecrets account and associated content have been removed. Public copies or screenshots shared by other people may still exist.</p>
      <Link to="/signup" className="mt-7 inline-flex min-h-11 items-center rounded-full bg-[#c7f36b] px-5 py-3 text-xs font-extrabold text-[#1b2011]">Create a new account</Link>
    </section>
  </main>;
}

export function SafetyPage() {
  return <><header className={pageTop}><div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-[15px] bg-[#c7f36b]/10 text-[#c7f36b]"><FiShield/></span><div><h1 className="font-display text-[21px] font-extrabold tracking-[-.055em]">The house rules</h1><p className="mt-1 text-xs text-[#898293]">A real space means looking out for each other.</p></div></div></header>
     <div className="safety-rules space-y-4 px-5 py-6 sm:px-7">
      <Rule n="01" title="Pseudonymous, not invisible">Handles keep your real name off your public profile. This isn’t a guarantee of absolute anonymity or encryption. Don’t post details that identify you or someone else.</Rule>
      <Rule n="02" title="Candid doesn’t mean cruel">No harassment, threats, hate, doxxing, or targeting someone for who they are. Critique ideas; don’t make people unsafe.</Rule>
      <Rule n="03" title="Pause before you post">Don’t share private photos, personal contact details, or another person’s story without consent. Content notes help, but they can’t undo a screenshot.</Rule>
      <Rule n="04" title="See something off? Report it.">Use the post’s options menu and choose “Report post.” Include a clear reason. Don’t amplify harmful material while flagging it.</Rule>
      <Rule n="05" title="Keep campus conversation human">Rumors can do real damage. Avoid presenting speculation about identifiable people as fact, and reach out to campus support if someone may be in danger.</Rule>
      <div className="warning-box rounded-[20px] p-4 text-xs leading-6 text-[#dfb6d2]">RUNSecrets makes room for honest conversation, not guaranteed secrecy. Be thoughtful about what you share, even behind a handle.</div>
      <Link to="/explore" className="inline-flex items-center gap-2 text-sm font-bold text-[#c9adff]">Back to the conversations <FiArrowUpRight/></Link>
    </div>
  </>;
}
function Rule({ n, title, children }) { return <article className="rounded-[20px] bg-[#1b1723] p-5"><div className="flex items-baseline gap-3"><span className="font-display text-xs font-extrabold tracking-widest text-[#c7f36b]">{n}</span><h2 className="font-display font-extrabold tracking-tight">{title}</h2></div><p className="mt-3 text-sm leading-6 text-[#aaa2b3]">{children}</p></article>; }

export function AuthPage({ kind }) {
  const actions = useAuthActions();
  const backend = useBackendStatus();
  const providers = useAuthProviders();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ email: "", password: "", school: "" });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [googlePending, setGooglePending] = useState(false);
  const signup = kind === "signup";
  const forgot = kind === "forgot";
  const reset = kind === "reset";
  const title = signup ? "Find your corner." : forgot ? "We’ll help you back in." : reset ? "New password, new day." : "Come on in.";
  const sub = signup ? "A handle, a campus, and whatever’s on your mind." : forgot ? "Drop your email and we’ll send a reset link." : reset ? "Make it something only you know." : "Your campus is still talking.";
  const submit = async (event) => {
    event.preventDefault(); setError(""); setNotice(""); setPending(true);
    try {
      if (signup) {
        const result = await actions.signUp(form.email, form.password, form.school);
        setNotice(result?.needsConfirmation ? "Check your inbox to confirm your account, then come back and log in." : "Your corner is ready. Head in and say hi.");
        if (!result?.needsConfirmation) navigate("/");
      } else if (forgot) {
        await actions.resetPassword(form.email); setNotice("If there’s an account for that email, a reset link is on its way.");
      } else if (reset) {
        await actions.updatePassword(form.password); setNotice("Password updated. You can log in now."); navigate("/login");
      } else { await actions.signIn(form.email, form.password); navigate(safeNextPath(params.get("next"))); }
    } catch (err) { setError(err?.message || "That didn’t work. Double-check and try again."); }
    finally { setPending(false); }
  };
  const signInWithGoogle = async () => {
    setError(""); setNotice(""); setGooglePending(true);
    try { await actions.signInWithGoogle(safeNextPath(params.get("next"))); }
    catch (err) { setError(err.message || "Google sign-in could not be started."); setGooglePending(false); }
  };
  return <div className="auth-page min-h-[100dvh] px-4 py-7 sm:px-8 sm:py-10">
    <div className="mx-auto w-full max-w-[1440px]"><Brand/>
      <ConnectionNotice/>
      <div className="auth-panel mt-8 grid overflow-hidden rounded-[30px] border border-white/[.06] lg:mt-12 lg:grid-cols-[1fr_.86fr]">
      <section className="relative hidden min-h-[610px] flex-col justify-between overflow-hidden p-12 lg:flex">
        <div className="absolute right-10 top-20 h-64 w-64 rounded-full border border-[#b69aff]/20"/><div className="absolute right-24 top-36 h-36 w-36 rounded-full border border-[#f09dd3]/20"/><div className="absolute right-[162px] top-[226px] h-4 w-4 rounded-full bg-[#c7f36b] shadow-[0_0_26px_rgba(199,243,107,.45)]"/>
        <div className="relative"><div className="inline-flex items-center gap-2 rounded-full bg-[#c7f36b]/10 px-3 py-2 text-[10px] font-bold uppercase tracking-[.15em] text-[#c7f36b]"><span className="h-1.5 w-1.5 rounded-full bg-[#c7f36b]"/>Campus after hours</div><h1 className="big-word mt-8 max-w-[500px] text-[72px]">Say<br/>the <span className="text-[#c9adff]">thing.</span></h1><p className="mt-7 max-w-sm text-[15px] leading-7 text-[#aaa1b5]">The passing thought. The awkward question. The “I thought it was just me” moment. There’s room for all of it.</p></div>
        <div className="relative flex items-center gap-3 text-xs text-[#9b92a6]"><FiShield className="text-[#c7f36b]"/> A handle in public. Your email stays private.</div>
      </section>
      <section className="auth-form-panel px-6 py-8 sm:px-10 sm:py-12 lg:px-12 lg:py-14">
        <div className="mx-auto max-w-[390px]">
          <div className="auth-mobile-brand mb-8 lg:hidden"><Brand compact/><p className="big-word mt-7 text-5xl">Say the <span className="text-[#c9adff]">thing.</span></p></div>
          <div className="auth-heading mb-7"><div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.17em] text-[#c7f36b]"><FiZap/> Your campus corner</div><h2 className="font-display text-3xl font-extrabold tracking-[-.06em]">{title}</h2><p className="mt-2 text-sm text-[#9e96a9]">{sub}</p></div>
          <form onSubmit={submit} className={`space-y-4 ${signup ? "auth-signup-form" : ""}`}>
            {!reset && <label className="block text-xs font-bold text-[#c4bdce]">Email<input className={`${fieldClass} mt-2`} type="email" required autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@campus.edu"/></label>}
            {signup && <label className="block text-xs font-bold text-[#c4bdce]">Campus or school <span className="font-normal text-[#777083]">optional</span><input className={`${fieldClass} mt-2`} maxLength={100} value={form.school} onChange={(e) => setForm({ ...form, school: e.target.value })} placeholder="Where do you study?"/></label>}
            {!forgot && <label className="block text-xs font-bold text-[#c4bdce]">{reset ? "New password" : "Password"}<PasswordInput className={`${fieldClass} mt-2`} required minLength={kind === "login" ? undefined : 8} autoComplete={signup || reset ? "new-password" : "current-password"} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder={kind === "login" ? "Your password" : "At least 8 characters"}/></label>}
            {!signup && !forgot && !reset && <div className="text-right"><Link to="/forgot-password" className="text-xs font-semibold text-[#c1a9ef] hover:text-white">Forgot password?</Link></div>}
            {error && <p role="alert" className="rounded-xl bg-[#ff9caa]/[.08] px-3 py-2.5 text-xs leading-5 text-[#ffabb7]">{error}</p>}
            {notice && <p role="status" className="rounded-xl bg-[#c7f36b]/[.08] px-3 py-2.5 text-xs leading-5 text-[#d5edaa]">{notice}</p>}
            <button data-auth-submit disabled={pending || googlePending || (signup && backend.status !== "ready")} className="pill-button flex w-full items-center justify-center gap-2 rounded-[16px] bg-[#c7f36b] px-5 py-3.5 text-sm font-extrabold text-[#1b2011] disabled:opacity-55">{pending ? "One sec…" : signup ? "Create my corner" : forgot ? "Send reset link" : reset ? "Set new password" : "Log in"}<FiArrowUpRight/></button>
          </form>
          {!forgot && !reset && <div className="auth-extra mt-5">
            <div className="mb-5 flex items-center gap-3 text-xs text-[#81798d]"><span className="h-px flex-1 bg-white/10"/>or<span className="h-px flex-1 bg-white/10"/></div>
            <button type="button" disabled={pending || googlePending || !providers.data?.google || backend.status !== "ready"} onClick={signInWithGoogle} className="flex min-h-12 w-full items-center justify-center gap-3 rounded-2xl border border-white/15 bg-white/[.04] px-4 py-3 text-sm font-bold hover:bg-white/[.08] disabled:cursor-not-allowed disabled:opacity-50"><FcGoogle size={21}/>{googlePending ? "Opening Google…" : "Continue with Google"}</button>
            {providers.error && <p role="alert" className="mt-2 text-xs text-[#ff9caa]">Sign-in options could not be loaded. <button type="button" onClick={() => providers.refetch()} className="underline">Try again</button></p>}
            {!providers.isLoading && !providers.error && !providers.data?.google && <p className="mt-2 text-xs leading-5 text-[#91899c]">Google sign-in needs to be enabled by the site owner. Email sign-in is available.</p>}
            {providers.data?.google && <p className="mt-2 text-xs leading-5 text-[#91899c]">Your Google name and photo will not become your public identity.</p>}
          </div>}
          <div className="auth-privacy my-6 flex items-center gap-3 text-[10px] text-[#716a7d]"><span className="h-px flex-1 bg-white/[.08]"/>PRIVATE BY DESIGN, NOT A PROMISE OF INVISIBILITY<span className="h-px flex-1 bg-white/[.08]"/></div>
          <p className="text-center text-sm text-[#9d95a7]">{signup ? "Already have a corner?" : "New around here?"} <Link to={signup ? "/login" : "/signup"} className="font-extrabold text-[#c9adff] hover:text-white">{signup ? "Log in" : "Make one"}</Link></p>
          <p className="mt-6 flex items-center justify-center gap-2 text-center text-[11px] leading-5 text-[#797285]"><FiLock className="shrink-0"/>Your email is for your account, not your public profile.</p>
        </div>
      </section>
    </div><div className="mt-5 flex justify-center"><Link to="/safety" className="flex items-center gap-2 text-xs text-[#827b8d] hover:text-[#c9adff]"><FiShield/>Get the vibe and the ground rules</Link></div></div>
  </div>;
}

export function WelcomePage() {
  const { profile } = useSession();
  const [mode, setMode] = useState("latest");
  return <><div className={pageTop}><div className="flex items-center justify-between gap-3"><div><div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-[#c7f36b]"><span className="h-1.5 w-1.5 rounded-full bg-[#c7f36b]"/>Campus after hours</div><h1 className="font-display text-2xl font-extrabold tracking-[-.06em] sm:text-[29px]">Say the thing.</h1><p className="mt-1 text-xs text-[#a39bac]">The unfiltered corner of campus life.</p></div>{profile ? <div className="flex items-center gap-2"><Link to={`/profile/${profile.username}`} aria-label="Open my public corner"><Avatar profile={profile} size="sm"/></Link><Link to="/settings" aria-label="Account settings" className="rounded-xl p-2.5 text-[#aaa2b4] hover:bg-white/[.06] hover:text-white"><FiSettings/></Link></div> : <span className="hidden rounded-full bg-[#b69aff]/10 px-3 py-2 text-[10px] font-bold text-[#cfbcf6] sm:inline">No real-name profile</span>}</div></div>
    {!profile && <section className="relative mx-4 mt-4 overflow-hidden rounded-[24px] bg-[#221b2d] p-5 sm:mx-6 sm:p-6"><div className="absolute -right-9 -top-8 h-40 w-40 rounded-full border border-[#c9adff]/15"/><div className="absolute right-8 top-10 h-16 w-16 rounded-full bg-[#f09dd3]/10 blur-xl"/><div className="relative"><div className="inline-flex items-center gap-2 rounded-full bg-[#c7f36b]/10 px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[.12em] text-[#d5f68f]"><FiZap/>No polish required</div><h2 className="font-display mt-4 max-w-md text-[25px] font-extrabold leading-[1.05] tracking-[-.055em] sm:text-[31px]">Your inside thought<br/>can come <span className="text-[#c9adff]">outside.</span></h2><p className="mt-3 max-w-sm text-sm leading-6 text-[#a9a0b2]">A real campus social space for candid thoughts, questions, and confessions. Show up as a handle, not a highlight reel.</p><div className="mt-5 flex flex-wrap gap-2"><Link to="/signup" className="pill-button rounded-full bg-[#c7f36b] px-5 py-3 text-xs font-extrabold text-[#1b2011]">Find your corner</Link><Link to="/login" className="pill-button rounded-full border border-white/10 px-5 py-3 text-xs font-bold text-[#d2c9dc] hover:bg-white/[.05]">I’m already in</Link></div><p className="mt-4 text-[10px] leading-4 text-[#81798d]">Pseudonymous public profiles; not a promise of absolute anonymity.</p></div></section>}
    <ConnectionNotice/>
    <div className="mt-5 flex items-center justify-between px-5 sm:px-6"><div><h2 className="font-display font-extrabold tracking-tight">What’s being said</h2><p className="mt-1 text-xs text-[#898293]">No fake chatter. Just the real feed.</p></div><div className="flex gap-1 rounded-full bg-white/[.04] p-1">{profile && <button onClick={() => setMode("following")} className={`rounded-full px-3 py-2 text-[10px] font-bold ${mode === "following" ? "bg-[#c9adff] text-[#251b31]" : "text-[#aaa2b4]"}`}>My orbit</button>}<button onClick={() => setMode("latest")} className={`rounded-full px-3 py-2 text-[10px] font-bold ${mode === "latest" ? "bg-[#c9adff] text-[#251b31]" : "text-[#aaa2b4]"}`}>Latest</button><button onClick={() => setMode("trending")} className={`rounded-full px-3 py-2 text-[10px] font-bold ${mode === "trending" ? "bg-[#c9adff] text-[#251b31]" : "text-[#aaa2b4]"}`}>Buzz</button></div></div>
    <Feed mode={mode} showHeader={false} showNotice={false}/>
  </>;
}
