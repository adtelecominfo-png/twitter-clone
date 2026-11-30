import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { FiArrowLeft, FiArrowUpRight, FiBell, FiCompass, FiLock, FiSearch, FiSettings, FiShield, FiUsers, FiZap } from "react-icons/fi";
import { useAuthActions, useCommunities, useCommunityMembership, useFeed, useFollow, useNotifications, usePeople, useProfile, useReadNotifications, useSession, useUpdateProfile } from "../../hooks/runsecrets";
import useBackendStatus from "../../hooks/useBackendStatus";
import Avatar from "../../components/runsecrets/Avatar";
import Brand from "../../components/runsecrets/Brand";
import Feed, { ConnectionNotice } from "../../components/runsecrets/Feed";
import Composer from "../../components/runsecrets/Composer";
import PostCard from "../../components/runsecrets/PostCard";
import PasswordInput from "../../components/common/PasswordInput";
import { safeNextPath } from "../../lib/auth-navigation";
import { useAuthProviders } from "../../hooks/runsecrets";
import { FcGoogle } from "react-icons/fc";

const pageTop = "sticky top-0 z-20 border-b border-white/[.07] bg-[#100e16]/90 px-5 py-4 backdrop-blur-xl sm:px-7";
const fieldClass = "field px-4 py-3 text-sm";

export function HomePage() {
  const [mode, setMode] = useState("latest");
  return <><div className={pageTop}><div className="flex items-center justify-between"><div><h1 className="font-display text-[21px] font-extrabold tracking-[-.055em]">The lounge</h1><p className="mt-1 text-xs text-[#898293]">Campus life, with the volume turned up.</p></div><span className="acid-chip rounded-full px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[.12em]">a little less polished</span></div>
    <div className="mt-4 flex gap-2"><button onClick={() => setMode("latest")} className={`rounded-full px-4 py-2 text-xs font-bold transition ${mode === "latest" ? "bg-[#c9adff] text-[#251b31]" : "bg-white/[.045] text-[#aaa2b4]"}`}>For everyone</button><button onClick={() => setMode("following")} className={`rounded-full px-4 py-2 text-xs font-bold transition ${mode === "following" ? "bg-[#c9adff] text-[#251b31]" : "bg-white/[.045] text-[#aaa2b4]"}`}>My orbit</button></div>
  </div><ConnectionNotice/><Composer/><Feed mode={mode}/></>;
}

export function FeedPage({ mode, title, subtitle, category }) {
  return <Feed mode={mode} category={category} showComposer={mode !== "bookmarks"} title={title} subtitle={subtitle}/>;
}

