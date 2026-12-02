import { useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAccountPreferences, useSession } from "./hooks/runsecrets";
import Shell from "./components/runsecrets/Shell";
import PostPage from "./pages/runsecrets/PostPage";
import MessagesPage from "./pages/runsecrets/MessagesPage";
import HomePage from "./pages/home/HomePage";
import AuthCallback from "./pages/runsecrets/AuthCallback";
import {
  AuthPage,
  AccountDeletedPage,
  CommunityPage,
  CommunitiesPage,
  ExplorePage,
  FeedPage,
  NotificationsPage,
  ProfilePage,
  SafetyPage,
  SettingsPage,
} from "./pages/runsecrets/Pages";
import {
  AccessibilitySettingsPage,
  NotificationSettingsPage,
  PrivacySettingsPage,
  SchoolVerificationPage,
} from "./pages/settings/SettingsPreferences";

function LoadingScreen() {
  return <div className="app-shell grid min-h-[100dvh] place-items-center px-6"><div className="w-full max-w-sm animate-pulse"><div className="mx-auto h-12 w-12 rounded-[17px] bg-[#b69aff]/15"/><div className="mx-auto mt-5 h-4 w-36 rounded-full bg-white/[.08]"/><div className="mx-auto mt-3 h-3 w-52 rounded-full bg-white/[.05]"/><div className="mt-10 h-24 rounded-[22px] bg-white/[.04]"/></div></div>;
}

function NeedAccount({ children }) {
  const { profile, loading } = useSession();
  const location = useLocation();
  if (loading) return <LoadingScreen/>;
  if (!profile) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace/>;
  return children;
}

function ShellRoute({ children, privatePage = false }) {
  const body = privatePage ? <NeedAccount>{children}</NeedAccount> : children;
  return <Shell>{body}</Shell>;
}

function App() {
  const { loading } = useSession();
  const { data: preferences } = useAccountPreferences();
  useEffect(() => {
    if (preferences) document.documentElement.dataset.reduceMotion = String(preferences.reduce_motion);
    else delete document.documentElement.dataset.reduceMotion;
    return () => { delete document.documentElement.dataset.reduceMotion; };
  }, [preferences?.reduce_motion]);
  if (loading) return <LoadingScreen/>;
  return <Routes>
    <Route path="/login" element={<AuthPage kind="login"/>}/>
    <Route path="/signup" element={<AuthPage kind="signup"/>}/>
    <Route path="/forgot-password" element={<AuthPage kind="forgot"/>}/>
    <Route path="/reset-password" element={<AuthPage kind="reset"/>}/>
    <Route path="/auth/callback" element={<AuthCallback/>}/>
    <Route path="/account-deleted" element={<AccountDeletedPage/>}/>

    <Route path="/" element={<ShellRoute><HomePage/></ShellRoute>}/>
    <Route path="/explore" element={<ShellRoute><ExplorePage/></ShellRoute>}/>
    <Route path="/post/:postId" element={<ShellRoute><PostPage/></ShellRoute>}/>
    <Route path="/trending" element={<ShellRoute><FeedPage mode="trending" title="Campus buzz" subtitle="The conversations picking up around campus."/></ShellRoute>}/>
    <Route path="/confessions" element={<ShellRoute><FeedPage mode="latest" category="confession" title="Confession booth" subtitle="Unfiltered, with care."/></ShellRoute>}/>
    <Route path="/communities" element={<ShellRoute><CommunitiesPage/></ShellRoute>}/>
    <Route path="/communities/:slug" element={<ShellRoute><CommunityPage/></ShellRoute>}/>
    <Route path="/messages" element={<ShellRoute privatePage><MessagesPage/></ShellRoute>}/>
    <Route path="/messages/:conversationId" element={<ShellRoute privatePage><MessagesPage/></ShellRoute>}/>
    <Route path="/bookmarks" element={<ShellRoute privatePage><FeedPage mode="bookmarks" title="Tucked away" subtitle="Thoughts you saved for later."/></ShellRoute>}/>
    <Route path="/notifications" element={<ShellRoute privatePage><NotificationsPage/></ShellRoute>}/>
    <Route path="/profile/:username" element={<ShellRoute><ProfilePage/></ShellRoute>}/>
    <Route path="/settings" element={<ShellRoute privatePage><SettingsPage/></ShellRoute>}/>
    <Route path="/settings/privacy" element={<ShellRoute privatePage><PrivacySettingsPage/></ShellRoute>}/>
    <Route path="/settings/notifications" element={<ShellRoute privatePage><NotificationSettingsPage/></ShellRoute>}/>
    <Route path="/settings/accessibility" element={<ShellRoute privatePage><AccessibilitySettingsPage/></ShellRoute>}/>
    <Route path="/settings/verification" element={<ShellRoute privatePage><SchoolVerificationPage/></ShellRoute>}/>
    <Route path="/safety" element={<ShellRoute><SafetyPage/></ShellRoute>}/>
    <Route path="*" element={<Navigate to="/" replace/>}/>
  </Routes>;
}

export default App;
