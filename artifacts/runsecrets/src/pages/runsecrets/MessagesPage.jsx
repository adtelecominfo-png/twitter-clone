import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { FiArrowLeft, FiCheck, FiCornerUpLeft, FiFlag, FiImage, FiMessageCircle, FiMic, FiSearch, FiSend, FiSmile, FiStopCircle, FiTrash2, FiX } from "react-icons/fi";
import Avatar from "../../components/runsecrets/Avatar";
import { useAccountPreferences, useSession } from "../../hooks/runsecrets";
import { inspectPrivateMessageMedia, privateMessageMediaLabel } from "../../lib/private-message-media";
import {
  useDeletePrivateMessage,
  useMarkPrivateConversationRead,
  usePrivateConversationRealtime,
  usePrivateConversations,
  usePrivateMessageMedia,
  usePrivateMessages,
  usePrivateMessageRequests,
  useDirectProfile,
  useReportPrivateMessage,
  useRequestPrivateMessage,
  useRespondPrivateMessageRequest,
  useSendPrivateMessage,
  useTogglePrivateMessageReaction,
} from "../../hooks/runsecrets";

const shortDate = (value) => value ? new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
const MESSAGE_REACTIONS = ["💛", "😂", "😮", "😢", "🙌", "👀"];
const MAX_VOICE_SECONDS = 180;
const attachmentSummary = (message) => message?.body || privateMessageMediaLabel(message?.attachment_kind);
const durationLabel = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export default function MessagesPage() {
  const { conversationId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { profile } = useSession();
  const accountPreferences = useAccountPreferences();
  const showActivityStatus = !accountPreferences.isFetching && !accountPreferences.error
    && accountPreferences.data?.show_activity_status !== false;
  const privateRealtime = usePrivateConversationRealtime(conversationId, profile?.username, showActivityStatus);
  const navigate = useNavigate();
  const recipientId = searchParams.get("to");
  const directProfile = useDirectProfile(recipientId);
  const conversations = usePrivateConversations();
  const requests = usePrivateMessageRequests();
  const respond = useRespondPrivateMessageRequest();
  const request = useRequestPrivateMessage();
  const send = useSendPrivateMessage();
  const react = useTogglePrivateMessageReaction();
  const report = useReportPrivateMessage();
  const remove = useDeletePrivateMessage();
  const markRead = useMarkPrivateConversationRead();
  const messageQuery = usePrivateMessages(conversationId);
  const [messageBody, setMessageBody] = useState("");
  const [attachment, setAttachment] = useState(null);
  const [attachmentPreviewUrl, setAttachmentPreviewUrl] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [replyTo, setReplyTo] = useState(null);
  const [reactionMenuId, setReactionMenuId] = useState("");
  const [reportMessageId, setReportMessageId] = useState("");
  const [reportReason, setReportReason] = useState("");
  const [messageActionError, setMessageActionError] = useState("");
  const [messageActionNotice, setMessageActionNotice] = useState("");
  const [composerError, setComposerError] = useState("");
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState(searchParams.get("tab") === "requests" ? "requests" : "inbox");
  const [search, setSearch] = useState("");
  const listEnd = useRef(null);
  const lastReadId = useRef("");
  const mediaInput = useRef(null);
  const recorderRef = useRef(null);
  const microphoneRef = useRef(null);
  const recordingStartRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      recorderRef.current?.stop();
      microphoneRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    if (!attachment?.file) {
      setAttachmentPreviewUrl("");
      return undefined;
    }
    const url = URL.createObjectURL(attachment.file);
    setAttachmentPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [attachment]);

  useEffect(() => {
    if (!recording) return undefined;
    const interval = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - recordingStartRef.current) / 1000);
      setRecordingSeconds(elapsed);
      if (elapsed >= MAX_VOICE_SECONDS) recorderRef.current?.stop();
    }, 500);
    return () => window.clearInterval(interval);
  }, [recording]);

  useEffect(() => {
    setTab(searchParams.get("tab") === "requests" ? "requests" : "inbox");
  }, [searchParams]);

  const conversation = conversations.data?.find((item) => item.conversation_id === conversationId);
  const presenceLabel = privateRealtime.otherTyping
    ? "Typing…"
    : accountPreferences.isFetching ? "Checking activity status…"
      : accountPreferences.error ? "Status unavailable"
        : !showActivityStatus ? "Activity sharing off"
          : privateRealtime.otherOnline ? "Online now" : "Not currently online";
  const messages = messageQuery.data || [];
  const messageMediaQuery = usePrivateMessageMedia(conversationId, messages);
  const incoming = requests.data?.filter((item) => item.recipient_id === profile?.id && item.status === "pending") || [];
  const outgoing = requests.data?.filter((item) => item.sender_id === profile?.id && item.status === "pending") || [];
  const pendingIncomingCount = incoming.length;
  const lastIncoming = [...messages].reverse().find((item) => item.sender_id !== profile?.id && !item.deleted_at);
  const visibleMessages = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return term ? messages.filter((item) => item.body?.toLocaleLowerCase().includes(term)) : messages;
  }, [messages, search]);

  useEffect(() => {
    if (!conversationId || !lastIncoming?.id || lastReadId.current === lastIncoming.id) return;
    lastReadId.current = lastIncoming.id;
    markRead.mutate({ conversationId });
  }, [conversationId, lastIncoming?.id]);

  useEffect(() => {
    if (!conversationId || !messages.length) return;
    listEnd.current?.scrollIntoView({ block: "end" });
  }, [conversationId, messages.at(-1)?.id]);

  useEffect(() => {
    setReplyTo(null);
    setReactionMenuId("");
    setReportMessageId("");
    setReportReason("");
    setMessageActionError("");
    setMessageActionNotice("");
    setMessageBody("");
    setAttachment(null);
    setUploadProgress(0);
    recorderRef.current?.stop();
  }, [conversationId]);

  const submitRequest = async (event) => {
    event.preventDefault();
    setComposerError("");
    setNotice("");
    try {
      const result = await request.mutateAsync({ profileId: recipientId, body: messageBody });
      setMessageBody("");
      if (result?.conversation_id) {
        navigate(`/messages/${result.conversation_id}`);
      } else if (result?.incoming) {
        setNotice("They already sent you a request. Accept it from Message requests to start chatting.");
        setSearchParams({ tab: "requests" });
      } else {
        setNotice(result?.already_sent ? "Your request is still waiting for a reply." : "Message request sent. You can chat after they accept.");
        setSearchParams({ tab: "requests" });
      }
    } catch (error) {
      setComposerError(error?.message || "Your message request could not be sent.");
    }
  };

  const submitMessage = async (event) => {
    event.preventDefault();
    if ((!messageBody.trim() && !attachment) || !conversationId || recording) return;
    privateRealtime.sendTyping(false);
    setComposerError("");
    try {
      await send.mutateAsync({
        conversationId,
        body: messageBody.trim(),
        replyToId: replyTo?.id || null,
        attachment: attachment?.file || null,
        onUploadProgress: setUploadProgress,
      });
      setMessageBody("");
      setAttachment(null);
      setUploadProgress(0);
      setReplyTo(null);
    } catch (error) {
      setComposerError(error?.message || "Your message could not be sent. The draft is still here.");
    }
  };

  const chooseAttachment = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const media = inspectPrivateMessageMedia(file);
      setAttachment({ file, kind: media.kind });
      setComposerError("");
    } catch (error) {
      setComposerError(error?.message || "That file cannot be attached.");
    }
  };

  const stopVoiceRecording = () => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  };

  const startVoiceRecording = async () => {
    setComposerError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder === "undefined") {
      setComposerError("Voice recording is not available in this browser. Try a supported mobile or desktop browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const supportedTypes = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"];
      const mimeType = supportedTypes.find((type) => window.MediaRecorder.isTypeSupported?.(type));
      const recorder = mimeType
        ? new window.MediaRecorder(stream, { mimeType })
        : new window.MediaRecorder(stream);
      const chunks = [];
      microphoneRef.current = stream;
      recorderRef.current = recorder;
      recorder.addEventListener("dataavailable", (event) => {
        if (event.data?.size) chunks.push(event.data);
      });
      recorder.addEventListener("stop", () => {
        stream.getTracks().forEach((track) => track.stop());
        if (microphoneRef.current === stream) microphoneRef.current = null;
        if (recorderRef.current === recorder) recorderRef.current = null;
        if (!mountedRef.current) return;
        setRecording(false);
        const canonicalMime = (recorder.mimeType || "audio/webm").split(";")[0].toLowerCase();
        const extension = canonicalMime === "audio/mp4" ? "m4a" : canonicalMime === "audio/ogg" ? "ogg" : "webm";
        const blob = new Blob(chunks, { type: canonicalMime });
        const voiceFile = new File([blob], `voice-note.${extension}`, { type: canonicalMime });
        try {
          inspectPrivateMessageMedia(voiceFile, "voice");
          setAttachment({ file: voiceFile, kind: "voice" });
          setComposerError("");
        } catch (error) {
          setComposerError(error?.message || "This voice note could not be attached.");
        }
      }, { once: true });
      recordingStartRef.current = Date.now();
      setRecordingSeconds(0);
      recorder.start(500);
      setRecording(true);
    } catch {
      microphoneRef.current?.getTracks().forEach((track) => track.stop());
      microphoneRef.current = null;
      setComposerError("Microphone access was blocked. Allow microphone access and try again.");
    }
  };

  const toggleReaction = async (messageId, emoji) => {
    setComposerError("");
    try {
      await react.mutateAsync({ messageId, emoji });
      setReactionMenuId("");
    } catch (error) {
      setComposerError(error?.message || "That reaction could not be saved.");
    }
  };

  const submitMessageReport = async (event, messageId) => {
    event.preventDefault();
    setMessageActionError("");
    setMessageActionNotice("");
    try {
      await report.mutateAsync({ messageId, reason: reportReason.trim() });
      setReportReason("");
      setReportMessageId("");
      setMessageActionNotice("Report sent privately to the RUNSecrets safety team.");
    } catch (error) {
      setMessageActionError(error?.message || "That message could not be reported.");
    }
  };

  const respondToRequest = async (requestId, accept) => {
    setComposerError("");
    try {
      const newConversationId = await respond.mutateAsync({ requestId, accept });
      if (accept && newConversationId) navigate(`/messages/${newConversationId}`);
    } catch (error) {
      setComposerError(error?.message || "That request could not be updated.");
    }
  };

  const deleteMessage = async (messageId) => {
    if (!window.confirm("Delete this message for both students?")) return;
    setComposerError("");
    try {
      const result = await remove.mutateAsync({ messageId });
      if (result?.cleanupPending) {
        setMessageActionNotice("The message is deleted. Its private media could not be removed, but is no longer available in the conversation.");
      }
    } catch (error) {
      setComposerError(error?.message || "That message could not be deleted.");
    }
  };

  if (conversationId) {
    return <section className="messages-page messages-thread-page">
       <header className="messages-thread-header">
        <Link to="/messages" aria-label="Back to messages" className="messages-back"><FiArrowLeft/></Link>
        {conversation ? <>
          <Avatar profile={{ username: conversation.other_username, display_name: conversation.other_display_name, avatar_seed: conversation.other_avatar_seed }} size="sm"/>
           <div className="messages-thread-identity">
             <Link to={`/profile/${conversation.other_username}`} className="min-w-0 truncate text-sm font-bold text-[#e9e3ef]">
               {conversation.other_display_name || conversation.other_username}
             </Link>
             <span className={`messages-presence ${privateRealtime.otherOnline ? "online" : ""}`} data-testid="private-presence-status" aria-live="polite">
               <i aria-hidden="true"/>{presenceLabel}
             </span>
           </div>
        </> : <div className="flex-1 text-sm font-bold text-[#e9e3ef]">{conversations.isLoading ? "Loading conversation…" : "Private conversation"}</div>}
      </header>
      {conversation && <div className="messages-search"><FiSearch aria-hidden="true"/><input value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search messages in this conversation" placeholder="Search this conversation"/></div>}
      {messageQuery.error && <div role="alert" className="messages-error">This conversation is unavailable. It may have been blocked or removed.</div>}
      {messageMediaQuery.error && <div role="alert" className="messages-error">A private attachment could not be opened. Refresh the conversation and try again.</div>}
      {conversations.error && <div role="alert" className="messages-error">Your conversations could not be loaded. Try refreshing the page.</div>}
      {conversation && <div className="messages-thread" aria-label="Private messages">
        {messageQuery.isLoading && !messages.length && <p className="messages-empty">Loading your conversation…</p>}
        {!messageQuery.isLoading && !messageQuery.error && !visibleMessages.length && <p className="messages-empty">{search ? "No messages match that search." : "This is the start of your private conversation."}</p>}
        {visibleMessages.map((item) => {
          const mine = item.sender_id === profile?.id;
          const replySender = item.reply_to?.sender_id === profile?.id ? "You" : conversation?.other_display_name || conversation?.other_username || "Student";
          return <article key={item.id} data-testid={`private-message-${item.id}`} className={`message-line ${mine ? "mine" : "theirs"}`}>
            <div className="message-bubble">
              {!mine && <p className="message-author">{item.sender?.display_name || item.sender?.username}</p>}
              {item.reply_to_id && <button type="button" className="message-reply-preview"
                onClick={() => document.getElementById(`private-message-${item.reply_to_id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
                aria-label="Jump to the message this reply refers to">
                <strong>{replySender}</strong>
                <span>{item.reply_to?.deleted_at ? "Message deleted" : attachmentSummary(item.reply_to)}</span>
              </button>}
              {item.deleted_at && <p className="message-deleted">Message deleted</p>}
              {!item.deleted_at && item.body && <p className="whitespace-pre-wrap break-words">{item.body}</p>}
              {!item.deleted_at && item.attachment_path && (messageMediaQuery.data?.[item.attachment_path]
                ? <div className="private-message-media">
                  {item.attachment_kind === "photo" && <img src={messageMediaQuery.data[item.attachment_path]} alt="Private message photo" loading="lazy"/>}
                  {item.attachment_kind === "video" && <video src={messageMediaQuery.data[item.attachment_path]} controls playsInline preload="metadata" aria-label="Private message video"/>}
                  {item.attachment_kind === "voice" && <div className="private-message-voice"><span><FiMic aria-hidden="true"/>Voice note</span>
                    <audio src={messageMediaQuery.data[item.attachment_path]} controls preload="metadata" aria-label="Private voice note"/></div>}
                </div>
                : <p className="message-media-loading">Loading private {privateMessageMediaLabel(item.attachment_kind).toLowerCase()}…</p>)}
               <div className="message-meta"><time dateTime={item.created_at}>{shortDate(item.created_at)}</time>{mine && !item.deleted_at && <span className="message-delivery" aria-label={item.delivered_at ? "Delivered" : "Sent"}>{item.delivered_at ? <><FiCheck aria-hidden="true"/>Delivered</> : "Sent"}</span>}{mine && !item.deleted_at && <button type="button" aria-label="Delete message" title="Delete for both students" disabled={remove.isPending} onClick={() => deleteMessage(item.id)}><FiTrash2/></button>}</div>
              {!item.deleted_at && <>
                {item.reactions?.length > 0 && <div className="message-reactions" aria-label="Message reactions">
                  {item.reactions.map((reaction) => <button type="button" key={reaction.emoji}
                    aria-pressed={reaction.viewerReacted} data-message-reaction={item.id} data-emoji={reaction.emoji}
                    disabled={react.isPending} onClick={() => toggleReaction(item.id, reaction.emoji)}>
                    <span>{reaction.emoji}</span><span>{reaction.count}</span>
                  </button>)}
                </div>}
                <div className="message-actions">
                  <button type="button" data-testid={`message-reply-${item.id}`} onClick={() => { setReplyTo(item); setComposerError(""); }}>
                    <FiCornerUpLeft aria-hidden="true"/> Reply
                  </button>
                  <button type="button" data-testid={`message-reaction-menu-${item.id}`} aria-expanded={reactionMenuId === item.id}
                    onClick={() => setReactionMenuId((current) => current === item.id ? "" : item.id)}>
                    <FiSmile aria-hidden="true"/> React
                  </button>
                  {!mine && <button type="button" data-testid={`message-report-${item.id}`} aria-expanded={reportMessageId === item.id}
                    onClick={() => {
                      const opening = reportMessageId !== item.id;
                      setReportMessageId(opening ? item.id : "");
                      setReportReason("");
                      setMessageActionError("");
                      setMessageActionNotice("");
                    }}>
                    <FiFlag aria-hidden="true"/> Report
                  </button>}
                </div>
                {reactionMenuId === item.id && <div role="group" aria-label="Choose a message reaction" className="message-reaction-picker">
                  {MESSAGE_REACTIONS.map((emoji) => <button type="button" key={emoji} data-message-reaction={item.id} data-emoji={emoji}
                    aria-label={`React ${emoji}`} disabled={react.isPending} onClick={() => toggleReaction(item.id, emoji)}>{emoji}</button>)}
                </div>}
                {reportMessageId === item.id && <form className="message-report-form" onSubmit={(event) => submitMessageReport(event, item.id)}>
                  <label htmlFor={`report-message-${item.id}`}>What should the safety team know?</label>
                  <textarea id={`report-message-${item.id}`} required maxLength={1000} rows={3} value={reportReason}
                    onChange={(event) => setReportReason(event.target.value)} placeholder="Explain why this message is concerning."/>
                  <div><button type="button" onClick={() => { setReportMessageId(""); setReportReason(""); }}>Cancel</button>
                    <button type="submit" disabled={!reportReason.trim() || report.isPending}>{report.isPending ? "Sending…" : "Send report"}</button></div>
                </form>}
              </>}
            </div>
          </article>;
        })}
        <div ref={listEnd}/>
      </div>}
      {conversation && <form onSubmit={submitMessage} className="message-composer">
        {replyTo && <div className="message-replying">
          <div><strong>Replying to {replyTo.sender_id === profile?.id ? "your message" : conversation.other_display_name || conversation.other_username}</strong>
            <span>{attachmentSummary(replyTo)}</span></div>
          <button type="button" aria-label="Cancel reply" onClick={() => setReplyTo(null)}><FiX/></button>
        </div>}
        {messageActionError && <p role="alert" className="messages-error">{messageActionError}</p>}
        {messageActionNotice && <p role="status" className="messages-notice">{messageActionNotice}</p>}
        {attachment && <div className="message-attachment-preview">
          {attachmentPreviewUrl && attachment.kind === "photo" && <img src={attachmentPreviewUrl} alt="Selected private photo preview"/>}
          {attachmentPreviewUrl && attachment.kind === "video" && <video src={attachmentPreviewUrl} controls playsInline preload="metadata" aria-label="Selected private video preview"/>}
          {attachmentPreviewUrl && attachment.kind === "voice" && <audio src={attachmentPreviewUrl} controls aria-label="Recorded voice note preview"/>}
          <span>{privateMessageMediaLabel(attachment.kind)} ready to send</span>
          <button type="button" aria-label="Remove selected attachment" disabled={send.isPending}
            onClick={() => { setAttachment(null); setUploadProgress(0); }}><FiX/></button>
        </div>}
        <label className="sr-only" htmlFor="private-message-draft">Write a private message</label>
        <textarea id="private-message-draft" value={messageBody} maxLength={4000} rows={2}
          onChange={(event) => { const value = event.target.value; setMessageBody(value); privateRealtime.sendTyping(Boolean(value.trim())); }}
          onBlur={() => privateRealtime.sendTyping(false)}
          placeholder="Write a private message…" className="field min-h-12 min-w-0 flex-1 resize-y px-3 py-2.5 text-sm"/>
        <div className="message-attachment-tools">
          <input ref={mediaInput} id="private-message-media" className="sr-only" type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"
            aria-label="Choose a private photo or video" disabled={send.isPending || recording} onChange={chooseAttachment}/>
          <label htmlFor="private-message-media" className={`message-attachment-button ${send.isPending || recording ? "is-disabled" : ""}`}>
            <FiImage aria-hidden="true"/>Photo/video
          </label>
          {recording
            ? <button type="button" className="message-attachment-button is-recording" onClick={stopVoiceRecording} aria-label="Stop voice recording">
              <FiStopCircle aria-hidden="true"/>Stop {durationLabel(recordingSeconds)}
            </button>
            : <button type="button" className="message-attachment-button" onClick={startVoiceRecording}
              disabled={send.isPending || Boolean(attachment)} aria-label="Record voice note"><FiMic aria-hidden="true"/>Voice note</button>}
          <span className="message-attachment-hint">Photos 5 MB · videos 50 MB · voice up to 3 min</span>
        </div>
        {send.isPending && attachment && <div className="message-upload-progress" role="progressbar"
          aria-label="Uploading private attachment" aria-valuemin="0" aria-valuemax="100" aria-valuenow={uploadProgress}>
          <span style={{ width: `${uploadProgress}%` }}/><small>{uploadProgress >= 100 ? "Sending…" : `Uploading ${uploadProgress}%`}</small>
        </div>}
        <button type="submit" aria-label="Send private message" disabled={(!messageBody.trim() && !attachment) || send.isPending || recording} className="message-send">
          <FiSend/>{send.isPending ? attachment ? "Uploading…" : "Sending…" : "Send"}
        </button>
        {composerError && <p role="alert" className="messages-error">{composerError}</p>}
      </form>}
      {!conversation && !conversations.isLoading && <div className="messages-empty"><p>This conversation is not available.</p><Link to="/messages" className="mt-3 inline-block text-xs font-bold text-[#c9adff]">Back to messages</Link></div>}
    </section>;
  }

  if (recipientId) {
    const target = directProfile.data;
    return <section className="messages-page">
      <header className="messages-page-heading"><Link to={target?.username ? `/profile/${target.username}` : "/explore"} className="messages-back" aria-label="Back to profile"><FiArrowLeft/></Link><div><h1 className="font-display">New message</h1><p>Start with a request. Your anonymous identities stay on screen.</p></div></header>
      {directProfile.isLoading && <p className="messages-empty">Finding this campus account…</p>}
      {directProfile.error && <p role="alert" className="messages-error">That campus account could not be opened.</p>}
      {target && <div className="messages-new-recipient"><Avatar profile={target} size="md"/><div><strong>{target.display_name || target.username}</strong><small>@{target.username}</small></div></div>}
      {notice && <p role="status" className="messages-notice">{notice}</p>}
      {target && <form onSubmit={submitRequest} className="message-request-form">
        <label htmlFor="first-private-message">Your first message</label>
        <textarea id="first-private-message" data-testid="first-private-message" value={messageBody} maxLength={4000} required rows={5}
          onChange={(event) => setMessageBody(event.target.value)} placeholder="Say hi without sharing your real identity…"
          className="field mt-2 w-full resize-y px-3 py-3 text-sm"/>
        <p className="mt-2 text-[11px] text-[#898293]">{messageBody.length}/4,000 · They can accept or decline your request.</p>
        <button type="submit" disabled={!messageBody.trim() || request.isPending} className="message-send mt-4"><FiSend/>{request.isPending ? "Sending…" : "Send request"}</button>
        {composerError && <p role="alert" className="messages-error">{composerError}</p>}
      </form>}
    </section>;
  }

  return <section className="messages-page">
    <header className="messages-page-heading"><div><h1 className="font-display">Messages</h1><p>Private conversations between anonymous campus accounts.</p></div><span className="messages-request-count">{pendingIncomingCount}</span></header>
    <div className="messages-tabs" role="tablist" aria-label="Messages sections">
      <button type="button" role="tab" aria-selected={tab === "inbox"} onClick={() => { setTab("inbox"); setSearchParams({}); }}>Inbox</button>
      <button type="button" role="tab" aria-selected={tab === "requests"} onClick={() => { setTab("requests"); setSearchParams({ tab: "requests" }); }}>Requests{pendingIncomingCount ? ` · ${pendingIncomingCount}` : ""}</button>
    </div>
    {(requests.error || conversations.error) && <p role="alert" className="messages-error">Messages could not be loaded. Refresh and try again.</p>}
    {tab === "inbox" && <>
      {conversations.isLoading && <p className="messages-empty">Loading private conversations…</p>}
      {!conversations.isLoading && !conversations.error && !conversations.data?.length && <div className="messages-empty"><FiMessageCircle size={25}/><h2 className="font-display mt-3 text-lg font-extrabold">No conversations yet</h2><p>Visit an anonymous profile and choose Message to start a request.</p></div>}
      {(conversations.data || []).map((item) => <Link key={item.conversation_id} to={`/messages/${item.conversation_id}`} className="message-conversation-row">
        <Avatar profile={{ username: item.other_username, display_name: item.other_display_name, avatar_seed: item.other_avatar_seed }} size="md"/>
        <span className="min-w-0 flex-1"><strong className="block truncate">{item.other_display_name || item.other_username}</strong><small className="mt-1 block truncate">{item.last_message_body || "Conversation started"}</small></span>
        <span className="message-row-meta">{item.unread_count > 0 && <b>{item.unread_count}</b>}<time>{shortDate(item.last_message_at)}</time></span>
      </Link>)}
    </>}
    {tab === "requests" && <>
      {requests.isLoading && <p className="messages-empty">Checking for message requests…</p>}
      {!requests.isLoading && !requests.error && !incoming.length && !outgoing.length && <p className="messages-empty">No message requests right now.</p>}
      {incoming.length > 0 && <h2 className="messages-section-title">Waiting for you</h2>}
      {incoming.map((item) => <article key={item.id} data-testid={`message-request-${item.id}`} className="message-request-row">
        <div className="message-request-person"><Avatar profile={item.sender} size="sm"/><div><strong>{item.sender?.display_name || item.sender?.username}</strong><small>@{item.sender?.username} · {shortDate(item.created_at)}</small></div></div>
        <p className="message-request-copy">{item.first_message}</p>
        <div className="message-request-actions">
          <button type="button" data-message-request-ignore={item.id} disabled={respond.isPending} onClick={() => respondToRequest(item.id, false)} className="message-decline"><FiX/>Ignore</button>
          <button type="button" data-message-request-accept={item.id} disabled={respond.isPending} onClick={() => respondToRequest(item.id, true)} className="message-accept"><FiCheck/>Accept</button>
        </div>
      </article>)}
      {outgoing.length > 0 && <h2 className="messages-section-title">You sent</h2>}
      {outgoing.map((item) => <article key={item.id} className="message-request-row">
        <div className="message-request-person"><Avatar profile={item.recipient} size="sm"/><div><strong>{item.recipient?.display_name || item.recipient?.username}</strong><small>@{item.recipient?.username} · {shortDate(item.created_at)}</small></div></div>
        <p className="message-request-copy">{item.first_message}</p>
        <p className="message-pending-label">Waiting for them to accept</p>
      </article>)}
      {composerError && <p role="alert" className="messages-error">{composerError}</p>}
    </>}
  </section>;
}