export function ExplorePage() {
  const [query, setQuery] = useState("");
  const { data: people, isLoading: peopleLoading, error: peopleError } = usePeople(query.trim());
  const { data: posts, isLoading: postsLoading, error: postsError } = useFeed({ search: query.trim() });
  const [tab, setTab] = useState("voices");
  const anyLoading = peopleLoading || postsLoading;
  return <><header className={pageTop}><h1 className="font-display text-[21px] font-extrabold tracking-[-.055em]">Find your people</h1><p className="mt-1 text-xs text-[#898293]">Good conversations start somewhere.</p>
    <label className="field mt-4 flex items-center gap-3 px-4 py-3"><FiSearch className="text-[#aa91d7]"/><input value={query} onChange={(e) => setQuery(e.target.value)} className="w-full bg-transparent text-sm outline-none placeholder:text-[#777083]" placeholder="Search thoughts or handles…" aria-label="Search posts and people"/>{query && <button onClick={() => setQuery("")} className="text-xs text-[#b9a5d9]">Clear</button>}</label>
    <div className="mt-4 flex gap-2"><button onClick={() => setTab("voices")} className={`rounded-full px-4 py-2 text-xs font-bold ${tab === "voices" ? "bg-[#c9adff] text-[#251b31]" : "bg-white/[.045] text-[#aaa2b4]"}`}>Voices</button><button onClick={() => setTab("thoughts")} className={`rounded-full px-4 py-2 text-xs font-bold ${tab === "thoughts" ? "bg-[#c9adff] text-[#251b31]" : "bg-white/[.045] text-[#aaa2b4]"}`}>Thoughts</button></div>
  </header>
  {!query.trim() && <div className="mx-5 my-5 rounded-[21px] bg-[#1c1825] p-5 sm:mx-6"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[.14em] text-[#c9adff]"><FiCompass/> Start wandering</div><p className="mt-2 text-sm text-[#a39bab]">Search a campus handle or a phrase that’s been living rent-free in your head.</p></div>}
  {anyLoading && <div className="animate-pulse space-y-4 p-6"><div className="h-14 rounded-2xl bg-white/[.06]"/><div className="h-14 rounded-2xl bg-white/[.06]"/></div>}
  {(peopleError || postsError) && <p role="alert" className="p-6 text-sm text-[#ff9caa]">Search isn’t feeling it right now. Please try again.</p>}
  {!anyLoading && !peopleError && !postsError && tab === "voices" && (people || []).map((person) => <PersonRow key={person.id} person={person}/>)}
  {!anyLoading && !peopleError && !postsError && tab === "thoughts" && (posts || []).map((post) => <PostCard key={post.id} post={post}/>)}
  {!anyLoading && !peopleError && !postsError && query.trim() && !(tab === "voices" ? people?.length : posts?.length) && <div className="px-7 py-16 text-center"><div className="font-display text-2xl font-extrabold tracking-[-.05em]">No signal on that one.</div><p className="mt-2 text-sm text-[#91899c]">Try a different phrase or handle.</p></div>}
  </>;
}

function PersonRow({ person }) {
  return <Link to={`/profile/${person.username}`} className="flex min-w-0 items-center gap-3 border-b border-white/[.06] px-5 py-4 transition hover:bg-white/[.025] sm:px-6"><Avatar profile={person}/><span className="min-w-0 flex-1"><b className="block truncate text-sm">{person.display_name || person.username}</b><small className="person-handle block break-all text-xs text-[#898293]">@{person.username}</small>{person.bio && <span className="mt-1 block truncate text-xs text-[#b5adbd]">{person.bio}</span>}</span><FiArrowUpRight className="shrink-0 text-[#a795c4]"/></Link>;
}

export function ProfilePage() {
  const { username } = useParams();
  const { profile: viewer } = useSession();
  const navigate = useNavigate();
  const { data: person, isLoading, error } = useProfile(username);
  const follow = useFollow();
  const [followMessage, setFollowMessage] = useState("");
  if (isLoading) return <ProfileSkeleton/>;
  if (error || !person) return <div className="p-8"><h1 className="font-display text-2xl font-extrabold">Can’t find that corner.</h1><p className="mt-2 text-sm text-[#91899c]">This handle may have moved, or isn’t here yet.</p><Link className="mt-5 inline-block text-sm font-bold text-[#c9adff]" to="/explore">Back to exploring →</Link></div>;
  const own = viewer?.id === person.id;
  return <><div className={pageTop}><Link to="/" className="mb-4 inline-flex min-h-11 items-center gap-2 text-xs font-semibold text-[#a19aaa]"><FiArrowLeft/> Back to the lounge</Link><div className="profile-header-row flex items-start justify-between gap-4"><div className="flex min-w-0 items-center gap-4"><Avatar profile={person} size="lg"/><div className="profile-identity"><h1 className="font-display text-xl font-extrabold tracking-[-.04em]">{person.display_name || person.username}</h1><p className="mt-1 text-sm text-[#8b8497]">@{person.username}</p></div></div>
    {!own && <button disabled={follow.isPending} onClick={async () => { if (!viewer) { navigate("/login"); return; } setFollowMessage(""); try { await follow.mutateAsync({ profileId: person.id, following: !person.is_following }); } catch (err) { setFollowMessage(err.message || "Could not update your orbit."); } }} className={`pill-button rounded-full px-4 py-2.5 text-xs font-extrabold ${person.is_following ? "border border-white/10 bg-white/[.05] text-[#d5cedd]" : "bg-[#c7f36b] text-[#1b2011]"}`}>{follow.isPending ? "One sec…" : person.is_following ? "In your orbit" : "Follow"}</button>}
  </div>
  <div className="mt-4 flex gap-5 text-xs text-[#a49cad]"><span><b className="text-[#f0eaf7]">{person.followers ?? 0}</b> in their orbit</span><span><b className="text-[#f0eaf7]">{person.following ?? 0}</b> following</span></div>
  {person.bio && <p className="mt-4 max-w-xl text-sm leading-6 text-[#d3ccd9]">{person.bio}</p>}
  {person.school && <p className="mt-2 text-xs text-[#938c9d]">{person.school}</p>}
  {followMessage && <p role="alert" className="mt-3 text-xs text-[#ff9caa]">{followMessage}</p>}
  {own && <Link to="/settings" className="mt-4 inline-flex items-center gap-2 rounded-full border border-white/10 px-4 py-2 text-xs font-bold text-[#d0c5df] hover:bg-white/[.05]"><FiSettings/>Edit my corner</Link>}
  <div className="mt-5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-[#c7f36b]"><span className="h-1.5 w-1.5 rounded-full bg-[#c7f36b]"/> Public corner · no email shown</div>
  </div><Feed mode="latest" authorId={person.id} title="Their thoughts" subtitle="The things they’ve put out there." showComposer={false}/></>;
}
function ProfileSkeleton() { return <div className="animate-pulse p-7"><div className="h-8 w-36 rounded bg-white/[.06]"/><div className="mt-7 h-20 rounded-2xl bg-white/[.06]"/><div className="mt-5 h-32 rounded-2xl bg-white/[.04]"/></div>; }

export function CommunitiesPage() {
  const { data: communities, isLoading, error, refetch } = useCommunities();
  const membership = useCommunityMembership();
  const { profile } = useSession();
  const navigate = useNavigate();
  const [membershipError, setMembershipError] = useState("");
  return <><header className={pageTop}><div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-[15px] bg-[#b69aff]/10 text-[#c9adff]"><FiUsers/></span><div><h1 className="font-display text-[21px] font-extrabold tracking-[-.055em]">Circles</h1><p className="mt-1 text-xs text-[#898293]">Tiny corners for very specific things.</p></div></div></header>
    {isLoading && <div className="animate-pulse space-y-4 p-6">{[0,1,2].map((n) => <div key={n} className="h-28 rounded-[20px] bg-white/[.05]"/>)}</div>}
    {error && <div className="p-7 text-sm text-[#ff9caa]">Circles didn’t load. <button onClick={() => refetch()} className="font-bold underline">Try again</button></div>}
    {!isLoading && !error && !communities?.length && <div className="px-7 py-16 text-center"><FiUsers className="mx-auto text-3xl text-[#b69aff]"/><h2 className="font-display mt-4 text-xl font-extrabold">No circles yet.</h2><p className="mt-2 text-sm text-[#91899c]">The best ones start with a shared “wait, you too?”</p></div>}
    {membershipError && <p role="alert" className="px-6 pt-4 text-xs text-[#ff9caa]">{membershipError}</p>}
    {(communities || []).map((item, i) => <article key={item.id} className="border-b border-white/[.06] px-5 py-5 sm:px-6"><div className="flex items-start gap-3"><span className={`grid h-12 w-12 shrink-0 place-items-center rounded-[17px] text-lg font-extrabold ${i % 2 ? "bg-[#f09dd3]/10 text-[#f0a9d5]" : "bg-[#b69aff]/10 text-[#c7b2f0]"}`}>{item.name?.slice(0,1)?.toUpperCase()}</span><div className="min-w-0 flex-1"><h2 className="font-display font-extrabold tracking-tight">{item.name}</h2><p className="mt-1 text-xs text-[#8f879a]">{item.member_count || 0} around this circle</p><p className="mt-3 text-sm leading-6 text-[#b9b1c2]">{item.description}</p><button disabled={membership.isPending} onClick={async () => { if (!profile) { navigate("/login"); return; } setMembershipError(""); try { await membership.mutateAsync({ communityId: item.id, join: !item.is_member }); } catch (err) { setMembershipError(err.message || "Could not update this circle."); } }} className={`pill-button mt-4 rounded-full px-4 py-2 text-xs font-extrabold ${item.is_member ? "border border-white/10 bg-white/[.04] text-[#c9c1d1]" : "bg-[#c7f36b] text-[#1b2011]"}`}>{membership.isPending ? "One sec…" : item.is_member ? "You’re in" : "Join the circle"}</button></div></div></article>)}
  </>;
}

export function NotificationsPage() {
  const { data: notifications, isLoading, error, refetch } = useNotifications();
  const readAll = useReadNotifications();
  const markedRef = useRef(false);
  const markRead = readAll.mutateAsync;
  useEffect(() => { if (!markedRef.current && notifications?.some((item) => !item.read)) { markedRef.current = true; markRead().catch(() => { markedRef.current = false; }); } }, [notifications, markRead]);
  return <><header className={pageTop}><div className="flex items-center justify-between"><div><h1 className="font-display text-[21px] font-extrabold tracking-[-.055em]">Your pings</h1><p className="mt-1 text-xs text-[#898293]">The little signs you’re not talking to a void.</p></div><FiBell className="text-[#c9adff]"/></div></header>
    {isLoading && <div className="animate-pulse space-y-4 p-6">{[0,1,2].map((n) => <div key={n} className="h-16 rounded-2xl bg-white/[.05]"/>)}</div>}
    {error && <div className="p-7 text-sm text-[#ff9caa]">Pings aren’t loading. <button onClick={() => refetch()} className="font-bold underline">Try again</button></div>}
    {!isLoading && !error && !notifications?.length && <div className="px-7 py-16 text-center"><span className="mx-auto grid h-14 w-14 place-items-center rounded-[20px] bg-[#b69aff]/10 text-[#c9adff]"><FiBell size={22}/></span><h2 className="font-display mt-5 text-xl font-extrabold">All caught up-ish.</h2><p className="mt-2 text-sm text-[#91899c]">When someone interacts with your corner, you’ll see it here.</p></div>}
    {(notifications || []).map((item) => <Link key={item.id} to={item.post_id ? `/post/${item.post_id}` : item.actor?.username ? `/profile/${item.actor.username}` : "/"} className={`flex min-w-0 items-center gap-3 border-b border-white/[.06] px-5 py-4 hover:bg-white/[.025] sm:px-6 ${item.read ? "" : "bg-[#b69aff]/[.035]"}`}><Avatar profile={item.actor} size="sm"/><p className="min-w-0 flex-1 break-words text-sm leading-6"><b className="break-all">{item.actor?.display_name || item.actor?.username || "Someone"}</b> {notificationText(item.kind)}</p><small className="shrink-0 text-[10px] text-[#81798d]">{new Date(item.created_at).toLocaleDateString()}</small>{!item.read && <span aria-label="Unread" className="h-2 w-2 shrink-0 rounded-full bg-[#c7f36b]"/>}</Link>)}
  </>;
}
function notificationText(kind) { return ({ like: "liked one of your thoughts.", comment: "left you a reply.", follow: "found your corner.", repost: "passed your thought along." })[kind] || "stopped by your corner."; }

export function SettingsPage() {
  const { profile, refresh, signOut } = useSession();
  const updateProfile = useUpdateProfile();
  const auth = useAuthActions();
  const navigate = useNavigate();
  const [form, setForm] = useState({ display_name: profile?.display_name || "", bio: profile?.bio || "", school: profile?.school || "" });
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeError, setNoticeError] = useState(false);
  const [passwordPending, setPasswordPending] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  useEffect(() => { setForm({ display_name: profile?.display_name || "", bio: profile?.bio || "", school: profile?.school || "" }); }, [profile]);
  const save = async (event) => { event.preventDefault(); setNotice(""); setNoticeError(false); try { await updateProfile.mutateAsync(form); await refresh(); setNotice("Your corner is updated."); } catch (error) { setNoticeError(true); setNotice(error.message || "Could not save your profile."); } };
  const updatePass = async (event) => { event.preventDefault(); setNotice(""); setNoticeError(false); setPasswordPending(true); try { await auth.updatePassword(password); setPassword(""); setNotice("Password updated."); } catch (error) { setNoticeError(true); setNotice(error.message || "Could not update password."); } finally { setPasswordPending(false); } };
  const logout = async () => { setSigningOut(true); try { await signOut(); navigate("/"); } catch { setNoticeError(true); setNotice("Could not sign out right now."); setSigningOut(false); } };
  return <><header className={pageTop}><h1 className="font-display text-[21px] font-extrabold tracking-[-.055em]">Your settings</h1><p className="mt-1 text-xs text-[#898293]">Make your corner feel like yours.</p></header>
    <form onSubmit={save} className="space-y-4 border-b border-white/[.07] px-5 py-6 sm:px-7"><div className="settings-identity flex gap-3"><Avatar profile={profile}/><div className="settings-identity-copy"><p className="settings-identity-handle text-sm font-bold">{profile?.username ? `@${profile.username}` : "Your handle"}</p><p className="mt-1 text-xs leading-5 text-[#898293]">Your public handle stays separate from your email.</p></div></div>
      <label className="block text-xs font-bold text-[#c5bdce]">Display name<input required className={`${fieldClass} mt-2`} maxLength={40} value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} placeholder="What should people call you?"/></label>
      <label className="block text-xs font-bold text-[#c5bdce]">A little about you<textarea className={`${fieldClass} mt-2 min-h-24 resize-y`} maxLength={180} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} placeholder="A sentence, an interest, a mood…"/></label>
      <label className="block text-xs font-bold text-[#c5bdce]">Campus / school<input required className={`${fieldClass} mt-2`} maxLength={100} value={form.school} onChange={(e) => setForm({ ...form, school: e.target.value })} placeholder="Your campus"/></label>
      <button disabled={updateProfile.isPending} className="pill-button rounded-full bg-[#c7f36b] px-5 py-3 text-xs font-extrabold text-[#1b2011] disabled:opacity-50">{updateProfile.isPending ? "Saving…" : "Save my corner"}</button>
    </form>
    <form onSubmit={updatePass} className="space-y-3 border-b border-white/[.07] px-5 py-6 sm:px-7"><h2 className="flex items-center gap-2 font-display font-extrabold"><FiLock className="text-[#c9adff]"/> Password check-in</h2><p className="text-xs leading-5 text-[#898293]">Choose a new password for your account.</p><PasswordInput autoComplete="new-password" minLength={8} required className={fieldClass} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" aria-label="New password"/><button disabled={!password || passwordPending} className="rounded-full border border-white/10 px-4 py-2.5 text-xs font-bold text-[#d5c9e7] disabled:opacity-40">{passwordPending ? "Updating…" : "Update password"}</button></form>
    <div className="px-5 py-6 sm:px-7"><p aria-live="polite" className={`mb-4 text-xs ${noticeError ? "text-[#ff9caa]" : "text-[#c7f36b]"}`}>{notice}</p><button onClick={logout} disabled={signingOut} className="rounded-full border border-[#ff9caa]/20 px-4 py-2.5 text-xs font-bold text-[#ffabb7] hover:bg-[#ff9caa]/[.06] disabled:opacity-50">{signingOut ? "Signing out…" : "Sign out"}</button></div>
  </>;
}

export function SafetyPage() {
  return <><header className={pageTop}><div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-[15px] bg-[#c7f36b]/10 text-[#c7f36b]"><FiShield/></span><div><h1 className="font-display text-[21px] font-extrabold tracking-[-.055em]">The house rules</h1><p className="mt-1 text-xs text-[#898293]">A real space means looking out for each other.</p></div></div></header>
    <div className="space-y-4 px-5 py-6 sm:px-7">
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
    <div className="mx-auto max-w-[1080px]"><Brand/>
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
    <Feed mode={mode} showHeader={false} showNotice={false} showComposer={Boolean(profile)}/>
  </>;
}
