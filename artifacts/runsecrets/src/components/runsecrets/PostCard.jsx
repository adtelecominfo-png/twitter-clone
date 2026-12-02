import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FiHeart, FiMessageCircle, FiRepeat, FiBookmark, FiMoreHorizontal, FiShare2, FiFlag, FiTrash2, FiChevronDown, FiMessageSquare } from "react-icons/fi";
import { useAccountPreferences, usePostAction, useSession } from "../../hooks/runsecrets";
import Avatar from "./Avatar";
import PollWidget from "./PollWidget";
import QuoteCard from "./QuoteCard";
import { getCommentCount } from "../../lib/post-metrics";

const countLabel = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

function ago(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const diff = Math.max(0, Date.now() - date.getTime());
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`;
  return `${Math.floor(diff / 86_400_000)}d`;
}

export default function PostCard({ post, detail = false }) {
  const { profile } = useSession();
  const { data: preferences } = useAccountPreferences();
  const action = usePostAction();
  const navigate = useNavigate();
  const [showMenu, setShowMenu] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [openedWarning, setOpenedWarning] = useState(false);
  const showContent = !post.content_warning || preferences?.show_sensitive_content || openedWarning;
  const [notice, setNotice] = useState("");
  const [noticeError, setNoticeError] = useState(false);
  const author = post.author || {};
  const liked = post.likes?.some((like) => like.user_id === profile?.id);
  const saved = post.bookmarks?.some((item) => item.user_id === profile?.id);
  const reposted = post.reposts?.some((item) => item.user_id === profile?.id);
  const act = async (kind, body) => {
    if (!profile) { navigate("/login"); return; }
    if (action.isPending) return false;
    try { await action.mutateAsync({ action: kind, postId: post.id, ...(body ? { body } : {}) }); setNoticeError(false); setNotice(kind === "report" ? "Thanks. Your report has been sent for review." : "Done."); return true; }
    catch (error) { setNoticeError(true); setNotice(error?.message || "That action didn’t go through."); return false; }
  };
  const share = async () => {
    try { await navigator.clipboard.writeText(`${window.location.origin}/post/${post.id}`); setNoticeError(false); setNotice("Link copied."); }
    catch { setNoticeError(true); setNotice("Could not copy the link on this device."); }
  };
  const ownPost = profile?.id === post.author_id;
  const commentCount = getCommentCount(post);
  const quoteCount = post.quote_count || 0;
  const openQuoteComposer = () => {
    if (!profile) {
      navigate(`/login?next=${encodeURIComponent(`/post/${post.id}`)}`);
      return;
    }
    navigate("/", { state: { composeQuote: {
      id: post.id,
      body: showContent ? post.body : null,
      category: post.category,
      content_warning: post.content_warning,
      media_url: post.media_url,
      display_media_url: post.display_media_url,
      media_type: post.media_type,
      is_quote: post.is_quote,
      poll: post.poll,
      author: post.author,
    } } });
    setShowMenu(false);
  };
  const imageAlt = `Image posted by ${author.display_name || author.username || "a campus member"}`;
  const imageUrl = post.display_media_url || post.media_url;
  const videoPost = post.media_type === "video" || /\.(mp4|webm|mov)(?:[?#]|$)/i.test(imageUrl || "");
  return <article id={`post-${post.id}`} onClick={(event) => { if (!detail && !event.target.closest("a,button,input,textarea,select,label,[role=dialog],[data-post-media]")) navigate(`/post/${post.id}`); }} className={`post-row relative min-w-0 border-b border-white/[.07] px-4 py-5 transition-colors hover:bg-white/[.012] sm:px-6 ${detail ? "post-detail" : "cursor-pointer"}`}>
    <div className={detail ? "post-detail-layout" : "flex gap-3"}>
      <Link to={author.username ? `/profile/${author.username}` : "/explore"} aria-label={`View ${author.display_name || author.username || "member"}'s profile`}><Avatar profile={author}/></Link>
      <div className={detail ? "post-detail-content" : "min-w-0 flex-1"}>
         <div className="post-author-row flex items-center">
          <Link to={author.username ? `/profile/${author.username}` : "/explore"} className="post-author-name truncate text-sm font-bold hover:text-[#d3bdff]">{author.display_name || "Campus voice"}</Link>
          {author.username && <span title={`@${author.username}`} className="post-author-handle truncate text-xs text-[#777083]">@{author.username}</span>}
          {!detail && <Link to={`/post/${post.id}`} className="post-time shrink-0 whitespace-nowrap text-xs text-[#777083]" aria-label={`Open post, ${ago(post.created_at)}`}>· {ago(post.created_at)}</Link>}
          <button onClick={() => setShowMenu((v) => !v)} aria-label="Post options" className="post-options-button ml-auto rounded-full text-[#81798d] hover:bg-white/[.07] hover:text-white"><FiMoreHorizontal/></button>
          {showMenu && <div className="absolute right-0 top-full z-10 mt-1 min-w-40 rounded-2xl border border-white/10 bg-[#282331] p-1.5 shadow-xl">
             <button type="button" data-quote-post={post.id} onClick={openQuoteComposer} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs text-[#d6c7f6] hover:bg-white/[.06]"><FiMessageSquare/>Quote post</button>
             {ownPost ? <button onClick={() => { setConfirmDelete(true); setShowMenu(false); }} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs text-[#ff9caa] hover:bg-white/[.06]"><FiTrash2/>Delete post</button> : <button onClick={() => { setShowReport(true); setShowMenu(false); }} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs text-[#f0b9d7] hover:bg-white/[.06]"><FiFlag/>Report post</button>}
          </div>}
        </div>
          {post.community?.slug && <div className="mt-2"><Link to={`/communities/${post.community.slug}`} className="inline-flex min-h-8 items-center rounded-full bg-[#b69aff]/10 px-2.5 py-1 text-[10px] font-bold text-[#cfbaff] hover:bg-[#b69aff]/15">{post.community.name}</Link></div>}
          {(post.category && post.category !== "post" || post.content_warning) && <div className="mt-2 flex flex-wrap gap-2">
           {post.category && post.category !== "post" && <span className="rounded-full bg-[#b69aff]/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.1em] text-[#c7b2f0]">{post.category}</span>}
           {post.content_warning && <span className="rounded-full bg-[#f09dd3]/10 px-2.5 py-1 text-[10px] font-bold text-[#efafd7]">content note</span>}
         </div>}
          {post.content_warning && !showContent ? <button onClick={() => setOpenedWarning(true)} className="warning-box mt-3 flex w-full items-center justify-between gap-2 rounded-2xl px-4 py-3 text-left text-sm text-[#efb0d7]"><span className="min-w-0 break-words">{post.content_warning}. Open anyway?</span><FiChevronDown className="shrink-0"/></button> : <Link to={`/post/${post.id}`} className="mt-3 block"><p className="whitespace-pre-wrap break-words text-[14px] leading-[1.75] text-[#e7e1ed]">{post.body}</p></Link>}
          {post.is_quote && showContent && <QuoteCard isQuote quotedPostId={post.quote_post_id} quotedPost={post.quoted_post}/>}
          {imageUrl && showContent && (videoPost
            ? <div data-post-media className="mt-3 overflow-hidden rounded-[20px] border border-white/[.06] bg-black"><video src={imageUrl} controls playsInline preload="metadata" aria-label={`Video posted by ${author.display_name || author.username || "a campus member"}`} className="max-h-[420px] w-full"/></div>
            : <Link to={`/post/${post.id}`} className="mt-3 block"><img src={imageUrl} alt={imageAlt} loading="lazy" className="max-h-[420px] w-full rounded-[20px] border border-white/[.06] object-cover"/></Link>)}
          {post.category === "poll" && showContent && <PollWidget postId={post.id} poll={post.poll}/>}
         {detail && <p className="post-detail-date">{new Date(post.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</p>}
          {detail && <div className="post-detail-totals"><span><b>{countLabel.format(commentCount)}</b> replies</span><span><b>{countLabel.format(post.reposts?.length || 0)}</b> reposts</span><span><b>{countLabel.format(quoteCount)}</b> quotes</span><span><b>{countLabel.format(post.likes?.length || 0)}</b> likes</span></div>}
         <div className="post-actions mt-4 flex max-w-[460px] items-center justify-between text-[#90889d]">
          <Link to={`/post/${post.id}#replies`} aria-label={`${commentCount} comments`} className="pill-button flex items-center gap-2 rounded-full px-2.5 py-2 hover:bg-[#b69aff]/10 hover:text-[#c9adff]"><FiMessageCircle size={16}/><span title={`${commentCount} comments`} className="text-xs">{countLabel.format(commentCount)}</span></Link>
          <button onClick={() => act("repost")} aria-label="Repost" className={`pill-button flex items-center gap-2 rounded-full px-2.5 py-2 hover:bg-[#c7f36b]/10 hover:text-[#c7f36b] ${reposted ? "text-[#c7f36b]" : ""}`}><FiRepeat size={16}/><span title={`${post.reposts?.length || 0} reposts`} className="text-xs">{countLabel.format(post.reposts?.length || 0)}</span></button>
          <button onClick={() => act("like")} aria-label={liked ? "Unlike" : "Like"} className={`pill-button flex items-center gap-2 rounded-full px-2.5 py-2 hover:bg-[#f09dd3]/10 hover:text-[#f09dd3] ${liked ? "text-[#f09dd3]" : ""}`}><FiHeart size={16} fill={liked ? "currentColor" : "none"}/><span title={`${post.likes?.length || 0} likes`} className="text-xs">{countLabel.format(post.likes?.length || 0)}</span></button>
          <button onClick={() => act("bookmark")} aria-label={saved ? "Remove bookmark" : "Bookmark"} className={`pill-button rounded-full p-2 hover:bg-[#b69aff]/10 hover:text-[#c9adff] ${saved ? "text-[#c9adff]" : ""}`}><FiBookmark size={16} fill={saved ? "currentColor" : "none"}/></button>
          <button onClick={share} aria-label="Share post link" className="pill-button rounded-full p-2 hover:bg-white/[.07] hover:text-white"><FiShare2 size={16}/></button>
        </div>
        {notice && <p aria-live="polite" className={`mt-2 text-xs ${noticeError ? "text-[#ff9caa]" : "text-[#a9dccd]"}`}>{notice}</p>}
        {showReport && <form onSubmit={async (event) => { event.preventDefault(); if (!reportReason.trim()) return; const sent = await act("report", reportReason.trim()); if (sent) { setReportReason(""); setShowReport(false); } }} className="warning-box mt-3 rounded-[17px] p-3.5">
          <label className="block text-xs font-bold text-[#efb0d7]">What’s the concern?<textarea required maxLength={1000} value={reportReason} onChange={(event) => setReportReason(event.target.value)} className="field mt-2 min-h-20 resize-y px-3 py-2 text-xs" placeholder="Tell us what feels off. Reports are for review, not public replies."/></label>
          <div className="mt-2 flex justify-end gap-2"><button type="button" onClick={() => setShowReport(false)} className="rounded-full px-3 py-2 text-xs text-[#b5a9b9] hover:bg-white/[.05]">Cancel</button><button disabled={!reportReason.trim() || action.isPending} className="rounded-full bg-[#f09dd3] px-3 py-2 text-xs font-extrabold text-[#281a26] disabled:opacity-40">{action.isPending ? "Sending…" : "Send report"}</button></div>
        </form>}
        {confirmDelete && <div role="dialog" aria-modal="true" aria-label="Confirm post deletion" className="mt-3 rounded-[17px] border border-[#ff9caa]/20 bg-[#ff9caa]/[.055] p-4"><p className="text-sm font-bold text-[#ffc0c7]">Delete this thought?</p><p className="mt-1 text-xs text-[#ad9399]">This can’t be undone.</p><div className="mt-3 flex justify-end gap-2"><button onClick={() => setConfirmDelete(false)} className="rounded-full px-3 py-2 text-xs text-[#b5a9b9] hover:bg-white/[.05]">Keep it</button><button onClick={async () => { const deleted = await act("delete"); if (deleted) { setConfirmDelete(false); if (detail) navigate("/"); } }} disabled={action.isPending} className="rounded-full bg-[#ff9caa] px-3 py-2 text-xs font-extrabold text-[#28191d] disabled:opacity-40">Delete</button></div></div>}
      </div>
    </div>
  </article>;
}
