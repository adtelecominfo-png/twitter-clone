import { useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { FiHome, FiCompass, FiTrendingUp, FiZap, FiUsers, FiBookmark, FiBell, FiUser, FiSettings, FiShield, FiPlus, FiRefreshCw } from "react-icons/fi";
import { useSession } from "../../hooks/runsecrets";
import Brand from "./Brand";
import Avatar from "./Avatar";

const links = [
  { to: "/", label: "The lounge", icon: FiHome, end: true },
  { to: "/explore", label: "Explore", icon: FiCompass },
  { to: "/trending", label: "Campus buzz", icon: FiTrendingUp },
  { to: "/confessions", label: "Confessions", icon: FiZap },
  { to: "/communities", label: "Circles", icon: FiUsers },
  { to: "/bookmarks", label: "Saved", icon: FiBookmark, private: true },
  { to: "/notifications", label: "Pings", icon: FiBell, private: true },
];

function NavItems({ mobile = false }) {
  const { profile } = useSession();
  const items = mobile ? [
    links[0], links[1],
    { to: profile ? "/#post-composer" : "/signup", label: "Create", icon: FiPlus },
    links[6],
    { to: profile ? `/profile/${profile.username}` : "/login", label: "Profile", icon: FiUser },
  ] : links;
  return <nav aria-label={mobile ? "Mobile navigation" : "Main navigation"} className={mobile ? "mobile-links" : "topnav"}>
    {items.map(({ to, label, icon: Icon, end, private: needsAccount }) => (
      <NavLink key={to} to={to} end={end} aria-label={label} className={({ isActive }) => `nav-chip ${isActive ? "active" : ""} ${needsAccount && !profile ? "opacity-75" : ""}`}>
        <Icon size={mobile ? 19 : 15} strokeWidth={1.9} />
        {!mobile && <span>{label}</span>}
      </NavLink>
    ))}
    {!mobile && profile && <NavLink to={`/profile/${profile.username}`} aria-label="My corner" className={({ isActive }) => `nav-chip ${isActive ? "active" : ""}`}><FiUser size={15}/><span>My corner</span></NavLink>}
  </nav>;
}

function SideNotes() {
  return <aside className="right-rail">
    <div className="campus-note relative overflow-hidden rounded-[26px] p-6">
      <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-[#b69aff]/10 blur-2xl" />
      <div className="relative flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#c7f36b] shadow-[0_0_14px_rgba(199,243,107,.55)]"/><span className="text-[10px] font-bold uppercase tracking-[.19em] text-[#c7f36b]">Your corner of campus</span></div>
      <h2 className="font-display mt-5 text-[27px] font-extrabold leading-[1.02] tracking-[-.06em]">Say it like<br/>you mean it.</h2>
      <p className="mt-3 text-sm leading-6 text-[#a49caf]">The unfiltered bits, the half-formed thoughts, and the “is it just me?” moments.</p>
      <div className="mt-5 flex flex-wrap gap-2"><span className="rounded-full bg-[#b69aff]/10 px-3 py-1.5 text-[10px] text-[#d4c2ff]">no public real names</span><span className="rounded-full bg-[#f09dd3]/10 px-3 py-1.5 text-[10px] text-[#f3b9df]">keep it kind-ish</span></div>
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
  if (user && !profile && error) return <div className="app-shell"><div className="noise" aria-hidden="true"/><ProfileRecovery error={error} refresh={refresh} signOut={signOut}/></div>;
  return <div className="app-shell">
    <div className="noise" aria-hidden="true"/>
    <header className="brandbar">
      <div className="brandbar-inner">
        <Brand/>
        <NavItems/>
        <div className="brandbar-actions">
          {profile ? <>
            <Link to="/#post-composer" aria-label="Write a thought" className="pill-button compose-link"><FiPlus size={16}/><span>Drop a thought</span></Link>
            <Link to={`/profile/${profile.username}`} aria-label="Open my public corner"><Avatar profile={profile} size="sm"/></Link>
            <Link to="/settings" aria-label="Account settings" className="icon-link"><FiSettings/></Link>
          </> : <>
            <Link to="/login" className="quiet-link">Log in</Link>
            <Link to="/signup" className="pill-button join-link">Get in here <FiPlus size={15}/></Link>
          </>}
        </div>
      </div>
    </header>
    <nav aria-label="More campus spaces" className="mobile-shortcuts">
      {[links[2], links[3], links[4], links[5]].map(({ to, label }) => <NavLink key={to} to={to} className={({ isActive }) => `nav-chip ${isActive ? "active" : ""}`}>{label}</NavLink>)}
    </nav>
    <div className="conversation-layout">
      <main className="feed-frame">{children}</main>
      <SideNotes/>
    </div>
    <div className="mobile-nav"><NavItems mobile/></div>
  </div>;
}
