import { useState } from "react";
import { Link } from "react-router-dom";
import { FiChevronDown } from "react-icons/fi";
import { useAccountPreferences } from "../../hooks/runsecrets";
import { isVideoPostMedia } from "../../lib/post-media";
import Avatar from "./Avatar";
import PollWidget from "./PollWidget";

export default function QuoteCard({ quotedPostId, quotedPost, isQuote = false, preview = false }) {
  const { data: preferences } = useAccountPreferences();
  const [openedWarning, setOpenedWarning] = useState(false);
  if (!quotedPostId && !isQuote) return null;

  if (!quotedPost) {
    return <div data-testid="quoted-post-unavailable" className={`quote-card mt-3 rounded-2xl border border-white/[.08] px-4 py-4 text-xs leading-5 text-[#928a9b] ${preview ? "quote-card-preview" : ""}`}>
      This quoted post is unavailable or private.
    </div>;
  }

  const author = quotedPost.author || {};
  const showContent = !quotedPost.content_warning || preferences?.show_sensitive_content || openedWarning;
  const mediaUrl = quotedPost.display_media_url || quotedPost.media_url;
  const videoPost = isVideoPostMedia(quotedPost);
  const AuthorLink = preview ? "div" : Link;
  const authorProps = preview ? {} : { to: author.username ? `/profile/${author.username}` : "/explore" };
  const Body = preview ? "p" : Link;
  const bodyProps = preview ? {} : { to: `/post/${quotedPost.id}` };
  return <section aria-label="Quoted post" data-testid={preview ? "quote-composer-preview" : "quoted-post"}
    className={`quote-card mt-3 min-w-0 rounded-2xl border border-white/[.09] bg-white/[.018] p-3 sm:p-4 ${preview ? "quote-card-preview" : ""}`}>
    <header className="flex min-w-0 items-center gap-2">
      {!preview && <Link to={author.username ? `/profile/${author.username}` : "/explore"} aria-label={`View ${author.display_name || author.username || "member"}'s profile`}><Avatar profile={author} size="sm"/></Link>}
      <Avatar profile={author} size="sm" className={preview ? "shrink-0" : "hidden"}/>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <AuthorLink {...authorProps} className="truncate text-xs font-bold text-[#e7e1ed]">{author.display_name || "Campus voice"}</AuthorLink>
          {author.username && <span className="truncate text-[11px] text-[#837b8e]">@{author.username}</span>}
          {quotedPost.is_quote && <span className="rounded-full bg-[#c7f36b]/10 px-2 py-0.5 text-[9px] font-bold uppercase text-[#c7f36b]">Quote</span>}
          {quotedPost.category && quotedPost.category !== "post" && <span className="rounded-full bg-[#b69aff]/10 px-2 py-0.5 text-[9px] font-bold uppercase text-[#c7b2f0]">{quotedPost.category}</span>}
        </div>
      </div>
    </header>
    {quotedPost.content_warning && <p className="mt-2 text-[10px] font-bold text-[#efafd7]">Content note · {quotedPost.content_warning}</p>}
    {quotedPost.content_warning && !showContent
      ? <button type="button" onClick={() => setOpenedWarning(true)} data-testid="open-quoted-content"
          className="warning-box mt-3 flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs text-[#efb0d7]">
          <span>Open the quoted post to view its content</span><FiChevronDown className="shrink-0"/>
        </button>
      : <>
        {quotedPost.body && <Body {...bodyProps} className="quote-copy mt-2 block whitespace-pre-wrap break-words text-xs leading-5 text-[#c9c2d1]">{quotedPost.body}</Body>}
        {mediaUrl && (videoPost
          ? <video src={mediaUrl} controls playsInline preload="metadata" aria-label={`Video posted by ${author.display_name || author.username || "a campus member"}`} className="mt-3 max-h-64 w-full rounded-xl border border-white/[.07] bg-black object-contain"/>
          : <img src={mediaUrl} alt={`Image posted by ${author.display_name || author.username || "a campus member"}`} loading="lazy" className="mt-3 max-h-64 w-full rounded-xl border border-white/[.07] object-cover"/>)}
        {quotedPost.category === "poll" && quotedPost.poll && <PollWidget postId={quotedPost.id} poll={quotedPost.poll}/>}
      </>}
  </section>;
}
