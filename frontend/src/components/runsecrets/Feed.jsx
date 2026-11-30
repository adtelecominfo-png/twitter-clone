import { useFeed } from "../../hooks/runsecrets";
import useBackendStatus from "../../hooks/useBackendStatus";
import PostCard from "./PostCard";
import Composer from "./Composer";
import { FiRefreshCw, FiMessageSquare } from "react-icons/fi";

function EmptyState({ mode }) {
  const phrases = {
    latest: ["It’s a little quiet in here.", "Be the first voice in this corner. No pressure, but your half-formed thought is welcome."],
    following: ["Your people haven’t posted yet.", "Follow a few campus voices and their thoughts will find their way here."],
    trending: ["The campus is between conversations.", "When something starts bubbling up, you’ll see it here."],
    bookmarks: ["Nothing tucked away yet.", "Save a post that hits different and it’ll be waiting here."],
  };
  const [title, body] = phrases[mode] || phrases.latest;
  return <div className="px-7 py-16 text-center"><div className="mx-auto grid h-14 w-14 place-items-center rounded-[20px] bg-[#b69aff]/10 text-[#c9adff]"><FiMessageSquare size={22}/></div><h3 className="font-display mt-5 text-xl font-extrabold tracking-[-.04em]">{title}</h3><p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-[#91899c]">{body}</p></div>;
}

export function ConnectionNotice() {
  const { status, refetch, isFetching } = useBackendStatus();
  if (status === "ready" || status === "checking") return null;
  const notices = {
    unconfigured: ["Supabase setup is not complete", "The campus account and post service has not been connected yet. You can look around, but publishing, saving, and account actions need that setup first."],
    missing_schema: ["Database setup is needed", "Supabase is connected, but the RUNSecrets database tables have not been created. The site owner needs to apply the database migration before accounts and posts can work."],
    unavailable: ["The campus connection could not be verified", "Account and post data could not be reached. Please check the connection and try again."],
  };
  const [title, message] = notices[status] || notices.unavailable;
  return <div className="mx-4 mt-4 flex gap-3 rounded-[18px] border border-[#f09dd3]/15 bg-[#f09dd3]/[.055] px-4 py-3.5 sm:mx-6">
    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#f09dd3]"/>
    <div><p className="text-xs font-bold text-[#f4c2df]">{title}</p><p className="mt-1 text-xs leading-5 text-[#a99bab]">{message}</p>{status !== "unconfigured" && <button type="button" onClick={() => refetch()} disabled={isFetching} className="mt-2 text-xs font-bold text-[#c9adff] disabled:opacity-50">{isFetching ? "Checking…" : "Check again"}</button>}</div>
  </div>;
}

export default function Feed({ mode = "latest", search = "", authorId = null, category = null, showComposer = false, showHeader = true, showNotice = true, title, subtitle }) {
  const { data: posts, isLoading, error, refetch } = useFeed({ mode, search, authorId, category });
  const { status } = useBackendStatus();
  return <>
    {showHeader && <header className="border-b border-white/[.07] px-5 py-4 sm:px-7">
      <div className="flex items-center justify-between"><div><h1 className="font-display text-[21px] font-extrabold tracking-[-.055em]">{title || "The lounge"}</h1>{subtitle && <p className="mt-1 text-xs text-[#898293]">{subtitle}</p>}</div><span className="acid-chip rounded-full px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[.12em]">your campus, your voice</span></div>
    </header>}
    {showNotice && <ConnectionNotice />}
    {showComposer && <Composer initialCategory={category || "post"}/>}
    {error && <div className="mx-5 my-5 rounded-[18px] border border-[#ff9caa]/20 bg-[#ff9caa]/[.06] p-4 sm:mx-6"><p className="text-sm font-bold text-[#ffb4be]">Couldn’t load this corner.</p><p className="mt-1 text-xs text-[#b39ba4]">Try again in a moment. Your connection might be having a day.</p><button onClick={() => refetch()} className="mt-3 flex items-center gap-2 text-xs font-bold text-[#e4c6ff]"><FiRefreshCw/>Try again</button></div>}
    {isLoading && <div aria-label="Loading posts" className="px-5 py-4 sm:px-6"><div className="animate-pulse space-y-5">{[0,1,2].map((i) => <div key={i} className="flex gap-3 border-b border-white/[.05] pb-5"><div className="h-11 w-11 rounded-full bg-white/[.07]"/><div className="flex-1 space-y-3 pt-2"><div className="h-3 w-1/3 rounded bg-white/[.07]"/><div className="h-3 w-full rounded bg-white/[.05]"/><div className="h-3 w-3/4 rounded bg-white/[.05]"/></div></div>)}</div></div>}
    {!isLoading && !error && (status === "ready" || status === "unconfigured") && (!posts || posts.length === 0) && <EmptyState mode={mode}/>}
    {!isLoading && !error && posts?.map((post) => <PostCard key={post.id} post={post}/>)}
  </>;
}
