import { useState } from "react";
import { Link } from "react-router-dom";
import { usePostAction, usePostComments, useSession } from "../../hooks/runsecrets";
import Avatar from "./Avatar";

function CommentReplies({ postId, parentCommentId, depth }) {
  const comments = usePostComments(postId, parentCommentId);
  const rows = comments.data?.pages.flatMap((page) => page.rows) || [];
  const indentation = depth === 0 ? "border-l border-[#c9adff]/20 pl-3 sm:pl-4" : "";

  return <div className={`mt-3 min-w-0 ${indentation}`} role="region" aria-label="Replies to this comment">
    {comments.isLoading && <p role="status" className="py-3 text-xs text-[#91899c]">Loading replies…</p>}
    {comments.error && !rows.length && <div className="py-3">
      <p role="alert" className="text-xs text-[#ff9caa]">Replies could not be loaded.</p>
      <button type="button" onClick={() => comments.isFetchNextPageError ? comments.fetchNextPage() : comments.refetch()} className="mt-2 min-h-11 text-xs font-bold text-[#c9adff]">Try again</button>
    </div>}
    {comments.error && rows.length > 0 && <div className="py-2">
      <p role="alert" className="text-xs text-[#ff9caa]">More replies could not be loaded.</p>
      <button type="button" onClick={() => comments.isFetchNextPageError ? comments.fetchNextPage() : comments.refetch()} className="mt-2 min-h-11 text-xs font-bold text-[#c9adff]">Try again</button>
    </div>}
    {!comments.isLoading && !comments.error && !rows.length && <p className="py-3 text-xs text-[#91899c]">No replies here yet.</p>}
    {rows.map((reply) => <CommentThread key={reply.id} comment={reply} postId={postId} depth={depth + 1}/>)}
    {comments.hasNextPage && <div className="py-3 text-center">
      <button type="button" disabled={comments.isFetchingNextPage} onClick={() => comments.fetchNextPage()} className="min-h-11 rounded-full border border-[#c9adff]/20 px-4 py-2 text-xs font-bold text-[#c9adff] disabled:opacity-50">
        {comments.isFetchingNextPage ? "Loading…" : "Load more replies"}
      </button>
    </div>}
  </div>;
}

