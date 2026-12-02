import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FiImage, FiVideo, FiAlertCircle, FiPlus, FiX } from "react-icons/fi";
import { useCreatePost, useSession } from "../../hooks/runsecrets";
import { inspectPostMediaFile, postMediaAccept } from "../../lib/post-media";
import Avatar from "./Avatar";
import QuoteCard from "./QuoteCard";

export default function Composer({ open = false, initialCategory = "post", quotePost = null, communityId = null, communityName = null, communityVisibility = "public", onPublished, onSendingChange, onClose }) {
  const { profile } = useSession();
  const createPost = useCreatePost();
  const inputRef = useRef(null);
  const [body, setBody] = useState("");
  const [category, setCategory] = useState(initialCategory);
  const [warning, setWarning] = useState(false);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [message, setMessage] = useState("");
  const [mediaError, setMediaError] = useState("");
  const [uploadProgress, setUploadProgress] = useState(null);
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [pollDurationHours, setPollDurationHours] = useState(24);
  const trimmedPollOptions = pollOptions.map((option) => option.trim());
  const validPollOptions = trimmedPollOptions.length >= 2
    && trimmedPollOptions.length <= 4
    && trimmedPollOptions.every((option) => option && option.length <= 80)
    && new Set(trimmedPollOptions.map((option) => option.toLocaleLowerCase())).size === trimmedPollOptions.length;
  const canPublish = Boolean(body.trim()) && (category !== "poll" || validPollOptions);

  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    onSendingChange?.(createPost.isPending);
  }, [createPost.isPending, onSendingChange]);

  useEffect(() => {
    if (open) {
      setMessage("");
      setMediaError("");
      createPost.reset();
    }
  }, [open]);

  if (!profile) return <div className="mx-4 my-4 rounded-[22px] bg-[#201b29] p-5 sm:mx-6"><div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-[#b69aff]/15 text-lg text-[#d1bdff]">?</span><div className="flex-1"><p className="font-display text-base font-extrabold tracking-tight">Got something on your mind?</p><p className="mt-1 text-sm text-[#9992a8]">Get your anonymous handle and drop it here.</p><Link to="/signup" className="pill-button mt-4 inline-flex rounded-full bg-[#c7f36b] px-4 py-2.5 text-xs font-extrabold text-[#1b2011]">Make your corner</Link></div></div></div>;

  const submit = async (event) => {
    event.preventDefault();
    if (category === "poll" && !validPollOptions) {
      setMessage("Add two to four different poll choices before publishing.");
      return;
    }
    if ((!body.trim() && !file) || (category === "poll" && !body.trim())) return;
    setMessage("");
    try {
      await createPost.mutateAsync({
        body: body.trim(), category, content_warning: warning ? "Sensitive content" : "", file,
         onUploadProgress: setUploadProgress, pollOptions: trimmedPollOptions, pollDurationHours, communityId, communityVisibility,
        ...(quotePost ? { quotedPostId: quotePost.id } : {}),
      });
      setBody(""); setFile(null); setWarning(false); setCategory(initialCategory);
      setPollOptions(["", ""]); setPollDurationHours(24);
      setUploadProgress(null); setMediaError("");
      if (inputRef.current) inputRef.current.value = "";
      setMessage("Your thought is out there.");
      onPublished?.();
    } catch (error) { setMessage(error?.message || "That didn’t go through. Try once more."); }
  };
  const changeCategory = (nextCategory) => {
    setCategory(nextCategory);
    if (nextCategory === "poll" && file) {
      setFile(null);
      setUploadProgress(null);
      setMediaError("");
      if (inputRef.current) inputRef.current.value = "";
    }
  };
  const selectMedia = (event) => {
    const selected = event.target.files?.[0] || null;
    const result = inspectPostMediaFile(selected);
    if (!result.valid) {
      setFile(null);
      setMediaError(result.message);
      event.target.value = "";
      return;
    }
    setFile(selected);
    setMediaError("");
    setUploadProgress(null);
  };
  const removeMedia = () => {
    setFile(null);
    setUploadProgress(null);
    setMediaError("");
    if (inputRef.current) inputRef.current.value = "";
  };

  return <form onSubmit={submit} className="run-composer mx-4 my-4 rounded-[22px] border border-white/[.07] bg-[#1b1723] p-4 sm:mx-6 sm:p-5">
    <header className="composer-dialog-topbar">
      <button type="button" className="compose-dialog-close" aria-label="Close" onClick={onClose} disabled={createPost.isPending}><FiX size={19}/></button>
      <h2 id="compose-dialog-title" className="font-display">{quotePost ? "Quote this post" : communityName ? `Post in ${communityName}` : "Create a post"}</h2>
      <button type="submit" aria-label={quotePost ? "Publish quote post" : "Publish post"} disabled={(!body.trim() && !file) || (category === "poll" && !canPublish) || createPost.isPending} className="composer-publish">{createPost.isPending ? file && uploadProgress !== 100 ? "Uploading…" : "Publishing…" : quotePost ? "Quote" : "Post"}</button>
    </header>
     {!quotePost && communityName && <p className="mb-3 rounded-xl bg-[#b69aff]/10 px-3 py-2 text-xs text-[#d4c2ff]">{communityVisibility === "private" ? `Only approved members of ${communityName} can see this post.` : `This post will appear in ${communityName} and in the main feed.`}</p>}
    <div className="compose-writing-area flex gap-3"><Avatar profile={profile} size="md"/><textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} rows={3} className="field min-h-[96px] resize-y border-0 bg-transparent px-0 py-1 text-[15px] leading-6 shadow-none focus:border-transparent focus:ring-0 focus:shadow-none" placeholder={quotePost ? "Add your take..." : "Okay, so here's the thing..."} aria-label={quotePost ? "Add your thoughts to this quote" : "Write your post"} /></div>
    {quotePost && <QuoteCard quotedPostId={quotePost.id} quotedPost={quotePost} preview/>}
     {preview && (file?.type.startsWith("video/")
       ? <video src={preview} controls playsInline preload="metadata" aria-label="Video preview before publishing" className="mt-3 max-h-72 w-full rounded-2xl bg-black object-contain"/>
       : <img src={preview} alt="Photo preview before publishing" className="mt-3 max-h-72 w-full rounded-2xl object-contain"/>)}
     {file && <div className="mt-3 flex max-w-full items-center gap-2 rounded-2xl bg-white/[.06] px-3 py-2 text-xs text-[#d0c9d8]">{file.type.startsWith("video/") ? <FiVideo className="shrink-0"/> : <FiImage className="shrink-0"/>}<span title={file.name} className="min-w-0 flex-1 truncate">{file.name}</span><span className="shrink-0 text-[#938b9c]">{file.type.startsWith("video/") ? "Video" : "Photo"}</span><button className="grid h-11 w-11 shrink-0 place-items-center" type="button" onClick={removeMedia} aria-label="Remove attached media"><FiX/></button></div>}
    <div className="composer-tools mt-3 flex flex-wrap items-center gap-2 border-t border-white/[.07] pt-3">
       {!quotePost && category !== "poll" && <label className="composer-tool pill-button flex cursor-pointer items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold text-[#b9a0ec] hover:bg-white/[.05]"><FiImage/><span>Photo or video</span><input ref={inputRef} type="file" accept={postMediaAccept} className="sr-only" onChange={selectMedia} aria-label="Attach a photo or video"/></label>}
      <button type="button" onClick={() => setWarning((value) => !value)} className={`composer-tool pill-button flex items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold ${warning ? "bg-[#f09dd3]/15 text-[#f2b1da]" : "text-[#9f97ac] hover:bg-white/[.05]"}`}><FiAlertCircle/>Content note</button>
      {!quotePost && <select value={category} onChange={(e) => changeCategory(e.target.value)} aria-label="Post category" className="ml-auto max-w-[150px] rounded-full border border-white/[.07] bg-[#221d2b] px-3 py-2 text-xs text-[#c9c1d3] outline-none">
        <option value="post">A thought</option><option value="confession">Confession</option><option value="question">Question</option><option value="poll">Poll</option>
      </select>}
    </div>
     {!quotePost && category !== "poll" && <p className="mt-2 text-[10px] text-[#81798d]">JPG, PNG, WebP, GIF up to 5 MB · MP4 and WebM up to 50 MB</p>}
    {category === "poll" && <fieldset className="mt-4 rounded-2xl border border-white/[.08] bg-white/[.018] p-3 sm:p-4">
      <legend className="px-1 text-xs font-extrabold text-[#d7c6fa]">Poll choices</legend>
      <div className="space-y-2">
        {pollOptions.map((option, index) => <div key={`poll-option-${index}`} className="flex min-w-0 items-center gap-2">
          <input value={option} maxLength={80} onChange={(event) => setPollOptions((current) => current.map((value, position) => position === index ? event.target.value : value))}
            placeholder={`Choice ${index + 1}`} aria-label={`Poll choice ${index + 1}`} data-testid={`poll-choice-input-${index}`}
            className="field min-h-11 min-w-0 flex-1 px-3 py-2 text-sm"/>
          {pollOptions.length > 2 && <button type="button" onClick={() => setPollOptions((current) => current.filter((_, position) => position !== index))}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[#b7aabd] hover:bg-white/[.06]" aria-label={`Remove poll choice ${index + 1}`}><FiX/></button>}
        </div>)}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        {pollOptions.length < 4 && <button type="button" data-testid="poll-add-option" onClick={() => setPollOptions((current) => [...current, ""])}
          className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-xs font-bold text-[#c9adff] hover:bg-[#b69aff]/10"><FiPlus/>Add a choice</button>}
        <label className="ml-auto flex min-h-11 items-center gap-2 text-xs text-[#aaa2b4]">Poll length
          <select value={pollDurationHours} onChange={(event) => setPollDurationHours(Number(event.target.value))} aria-label="Poll duration" data-testid="poll-duration"
            className="rounded-full border border-white/[.07] bg-[#221d2b] px-3 py-2 text-xs text-[#e1d9e8] outline-none">
            <option value={6}>6 hours</option><option value={24}>1 day</option><option value={72}>3 days</option><option value={168}>7 days</option>
          </select>
        </label>
      </div>
      <p className="mt-1 text-[11px] leading-5 text-[#857d8e]">Votes are anonymous. You can change your answer until the poll closes.</p>
    </fieldset>}
    {warning && <p className="mt-3 text-xs text-[#e5a6d0]">A content note will be attached so people can choose before opening.</p>}
     {mediaError && <p role="alert" className="mt-3 text-xs text-[#ff9caa]">{mediaError}</p>}
     {createPost.isPending && file && <div className="mt-3" role="status" aria-live="polite">
       <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-[#b9b1c5]">
         <span>{uploadProgress === 100 ? "Media uploaded · Publishing post…" : "Uploading media…"}</span>
         {uploadProgress !== null && <span>{uploadProgress}%</span>}
       </div>
       <div role="progressbar" aria-label="Media upload progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow={uploadProgress ?? 0} className="h-1.5 overflow-hidden rounded-full bg-white/10">
         <div className="h-full rounded-full bg-[#c7f36b] transition-[width] duration-200" style={{ width: `${uploadProgress ?? 0}%` }}/>
       </div>
     </div>}
    {message && !createPost.error && <p aria-live="polite" className="mt-3 text-xs text-[#c7f36b]">{message}</p>}
    {createPost.error && <p role="alert" className="mt-3 text-xs text-[#ff9caa]">{message || createPost.error.message || "Could not publish. Please try again."}</p>}
  </form>;
}
