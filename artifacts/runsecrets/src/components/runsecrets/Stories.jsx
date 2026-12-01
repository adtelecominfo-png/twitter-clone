import { useEffect, useMemo, useRef, useState } from "react";
import { FiArrowLeft, FiArrowRight, FiCamera, FiClock, FiEye, FiFlag, FiImage, FiPlus, FiSend, FiTrash2, FiVideo, FiX } from "react-icons/fi";
import Avatar from "./Avatar";
import {
  useAccountPreferences,
  useCreateStory,
  useDeleteStory,
  useRecordStoryView,
  useReportStory,
  useSendStoryReply,
  useStories,
  useStoryReplies,
  useToggleStoryReaction,
  useSession,
} from "../../hooks/runsecrets";

const REACTIONS = ["💜", "✨", "😂", "😮", "🔥", "🫶"];
const timeLeft = (expiresAt) => {
  const remaining = Math.max(0, new Date(expiresAt).getTime() - Date.now());
  const hours = Math.floor(remaining / 3_600_000);
  const minutes = Math.max(1, Math.ceil((remaining % 3_600_000) / 60_000));
  return hours ? `${hours}h left` : `${minutes}m left`;
};

export default function Stories({ requestedStoryId, onRequestHandled }) {
  const { user, profile } = useSession();
  const stories = useStories();
  const preferences = useAccountPreferences();
  const createStory = useCreateStory();
  const [composerOpen, setComposerOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const storyItems = stories.data || [];

  const groups = useMemo(() => {
    const grouped = new Map();
    for (const story of storyItems) {
      const group = grouped.get(story.user_id) || { user_id: story.user_id, user: story, stories: [] };
      group.stories.push(story);
      grouped.set(story.user_id, group);
    }
    return [...grouped.values()].sort((a, b) =>
      new Date(b.stories[0]?.created_at).getTime() - new Date(a.stories[0]?.created_at).getTime());
  }, [storyItems]);
  const orderedStories = useMemo(() => groups.flatMap((group) => group.stories), [groups]);
  const activeStory = orderedStories[activeIndex] || null;

  useEffect(() => {
    if (!requestedStoryId || stories.isLoading) return;
    const match = orderedStories.findIndex((story) => story.story_id === requestedStoryId);
    if (match >= 0) setActiveIndex(match);
    onRequestHandled?.();
  }, [requestedStoryId, orderedStories, onRequestHandled, stories.isLoading]);

  if (!profile || !user) return null;

  const submitStory = async (input) => {
    await createStory.mutateAsync(input);
    setComposerOpen(false);
  };

  return <>
    <section className="stories-tray" aria-label="Campus stories">
      <div className="stories-tray-head"><div><h2 className="font-display">Stories</h2><p>Here for 24 hours, then gone.</p></div><span className="stories-clock"><FiClock/>24h</span></div>
      {stories.isLoading && <div className="story-skeleton" aria-label="Loading stories"><span/><span/><span/></div>}
      {stories.error && <p role="alert" className="story-error">Stories couldn’t load. Refresh to try again.</p>}
      {!stories.isLoading && !stories.error && <div className="stories-strip">
        <button type="button" className="story-avatar-button add-story-button" onClick={() => setComposerOpen(true)} aria-label="Create a story">
          <span className="story-add-avatar"><Avatar profile={profile} size="md"/><i><FiPlus/></i></span>
          <small>Add story</small>
        </button>
        {groups.map((group) => {
          const own = group.user_id === profile.id;
          return <button type="button" key={group.user_id} className={`story-avatar-button ${own ? "own-story" : ""}`}
            onClick={() => setActiveIndex(orderedStories.findIndex((story) => story.story_id === group.stories[0].story_id))}
            aria-label={`${own ? "Your" : group.user.display_name || group.user.username} story, ${group.stories.length} ${group.stories.length === 1 ? "part" : "parts"}`}>
            <span className="story-avatar-ring"><Avatar profile={group.user} size="md"/></span>
            <small>{own ? "Your story" : group.user.display_name || group.user.username}</small>
            {own && group.stories.length > 0 && <i className="story-count">{group.stories.length}</i>}
          </button>;
        })}
      </div>}
      {!stories.isLoading && !stories.error && !storyItems.length && <p className="stories-first-note">Drop a text, photo, or short video. Viewers’ names stay private.</p>}
    </section>
    {composerOpen && <StoryComposer
      defaultAudience={preferences.data?.story_visibility || "everyone"}
      busy={createStory.isPending}
      error={createStory.error?.message}
      onClose={() => { setComposerOpen(false); createStory.reset(); }}
      onSubmit={submitStory}
    />}
    {activeStory && <StoryViewer
      story={activeStory}
      index={activeIndex}
      total={orderedStories.length}
      onPrevious={() => setActiveIndex((current) => Math.max(0, current - 1))}
      onNext={() => setActiveIndex((current) => current + 1 >= orderedStories.length ? -1 : current + 1)}
      onClose={() => setActiveIndex(-1)}
      onDeleted={() => setActiveIndex(-1)}
      viewerId={profile.id}
    />}
  </>;
}

function StoryComposer({ defaultAudience, busy, error, onClose, onSubmit }) {
  const [kind, setKind] = useState("text");
  const [body, setBody] = useState("");
  const [caption, setCaption] = useState("");
  const [contentWarning, setContentWarning] = useState("");
  const [audience, setAudience] = useState(defaultAudience);
  const [file, setFile] = useState(null);
  const [localError, setLocalError] = useState("");
  const [preview, setPreview] = useState("");

  useEffect(() => {
    if (!file) { setPreview(""); return undefined; }
    const objectUrl = URL.createObjectURL(file);
    setPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  useEffect(() => { setAudience(defaultAudience); }, [defaultAudience]);

  const submit = async (event) => {
    event.preventDefault();
    setLocalError("");
    try {
      await onSubmit({ storyKind: kind, body, caption, contentWarning, audience, file });
    } catch (submitError) {
      setLocalError(submitError?.message || "Your story could not be shared.");
    }
  };

  const selectKind = (nextKind) => {
    setKind(nextKind);
    setFile(null);
    setBody("");
    setCaption("");
    setLocalError("");
  };

  return <div className="story-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="story-compose-dialog" role="dialog" aria-modal="true" aria-labelledby="story-compose-title">
      <header className="story-dialog-header"><div><span className="story-eyebrow">THE 24-HOUR DROP</span><h2 id="story-compose-title" className="font-display">Add to your story</h2></div><button type="button" onClick={onClose} className="story-close" aria-label="Close story composer"><FiX/></button></header>
      <div className="story-kind-tabs" role="tablist" aria-label="Story type">
        <button type="button" role="tab" aria-selected={kind === "text"} onClick={() => selectKind("text")}>Text</button>
        <button type="button" role="tab" aria-selected={kind === "image"} onClick={() => selectKind("image")}><FiImage/> Photo</button>
        <button type="button" role="tab" aria-selected={kind === "video"} onClick={() => selectKind("video")}><FiVideo/> Video</button>
      </div>
      <form onSubmit={submit} className="story-compose-form">
        {kind === "text" ? <label htmlFor="story-body" className="story-form-label">Your thought<textarea id="story-body" data-testid="story-body" value={body} onChange={(event) => setBody(event.target.value)} maxLength={600} required rows={5} placeholder="Say it before the day moves on…" className="field mt-2 min-h-32 w-full resize-y px-4 py-3 text-sm"/></label>
          : <div className="story-media-picker">
            <label htmlFor="story-file" className="story-file-label">{kind === "image" ? <FiImage/> : <FiCamera/>}<span>{file ? "Choose another file" : `Choose a ${kind === "image" ? "photo" : "short video"}`}</span><small>{kind === "image" ? "JPG, PNG, WebP, or GIF · max 5 MB" : "MP4 or WebM · max 50 MB"}</small></label>
            <input id="story-file" data-testid="story-file" className="sr-only" type="file" required accept={kind === "image" ? "image/jpeg,image/png,image/webp,image/gif" : "video/mp4,video/webm"} onChange={(event) => { setFile(event.target.files?.[0] || null); setLocalError(""); }}/>
            {preview && <div className="story-media-preview">{kind === "image" ? <img src={preview} alt="Story preview"/> : <video src={preview} controls playsInline/>}</div>}
            <label htmlFor="story-caption" className="story-form-label">Caption<textarea id="story-caption" value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={280} rows={2} placeholder="Add a little context…" className="field mt-2 min-h-16 w-full resize-y px-3 py-2.5 text-sm"/></label>
          </div>}
        <label htmlFor="story-content-warning" className="story-form-label">Content note <span className="story-optional">optional</span><input id="story-content-warning" value={contentWarning} onChange={(event) => setContentWarning(event.target.value)} maxLength={160} placeholder="What should viewers know first?" className="field mt-2 w-full px-3 py-2.5 text-sm"/></label>
        <label htmlFor="story-audience" className="story-form-label">Who can view it<select id="story-audience" value={audience} onChange={(event) => setAudience(event.target.value)} className="field mt-2 w-full px-3 py-2.5 text-sm"><option value="everyone">Everyone on RUNSecrets</option><option value="followers">My followers</option></select></label>
        <p className="story-safety-copy">Your story expires after 24 hours. People can still take screenshots, and pseudonyms aren’t encryption.</p>
        {(localError || error) && <p role="alert" className="story-error">{localError || error}</p>}
        <div className="story-form-actions"><button type="button" className="story-secondary-button" onClick={onClose}>Cancel</button><button type="submit" disabled={busy || (kind === "text" ? !body.trim() : !file)} className="story-primary-button"><FiPlus/>{busy ? "Sharing…" : "Share story"}</button></div>
      </form>
    </section>
  </div>;
}

function StoryViewer({ story, index, total, onPrevious, onNext, onClose, onDeleted, viewerId }) {
  const own = story.user_id === viewerId;
  const replies = useStoryReplies(story.story_id);
  const recordView = useRecordStoryView();
  const reaction = useToggleStoryReaction();
  const sendReply = useSendStoryReply();
  const deleteStory = useDeleteStory();
  const reportStory = useReportStory();
  const [revealed, setRevealed] = useState(!story.content_warning);
  const [replyBody, setReplyBody] = useState("");
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const lastView = useRef("");

  useEffect(() => {
    setRevealed(!story.content_warning);
    setFeedback("");
    setError("");
    setReportOpen(false);
    if (lastView.current !== story.story_id) {
      lastView.current = story.story_id;
      recordView.mutate(story.story_id);
    }
  }, [story.story_id]);

  useEffect(() => {
    const closeOnEscape = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  const reply = async (event) => {
    event.preventDefault();
    setError("");
    setFeedback("");
    try {
      await sendReply.mutateAsync({ storyId: story.story_id, body: replyBody });
      setReplyBody("");
      setFeedback("Reply sent privately.");
    } catch (replyError) {
      setError(replyError?.message || "Your reply couldn’t be sent.");
    }
  };

  const sendReport = async (event) => {
    event.preventDefault();
    setError("");
    try {
      await reportStory.mutateAsync({ storyId: story.story_id, reason: reportReason });
      setReportReason("");
      setReportOpen(false);
      setFeedback("Thanks. Your story report has been sent for review.");
    } catch (reportError) {
      setError(reportError?.message || "This story couldn’t be reported.");
    }
  };

  const removeStory = async () => {
    if (!window.confirm("Delete this story for everyone?")) return;
    setError("");
    try {
      await deleteStory.mutateAsync(story.story_id);
      onDeleted();
    } catch (deleteError) {
      setError(deleteError?.message || "This story couldn’t be deleted.");
    }
  };

  return <div className="story-overlay story-viewer-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="story-viewer" role="dialog" aria-modal="true" aria-label={`Story by ${story.display_name || story.username}`}>
      <div className="story-progress"><span style={{ width: `${Math.round(((index + 1) / Math.max(total, 1)) * 100)}%` }}/></div>
      <header className="story-viewer-header">
        <Avatar profile={{ username: story.username, display_name: story.display_name, avatar_seed: story.avatar_seed }} size="sm"/>
        <span className="story-viewer-person"><strong>{own ? "Your story" : story.display_name || story.username}</strong><small>{timeLeft(story.expires_at)} · {story.audience === "followers" ? "Followers" : "Campus"}</small></span>
        {own && <span className="story-view-count"><FiEye/>{story.view_count ?? 0}</span>}
        {!own && <button type="button" className="story-close" aria-label="Report story" title="Report story" onClick={() => setReportOpen((open) => !open)}><FiFlag/></button>}
        {own && <button type="button" className="story-close" aria-label="Delete story" title="Delete story" disabled={deleteStory.isPending} onClick={removeStory}><FiTrash2/></button>}
        <button type="button" className="story-close" aria-label="Close story" onClick={onClose}><FiX/></button>
      </header>
      <div className={`story-content ${story.story_kind === "text" ? "text-story-content" : ""}`}>
        {story.content_warning && !revealed ? <div className="story-warning"><span>CONTENT NOTE</span><p>{story.content_warning}</p><button type="button" onClick={() => setRevealed(true)}>Show story</button></div> : <>
          {story.story_kind === "image" && story.media_url && <img className="story-viewer-media" src={story.media_url} alt="Student story"/>}
          {story.story_kind === "video" && story.media_url && <video className="story-viewer-media" src={story.media_url} controls playsInline preload="metadata"/>}
          {story.body && <p className="story-viewer-body">{story.body}</p>}
          {story.caption && <p className="story-viewer-caption">{story.caption}</p>}
        </>}
      </div>
      <div className="story-activity">
        {!own && revealed && <div className="story-reactions" aria-label={`React to this story, ${story.reaction_count || 0} reactions`}>
          {REACTIONS.map((emoji) => <button key={emoji} type="button" aria-label={`React ${emoji}`} aria-pressed={story.viewer_reaction === emoji}
            disabled={reaction.isPending} onClick={async () => { try { await reaction.mutateAsync({ storyId: story.story_id, reaction: emoji }); } catch (reactionError) { setError(reactionError?.message || "Your reaction couldn’t be saved."); } }}>{emoji}</button>)}
          <span>{story.reaction_count || 0}</span>
        </div>}
        {own && <p className="story-owner-stats">{story.reply_count || 0} private replies · viewer identities stay hidden</p>}
        {!own && revealed && <form className="story-reply-form" onSubmit={reply}>
          <label htmlFor="story-reply" className="sr-only">Reply privately to this story</label>
          <input id="story-reply" value={replyBody} maxLength={1000} onChange={(event) => setReplyBody(event.target.value)} placeholder="Reply privately…" className="field min-w-0 flex-1 px-3 py-2.5 text-xs"/>
          <button type="submit" aria-label="Send story reply" disabled={!replyBody.trim() || sendReply.isPending}><FiSend/></button>
        </form>}
        {reportOpen && <form onSubmit={sendReport} className="story-report-form"><label htmlFor="story-report-reason">What’s the concern?<textarea id="story-report-reason" required maxLength={1000} value={reportReason} onChange={(event) => setReportReason(event.target.value)} rows={2} className="field mt-2 w-full px-3 py-2 text-xs" placeholder="Tell the campus safety team what happened."/></label><div><button type="button" onClick={() => setReportOpen(false)}>Cancel</button><button type="submit" disabled={!reportReason.trim() || reportStory.isPending}>{reportStory.isPending ? "Sending…" : "Send report"}</button></div></form>}
        {replies.data?.length > 0 && <div className="story-reply-list" aria-label={own ? "Private replies to your story" : "Your private story replies"}>{replies.data.map((item) => <article key={item.id}><strong>{own ? item.sender?.display_name || item.sender?.username : "You replied"}</strong><time>{new Date(item.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time><p>{item.body}</p></article>)}</div>}
        {replies.error && <p role="alert" className="story-error">Private story replies couldn’t load.</p>}
        {(feedback || error) && <p role={error ? "alert" : "status"} className={error ? "story-error" : "story-feedback"}>{feedback || error}</p>}
      </div>
      <footer className="story-viewer-footer"><button type="button" aria-label="Previous story" disabled={index <= 0} onClick={onPrevious}><FiArrowLeft/>Previous</button><span>{index + 1} / {total}</span><button type="button" aria-label="Next story" onClick={onNext}>{index + 1 >= total ? "Done" : "Next"}<FiArrowRight/></button></footer>
    </section>
  </div>;
}
