import { useEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { FiHome, FiCompass, FiTrendingUp, FiZap, FiUsers, FiBookmark, FiBell, FiUser, FiSettings, FiShield, FiPlus, FiRefreshCw, FiMoreHorizontal, FiMessageCircle } from "react-icons/fi";
import { useCommunityBySlug, useSession } from "../../hooks/runsecrets";
import Brand from "./Brand";
import Avatar from "./Avatar";
import ComposeDialog from "./ComposeDialog";

const links = [
  { to: "/", label: "Home", icon: FiHome, end: true },
  { to: "/explore", label: "Explore", icon: FiCompass },
  { to: "/trending", label: "Trending", icon: FiTrendingUp },
  { to: "/confessions", label: "Confessions", icon: FiZap },
  { to: "/communities", label: "Communities", icon: FiUsers },
  { to: "/bookmarks", label: "Bookmarks", icon: FiBookmark, private: true },
  { to: "/notifications", label: "Notifications", icon: FiBell, private: true },
  { to: "/messages", label: "Messages", icon: FiMessageCircle, private: true },
];

function NavItems({ mobile = false }) {
  const { profile } = useSession();
  const items = mobile ? [
    links[0], links[1],
    links[6],
    { to: profile ? `/profile/${profile.username}` : "/login", label: "Profile", icon: FiUser },
  ] : links;
  return <nav aria-label={mobile ? "Mobile navigation" : "Main navigation"} className={mobile ? "mobile-links" : "side-links"}>
    {items.map(({ to, label, icon: Icon, end, private: needsAccount }) => (
      <NavLink key={to} to={to} end={end} aria-label={label} className={({ isActive }) => `nav-chip ${isActive ? "active" : ""} ${needsAccount && !profile ? "opacity-75" : ""}`}>
        <Icon size={mobile ? 19 : 20} strokeWidth={1.9} />
        {!mobile && <span>{label}</span>}
      </NavLink>
    ))}
    {!mobile && profile && <NavLink to={`/profile/${profile.username}`} aria-label="Profile" className={({ isActive }) => `nav-chip ${isActive ? "active" : ""}`}><FiUser size={20}/><span>Profile</span></NavLink>}
  </nav>;
}

function SideNotes() {
  return <aside className="right-rail">
    <div className="campus-note relative overflow-hidden rounded-[24px] p-5">
      <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-[#b69aff]/10 blur-2xl" />
      <div className="relative flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#c7f36b] shadow-[0_0_14px_rgba(199,243,107,.55)]"/><span className="text-[10px] font-bold uppercase tracking-[.19em] text-[#c7f36b]">Your corner of campus</span></div>
      <h2 className="font-display mt-4 text-[24px] font-extrabold leading-[1.02] tracking-[-.06em]">Your campus.<br/>Your voice.</h2>
      <p className="mt-3 text-sm leading-6 text-[#a49caf]">A place for half-formed questions, quick observations, and thoughts you’d rather share under a pseudonym.</p>
      <div className="mt-4 flex flex-wrap gap-2"><span className="rounded-full bg-[#b69aff]/10 px-3 py-1.5 text-[10px] text-[#d4c2ff]">pseudonymous by default</span><span className="rounded-full bg-[#f09dd3]/10 px-3 py-1.5 text-[10px] text-[#f3b9df]">keep it kind</span></div>
      <div className="absolute bottom-4 right-5 font-display text-[68px] font-extrabold leading-none text-white/[.035]">RS</div>
    </div>
    <div className="mt-4 rounded-[22px] border border-white/[.055] bg-white/[.015] px-5 py-4">
      <div className="flex items-center gap-2 text-sm font-bold"><FiShield className="text-[#c7f36b]"/> A quick reminder</div>
      <p className="mt-2 text-xs leading-5 text-[#827b8d]">Pseudonyms make posting feel lighter, but they are not a promise of absolute anonymity. Keep personal details personal.</p>
      <Link to="/safety" className="mt-3 inline-block text-xs font-bold text-[#c9adff] hover:text-white">Read the house rules →</Link>
    </div>
    <footer className="mt-6 px-2 text-[11px] leading-5 text-[#625c6b]">Made for campus conversations.<br/>Take care of each other out there.</footer>
  </aside>;
}

function ProfileRecovery({ error, refresh, signOut }) {
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const navigate = useNavigate();
  const retry = async () => {
    setBusy("retry");
    setMessage("");
    try { await refresh(); }
    catch { setMessage("Still not loading. Check your connection and try again."); }
    finally { setBusy(""); }
  };
  const logout = async () => {
    setBusy("logout");
    setMessage("");
    try { await signOut(); navigate("/login"); }
    catch { setMessage("Could not sign out. Please try again."); setBusy(""); }
  };
  return <main className="profile-recovery">
    <Brand/>
    <section className="recovery-card">
      <span className="recovery-stamp"><FiRefreshCw size={20}/></span>
      <p className="mt-6 text-[10px] font-extrabold uppercase tracking-[.18em] text-[#c7f36b]">Account check-in</p>
      <h1 className="font-display mt-2 text-3xl font-extrabold tracking-[-.06em]">Your corner didn’t load.</h1>
      <p className="mt-3 text-sm leading-6 text-[#aaa2b3]">You’re signed in, but we couldn’t fetch your public profile. Try again or sign out; we won’t send you in circles.</p>
      {error && <p className="mt-3 text-xs text-[#81798d]">A connection hiccup is keeping your profile out of reach.</p>}
      {message && <p role="alert" className="mt-4 text-xs text-[#ff9caa]">{message}</p>}
      <div className="mt-6 flex flex-wrap gap-2"><button disabled={Boolean(busy)} onClick={retry} className="pill-button inline-flex items-center gap-2 rounded-full bg-[#c7f36b] px-5 py-3 text-xs font-extrabold text-[#1b2011] disabled:opacity-50"><FiRefreshCw/>{busy === "retry" ? "Checking…" : "Try again"}</button><button disabled={Boolean(busy)} onClick={logout} className="rounded-full border border-white/10 px-5 py-3 text-xs font-bold text-[#d0c8d8] hover:bg-white/[.05] disabled:opacity-50">{busy === "logout" ? "Signing out…" : "Sign out"}</button></div>
    </section>
  </main>;
}

export default function Shell({ children }) {
  const { user, profile, error, refresh, signOut } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [composeOpen, setComposeOpen] = useState(false);
  const [quotePost, setQuotePost] = useState(null);
  const isPrivateThread = /^\/messages\/[^/]+\/?$/.test(location.pathname);
  const communitySlug = location.pathname.match(/^\/communities\/([^/]+)\/?$/)?.[1];
  const activeCommunity = useCommunityBySlug(communitySlug);
  const nextPath = `${location.pathname}${location.search}${location.hash}`;
  useEffect(() => {
    const quotedPost = location.state?.composeQuote;
    if (!quotedPost) return;
    if (profile) {
      setQuotePost(quotedPost);
      setComposeOpen(true);
    }
    navigate(location.pathname, { replace: true, state: null });
  }, [location.key, location.pathname, location.state, navigate, profile]);
  const closeComposer = () => { setComposeOpen(false); setQuotePost(null); };
  if (user && !profile && error) return <div className="app-shell"><div className="noise" aria-hidden="true"/><ProfileRecovery error={error} refresh={refresh} signOut={signOut}/></div>;
  return <div className="app-shell">
    <div className="noise" aria-hidden="true"/>
    <header className="brandbar">
      <div className="brandbar-inner">
        <Brand/>
        <div className="brandbar-actions">
          {profile ? <>
            <Link to={`/profile/${profile.username}`} aria-label="Open my public corner"><Avatar profile={profile} size="sm"/></Link>
            <Link to="/settings" aria-label="Account settings" className="icon-link"><FiSettings/></Link>
          </> : <>
            <Link to="/login" className="quiet-link">Log in</Link>
            <Link to="/signup" className="pill-button join-link">Get in here <FiPlus size={15}/></Link>
          </>}
        </div>
      </div>
    </header>
    <div className="shell-layout">
      <aside className="left-sidebar" aria-label="RUNSecrets navigation">
        <div className="sidebar-brand"><Brand/></div>
        <NavItems/>
        <div className="sidebar-footer">
          {profile && <Link to={`/profile/${profile.username}`} className="sidebar-account"><Avatar profile={profile} size="sm"/><span><strong>{profile.display_name || profile.username}</strong><small>@{profile.username}</small></span></Link>}
          <div className="sidebar-utility">
            <NavLink to="/safety" aria-label="Safety" className={({ isActive }) => `nav-chip ${isActive ? "active" : ""}`}><FiShield size={18}/><span>Safety</span></NavLink>
            <NavLink to="/settings" aria-label="Settings" className={({ isActive }) => `nav-chip ${isActive ? "active" : ""}`}><FiSettings size={18}/><span>Settings</span></NavLink>
          </div>
          {!profile && <div className="sidebar-guest"><Link to="/login" className="quiet-link">Log in</Link><Link to="/signup" className="pill-button join-link">Sign up</Link></div>}
        </div>
      </aside>
      <div className="shell-content">
        <div className="conversation-layout">
          <main className="feed-frame">{children}</main>
          <SideNotes/>
        </div>
      </div>
    </div>
    <nav className="mobile-nav" aria-label="Mobile navigation">
      <NavItems mobile/>
      <details className="mobile-more">
        <summary aria-label="More destinations"><FiMoreHorizontal size={20}/><span>More</span></summary>
        <div className="more-menu">
          <p>More spaces</p>
          <NavLink to="/trending" className={({ isActive }) => isActive ? "active" : ""} onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}><FiTrendingUp/>Trending</NavLink>
          <NavLink to="/confessions" className={({ isActive }) => isActive ? "active" : ""} onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}><FiZap/>Confessions</NavLink>
          <NavLink to="/communities" className={({ isActive }) => isActive ? "active" : ""} onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}><FiUsers/>Communities</NavLink>
          <NavLink to="/bookmarks" className={({ isActive }) => isActive ? "active" : ""} onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}><FiBookmark/>Bookmarks</NavLink>
          <NavLink to="/messages" className={({ isActive }) => isActive ? "active" : ""} onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}><FiMessageCircle/>Messages</NavLink>
          <NavLink to="/safety" className={({ isActive }) => isActive ? "active" : ""} onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}><FiShield/>Safety</NavLink>
          <NavLink to="/settings" className={({ isActive }) => isActive ? "active" : ""} onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}><FiSettings/>Settings</NavLink>
           {!profile && <NavLink to="/login" onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}>Log in</NavLink>}
           {!profile && <NavLink to="/signup" onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}>Sign up</NavLink>}
           <div className="more-brand"><Brand compact/></div>
        </div>
      </details>
    </nav>
    {!isPrivateThread && <button type="button" className="floating-compose" aria-label="Create post" onClick={() => {
      if (!profile) {
        navigate(`/login?next=${encodeURIComponent(nextPath)}`);
        return;
      }
      setQuotePost(null);
      setComposeOpen(true);
    }}><FiPlus aria-hidden="true" size={25}/></button>}
    {profile && <ComposeDialog
      open={composeOpen}
      quotePost={quotePost}
      communityId={activeCommunity.data?.is_member ? activeCommunity.data.id : null}
      communityName={activeCommunity.data?.is_member ? activeCommunity.data.name : null}
      communityVisibility={activeCommunity.data?.visibility || "public"}
      onClose={closeComposer}
    />}
  </div>;
}