function CommentReplyForm({ postId, commentId, onCancel, onPosted }) {
  const { profile } = useSession();
  const action = usePostAction();
  const [body, setBody] = useState("");
  const [error, setError] = useState("");

  if (!profile) {
    return <p className="mt-2 text-xs leading-5 text-[#91899c]">
      <Link to={`/login?next=${encodeURIComponent(`/post/${postId}#replies`)}`} className="font-bold text-[#c9adff]">Log in to reply</Link>
    </p>;
  }

  const submit = async (event) => {
    event.preventDefault();
    if (action.isPending || !body.trim()) return;
    setError("");
    try {
      await action.mutateAsync({ action: "comment", postId, body, parentCommentId: commentId });
      setBody("");
      onPosted();
    } catch (err) {
      setError(err.message || "Your reply could not be posted. Your draft is still here.");
    }
  };

  const cancel = () => {
    setBody("");
    setError("");
    onCancel();
  };

  return <form onSubmit={submit} className="mt-3 min-w-0 rounded-xl border border-white/[.08] bg-white/[.025] p-3">
    <label htmlFor={`comment-reply-input-${commentId}`} className="text-xs font-bold text-[#e7e1ed]">Reply to this comment</label>
    <textarea id={`comment-reply-input-${commentId}`} data-comment-reply-input={commentId} value={body} onChange={(event) => setBody(event.target.value)} maxLength={1000} required rows={2} className="field mt-2 w-full resize-y px-3 py-2 text-base" placeholder="Add a reply…" aria-label={`Write a reply to comment ${commentId}`}/>
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs text-[#91899c]">{body.length}/1,000</span>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={cancel} className="min-h-11 rounded-full px-3 text-xs font-bold text-[#b8afc2] hover:text-white">Cancel</button>
        <button type="submit" disabled={!body.trim() || action.isPending} className="min-h-11 rounded-full bg-[#c7f36b] px-4 py-2 text-xs font-extrabold text-[#1b2011] disabled:opacity-45">{action.isPending ? "Sending…" : "Reply"}</button>
      </div>
    </div>
    {error && <p role="alert" className="mt-2 text-xs leading-5 text-[#ff9caa]">{error}</p>}
  </form>;
}

export default function CommentThread({ comment, postId, depth = 0 }) {
  const { profile } = useSession();
  const editAction = usePostAction();
  const [showReplies, setShowReplies] = useState(false);
  const [showComposer, setShowComposer] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editBody, setEditBody] = useState("");
  const [editError, setEditError] = useState("");
  const threadId = `comment-thread-${comment.id}`;
  const composerId = `comment-composer-${comment.id}`;
  const username = comment.author?.username;
  const ownComment = profile?.id === comment.author_id;
  const articleClass = depth === 0
    ? "border-b border-white/[.07] px-4 py-5 sm:px-6"
    : "border-t border-white/[.06] py-4";
  const saveEdit = async (event) => {
    event.preventDefault();
    if (!editBody.trim() || editAction.isPending) return;
    setEditError("");
    try {
      await editAction.mutateAsync({ action: "edit-comment", commentId: comment.id, body: editBody });
      setEditing(false);
    } catch (error) {
      setEditError(error?.message || "Your edit could not be saved. Your draft is still here.");
    }
  };

  return <article id={`comment-${comment.id}`} data-reply-id={comment.id} className={`min-w-0 ${articleClass}`}>
    <div className="flex min-w-0 items-start gap-3">
      {username
        ? <Link to={`/profile/${username}`} className="shrink-0" aria-label="View comment author"><Avatar profile={comment.author} size="sm"/></Link>
        : <span className="shrink-0"><Avatar profile={comment.author} size="sm"/></span>}
      <div className="min-w-0 flex-1">
        {username
          ? <Link title={`@${username}`} to={`/profile/${username}`} className="block min-w-0 text-sm font-bold hover:text-[#c9adff]"><span className="block truncate">{comment.author?.display_name || "Campus voice"}</span><span className="block break-all text-xs font-normal text-[#91899c]">@{username}</span></Link>
          : <span className="block text-sm font-bold">{comment.author?.display_name || "Campus voice"}</span>}
        {editing ? <form onSubmit={saveEdit} className="mt-3 min-w-0 rounded-xl border border-white/[.08] bg-white/[.025] p-3">
          <label htmlFor={`comment-edit-input-${comment.id}`} className="text-xs font-bold text-[#e7e1ed]">Edit your reply</label>
          <textarea id={`comment-edit-input-${comment.id}`} data-comment-edit-input={comment.id} value={editBody}
            onChange={(event) => setEditBody(event.target.value)} maxLength={1000} required rows={3}
            className="field mt-2 w-full resize-y px-3 py-2 text-base" aria-label="Edit reply text"/>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[#91899c]">{editBody.length}/1,000</span>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => { setEditing(false); setEditError(""); }}
                className="min-h-11 rounded-full px-3 text-xs font-bold text-[#b8afc2] hover:text-white">Cancel</button>
              <button type="submit" data-comment-edit-save={comment.id}
                disabled={!editBody.trim() || editAction.isPending}
                className="min-h-11 rounded-full bg-[#c7f36b] px-4 py-2 text-xs font-extrabold text-[#1b2011] disabled:opacity-45">
                {editAction.isPending ? "Saving…" : "Save edit"}
              </button>
            </div>
          </div>
          {editError && <p role="alert" className="mt-2 text-xs leading-5 text-[#ff9caa]">{editError}</p>}
        </form> : <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-[#e7e1ed]">{comment.body}</p>}
        <time dateTime={comment.created_at} className="mt-2 block text-[11px] text-[#81798d]">
          {new Date(comment.created_at).toLocaleString()}
          {comment.edited_at && <span data-testid="comment-edited-status" className="ml-2 text-[#aaa0b1]">(edited)</span>}
        </time>
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {profile
            ? <button type="button" data-reply-action={comment.id} aria-expanded={showComposer} aria-controls={composerId} onClick={() => setShowComposer((current) => !current)} className="min-h-11 min-w-11 rounded-md text-xs font-bold text-[#c9adff] hover:text-[#dfd0ff]">Reply</button>
            : <Link data-reply-action={comment.id} to={`/login?next=${encodeURIComponent(`/post/${postId}#replies`)}`} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-xs font-bold text-[#c9adff] hover:text-[#dfd0ff]">Reply</Link>}
          {ownComment && !editing && <button type="button" data-comment-edit={comment.id}
            onClick={() => { setEditBody(comment.body); setEditError(""); setEditing(true); }}
            className="min-h-11 min-w-11 rounded-md text-xs font-semibold text-[#a89db4] hover:text-[#e7e1ed]">Edit</button>}
          <button type="button" aria-expanded={showReplies} aria-controls={threadId} onClick={() => setShowReplies((current) => !current)} className="min-h-11 min-w-11 rounded-md text-xs font-semibold text-[#91899c] hover:text-[#e7e1ed]">
            {showReplies ? "Hide replies" : `${comment.reply_count || 0} ${comment.reply_count === 1 ? "reply" : "replies"}`}
          </button>
        </div>
      </div>
    </div>
    <div id={composerId} hidden={!showComposer}>
      {profile && <CommentReplyForm postId={postId} commentId={comment.id} onCancel={() => setShowComposer(false)} onPosted={() => { setShowComposer(false); setShowReplies(true); }}/>}
    </div>
    <div id={threadId} hidden={!showReplies}>
      {showReplies && <CommentReplies postId={postId} parentCommentId={comment.id} depth={depth}/>}
    </div>
  </article>;
}
