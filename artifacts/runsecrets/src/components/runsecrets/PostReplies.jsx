import { useState } from "react";
import { Link } from "react-router-dom";
import { usePostAction, usePostComments, useSession } from "../../hooks/runsecrets";
import CommentThread from "./CommentThread";

export default function PostReplies({ postId, totalCount }) {
  const { profile } = useSession();
  const comments = usePostComments(postId, null);
  const action = usePostAction();
  const [body, setBody] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const rows = comments.data?.pages.flatMap((page) => page.rows) || [];
  const total = typeof totalCount === "number" ? totalCount : comments.data?.pages[0]?.count;
  const submit = async (event) => {
    event.preventDefault();
    if (action.isPending || !body.trim()) return;
    setNotice(""); setError("");
    try {
      await action.mutateAsync({ action: "comment", postId, body });
      setBody(""); setNotice("Reply posted.");
    } catch (err) { setError(err.message || "Your reply could not be posted. Your draft is still here."); }
  };
  return <section id="replies" className="min-w-0 scroll-mt-20" aria-label="Post replies">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[.07] px-4 py-4 sm:px-6"><h2 className="font-display text-lg font-extrabold">Replies{typeof total === "number" ? ` · ${total}` : ""}</h2><span className="text-xs text-[#91899c]">Newest first</span></header>
    {profile ? <form onSubmit={submit} className="post-reply-form border-b border-white/[.07] px-4 py-5 sm:px-6">
      <label htmlFor="reply-composer" className="text-sm font-bold">Post your reply</label>
      <textarea id="reply-composer" value={body} onChange={(event) => setBody(event.target.value)} maxLength={1000} required rows={3} className="field mt-3 w-full resize-y px-4 py-3 text-base" placeholder="Add to the conversation…" aria-label="Write a comment"/>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><span className="text-xs text-[#91899c]">{body.length}/1,000</span><button type="submit" disabled={!body.trim() || action.isPending} className="min-h-11 min-w-11 rounded-full bg-[#c7f36b] px-5 py-2 text-sm font-extrabold text-[#1b2011] disabled:opacity-45">{action.isPending ? "Sending…" : "Reply"}</button></div>
      {notice && <p role="status" className="mt-3 text-xs text-[#c7f36b]">{notice}</p>}
      {error && <p role="alert" className="mt-3 text-xs text-[#ff9caa]">{error}</p>}
    </form> : <p className="border-b border-white/[.07] px-4 py-5 text-sm sm:px-6"><Link to={`/login?next=${encodeURIComponent(`/post/${postId}#replies`)}`} className="font-bold text-[#c9adff]">Log in to reply</Link></p>}
    {comments.isLoading && <p role="status" className="p-6 text-sm text-[#91899c]">Loading replies…</p>}
    {comments.error && !rows.length && <div className="p-6"><p role="alert" className="text-sm text-[#ff9caa]">Replies could not be loaded.</p><button type="button" onClick={() => comments.isFetchNextPageError ? comments.fetchNextPage() : comments.refetch()} className="mt-3 min-h-11 text-sm font-bold text-[#c9adff]">Try again</button></div>}
    {comments.error && rows.length > 0 && <div className="px-4 py-3 sm:px-6"><p role="alert" className="text-xs text-[#ff9caa]">More replies could not be loaded.</p><button type="button" onClick={() => comments.isFetchNextPageError ? comments.fetchNextPage() : comments.refetch()} className="mt-2 min-h-11 text-xs font-bold text-[#c9adff]">Try again</button></div>}
    {!comments.isLoading && !comments.error && !rows.length && <p className="post-replies-empty p-6 text-sm text-[#91899c]">No replies yet. Start the conversation.</p>}
    {rows.map((comment) => <CommentThread key={comment.id} comment={comment} postId={postId} depth={0}/>)}
    {comments.hasNextPage && <div className="p-5 text-center"><button type="button" disabled={comments.isFetchingNextPage} onClick={() => comments.fetchNextPage()} className="min-h-11 rounded-full border border-[#c9adff]/20 px-5 py-2 text-sm font-bold text-[#c9adff] disabled:opacity-50">{comments.isFetchingNextPage ? "Loading…" : "Load more replies"}</button></div>}
  </section>;
}
