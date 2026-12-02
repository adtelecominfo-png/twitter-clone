import { useState } from "react";
import { Link } from "react-router-dom";
import { FiArrowLeft, FiBell, FiCheck, FiLock, FiShield, FiSliders, FiUserCheck, FiVolumeX, FiX } from "react-icons/fi";
import Avatar from "../../components/runsecrets/Avatar";
import {
  useAccountPreferences,
  useIncomingFollowRequests,
  useMySchoolVerificationStatus,
  useRespondToFollowRequest,
  useSetUserSafetyRelation,
  useSubmitStudentVerification,
  useUpdateAccountPreferences,
  useUserSafetyList,
} from "../../hooks/runsecrets";

const settingsLinks = [
  { to: "/settings", label: "Account", icon: FiLock },
  { to: "/settings/privacy", label: "Privacy", icon: FiShield },
  { to: "/settings/notifications", label: "Notifications", icon: FiBell },
  { to: "/settings/accessibility", label: "Accessibility", icon: FiSliders },
  { to: "/settings/verification", label: "Campus verification", icon: FiUserCheck },
];

export function SettingsNavigation({ active = "/settings" }) {
  return <nav className="settings-nav" aria-label="Settings sections">
    {settingsLinks.map(({ to, label, icon: Icon }) => (
      <Link key={to} to={to} aria-current={active === to ? "page" : undefined}
        className={`settings-nav-link ${active === to ? "active" : ""}`}>
        <Icon aria-hidden="true"/><span>{label}</span>
      </Link>
    ))}
  </nav>;
}

function SettingsHeader({ title, description, active }) {
  return <>
    <header className="reference-page-header settings-page-heading">
      <Link to="/settings" className="settings-back-link"><FiArrowLeft/>Settings</Link>
      <h1 className="font-display">{title}</h1>
      <p>{description}</p>
    </header>
    <SettingsNavigation active={active}/>
  </>;
}

function PreferenceToggle({ label, description, checked, disabled, onChange }) {
  return <div className="preference-toggle-row">
    <span className="preference-toggle-copy">
      <strong>{label}</strong><small>{description}</small>
    </span>
    <button type="button" role="switch" aria-checked={Boolean(checked)}
      aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={`preference-switch ${checked ? "checked" : ""}`}>
      <span/>
    </button>
  </div>;
}

function PreferenceStatus({ query, mutation, error }) {
  if (query.isLoading) return <p className="settings-status">Loading your private preferences…</p>;
  if (query.error) return <p role="alert" className="settings-error">Your preferences could not be loaded. Refresh and try again.</p>;
  if (error) return <p role="alert" className="settings-error">{error}</p>;
  if (mutation.isPending) return <p role="status" className="settings-status">Saving your change…</p>;
  if (mutation.isSuccess) return <p role="status" className="settings-status">Saved to your account.</p>;
  return null;
}

function usePreferenceEditor() {
  const query = useAccountPreferences();
  const mutation = useUpdateAccountPreferences();
  const [error, setError] = useState("");
  const change = async (key, value) => {
    setError("");
    try {
      await mutation.mutateAsync({ [key]: value });
    } catch (err) {
      setError(err?.message || "That change could not be saved.");
    }
  };
  return { query, mutation, error, change };
}

export function PrivacySettingsPage() {
  const { query, mutation, error, change } = usePreferenceEditor();
  const requests = useIncomingFollowRequests();
  const respond = useRespondToFollowRequest();
  const blocked = useUserSafetyList("blocked");
  const muted = useUserSafetyList("muted");
  const unblock = useSetUserSafetyRelation("blocked");
  const unmute = useSetUserSafetyRelation("muted");
  const preferences = query.data || {};
  return <>
    <SettingsHeader active="/settings/privacy" title="Privacy & safety"
      description="Control who can follow you, and which accounts appear in your space."/>
    <section className="settings-panel">
      <h2>Who gets in</h2>
      <PreferenceToggle label="Protect my posts"
        description="Only approved followers can see your posts, replies, and their public interactions."
        checked={preferences.private_account} disabled={query.isLoading || mutation.isPending}
        onChange={(value) => change("private_account", value)}/>
      <p className="settings-explainer">Your anonymous handle and basic profile remain public. New followers need your approval. Existing followers stay approved until you remove them. Turning privacy on does not undo screenshots or public image links shared earlier; new images use restricted storage.</p>
      <PreferenceToggle label="Show sensitive posts automatically"
        description="When off, posts with a content note stay covered until you choose to open them."
        checked={preferences.show_sensitive_content} disabled={query.isLoading || mutation.isPending}
        onChange={(value) => change("show_sensitive_content", value)}/>
      <PreferenceStatus query={query} mutation={mutation} error={error}/>
    </section>
    <section className="settings-panel">
      <h2>Private messages</h2>
      <label className="preference-select-row">
        <span className="preference-toggle-copy"><strong>Who can start a message request?</strong><small>Existing accepted conversations stay open unless you block or mute someone.</small></span>
        <select aria-label="Who can start a message request" value={preferences.message_permission || "everyone"}
          disabled={query.isLoading || mutation.isPending}
          onChange={(event) => change("message_permission", event.target.value)}
          className="max-w-full rounded-full border border-white/10 bg-[#211c29] px-3 py-2 text-xs font-bold text-[#e4dceb]">
          <option value="everyone">Anyone</option><option value="following">People I follow</option><option value="none">No one</option>
        </select>
      </label>
      <PreferenceToggle label="Show when I'm online"
        description="Turn this off to hide your online status and stop seeing other students’ status."
        checked={preferences.show_activity_status} disabled={query.isLoading || mutation.isPending}
        onChange={(value) => change("show_activity_status", value)}/>
      <PreferenceStatus query={query} mutation={mutation} error={error}/>
    </section>
    <section className="settings-panel">
      <h2>Stories</h2>
      <label className="preference-select-row">
        <span className="preference-toggle-copy"><strong>Who can view my stories?</strong><small>Private accounts still limit stories to approved followers.</small></span>
        <select aria-label="Who can view my stories" value={preferences.story_visibility || "everyone"}
          disabled={query.isLoading || mutation.isPending}
          onChange={(event) => change("story_visibility", event.target.value)}
          className="max-w-full rounded-full border border-white/10 bg-[#211c29] px-3 py-2 text-xs font-bold text-[#e4dceb]">
          <option value="everyone">Everyone on RUNSecrets</option><option value="followers">My followers</option>
        </select>
      </label>
      <PreferenceStatus query={query} mutation={mutation} error={error}/>
    </section>
    <section className="settings-panel">
      <div className="settings-panel-heading"><div><h2>Follow requests</h2><p>Approve requests before someone can see protected posts.</p></div><span className="settings-count">{requests.data?.length || 0}</span></div>
      {requests.isLoading && <p className="settings-status">Checking for requests…</p>}
      {requests.error && <p role="alert" className="settings-error">Follow requests could not be loaded. Please retry.</p>}
      {!requests.isLoading && !requests.error && !requests.data?.length && <p className="settings-empty">No requests right now.</p>}
      {requests.data?.map((item) => <article className="follow-request-row" key={item.id}>
        <Avatar profile={item.requester} size="sm"/>
        <div className="follow-request-person"><strong>{item.requester?.display_name || item.requester?.username}</strong><small title={`@${item.requester?.username}`}>@{item.requester?.username}</small></div>
        <button type="button" aria-label={`Approve ${item.requester?.username}`} title="Approve"
          className="follow-request-action approve" disabled={respond.isPending}
          onClick={() => respond.mutate({ requestId: item.id, accept: true })}><FiCheck/></button>
        <button type="button" aria-label={`Ignore ${item.requester?.username}`} title="Ignore"
          className="follow-request-action" disabled={respond.isPending}
          onClick={() => respond.mutate({ requestId: item.id, accept: false })}><FiX/></button>
      </article>)}
      {respond.error && <p role="alert" className="settings-error">That request could not be updated. Refresh and try again.</p>}
    </section>
    <SafetyAccountList kind="blocked" title="Blocked accounts" description="They can’t see your profile or posts. Blocking also removes follow links and pending requests." query={blocked} mutation={unblock} actionLabel="Unblock" empty="No blocked accounts."/>
    <SafetyAccountList kind="muted" title="Muted accounts" description="Their posts and replies are hidden from your feed. They are not notified." query={muted} mutation={unmute} actionLabel="Unmute" empty="No muted accounts."/>
  </>;
}

function SafetyAccountList({ kind, title, description, query, mutation, actionLabel, empty }) {
  const [error, setError] = useState("");
  const Icon = kind === "blocked" ? FiShield : FiVolumeX;
  const remove = async (profileId) => {
    setError("");
    try {
      await mutation.mutateAsync({ profileId, enabled: false });
    } catch (err) {
      setError(err?.message || `Could not ${actionLabel.toLowerCase()} this account.`);
    }
  };
  return <section className="settings-panel" data-testid={`section-${kind}-accounts`}>
    <div className="settings-panel-heading"><div><h2 className="flex items-center gap-2"><Icon aria-hidden="true"/>{title}</h2><p>{description}</p></div><span className="settings-count">{query.data?.length || 0}</span></div>
    {query.isLoading && <p className="settings-status">Loading your private list…</p>}
    {query.error && <p role="alert" className="settings-error">This list could not be loaded. Refresh and try again.</p>}
    {!query.isLoading && !query.error && !query.data?.length && <p className="settings-empty">{empty}</p>}
    {query.data?.map((person) => {
      return <article key={person.profile_id} className="follow-request-row gap-3" data-testid={`row-${kind}-account-${person.profile_id}`}>
        <Avatar profile={person} size="sm"/>
        <span className="follow-request-person min-w-0 flex-1">
          <strong className="block truncate">{person?.display_name || person?.username || "Student account"}</strong>
          {person?.username && <small className="block truncate">@{person.username}</small>}
        </span>
        <button type="button" data-testid={`button-${actionLabel.toLowerCase()}-${person.profile_id}`}
          disabled={mutation.isPending} onClick={() => remove(person.profile_id)}
          className="pill-button min-h-11 shrink-0 rounded-full border border-white/10 px-3 py-2 text-xs font-bold text-[#d5c9e7] hover:bg-white/[.06] disabled:opacity-50">
          {mutation.isPending ? "Saving…" : actionLabel}
        </button>
      </article>;
    })}
    {(error || mutation.error) && <p role="alert" className="settings-error">{error || mutation.error?.message || `Could not update ${title.toLowerCase()}.`}</p>}
  </section>;
}

export function NotificationSettingsPage() {
  const { query, mutation, error, change } = usePreferenceEditor();
  const preferences = query.data || {};
  return <>
    <SettingsHeader active="/settings/notifications" title="Notifications"
      description="Choose which activity should reach your inbox."/>
    <section className="settings-panel">
      <h2>Social activity</h2>
      <p className="settings-panel-intro">These choices control in-app notifications. Security and moderation notices are kept separate.</p>
      <PreferenceToggle label="Likes" description="When someone likes your post."
        checked={preferences.notify_likes} disabled={query.isLoading || mutation.isPending}
        onChange={(value) => change("notify_likes", value)}/>
      <PreferenceToggle label="Replies" description="When someone replies to your post or comment."
        checked={preferences.notify_comments} disabled={query.isLoading || mutation.isPending}
        onChange={(value) => change("notify_comments", value)}/>
      <PreferenceToggle label="Follows and requests" description="When someone follows you or requests to follow."
        checked={preferences.notify_follows} disabled={query.isLoading || mutation.isPending}
        onChange={(value) => change("notify_follows", value)}/>
      <PreferenceToggle label="Reposts" description="When someone shares one of your posts."
        checked={preferences.notify_reposts} disabled={query.isLoading || mutation.isPending}
        onChange={(value) => change("notify_reposts", value)}/>
      <PreferenceToggle label="Private messages" description="When someone sends a message request or a new private message."
        checked={preferences.notify_messages} disabled={query.isLoading || mutation.isPending}
        onChange={(value) => change("notify_messages", value)}/>
      <PreferenceToggle label="Story replies and reactions" description="When someone responds to one of your temporary stories."
        checked={preferences.notify_stories} disabled={query.isLoading || mutation.isPending}
        onChange={(value) => change("notify_stories", value)}/>
      <PreferenceStatus query={query} mutation={mutation} error={error}/>
    </section>
  </>;
}

export function AccessibilitySettingsPage() {
  const { query, mutation, error, change } = usePreferenceEditor();
  const preferences = query.data || {};
  return <>
    <SettingsHeader active="/settings/accessibility" title="Accessibility"
      description="Make the interface easier to use at your pace."/>
    <section className="settings-panel">
      <h2>Motion</h2>
      <PreferenceToggle label="Reduce motion"
        description="Turns off decorative movement and smooth scrolling in RUNSecrets."
        checked={preferences.reduce_motion} disabled={query.isLoading || mutation.isPending}
        onChange={(value) => change("reduce_motion", value)}/>
      <PreferenceStatus query={query} mutation={mutation} error={error}/>
    </section>
    <section className="settings-panel settings-note">
      <FiUserCheck aria-hidden="true"/>
      <p>RUNSecrets still follows your device’s text-size and contrast preferences where your browser supports them.</p>
    </section>
  </>;
}

export function SchoolVerificationPage() {
  const statusQuery = useMySchoolVerificationStatus();
  const submit = useSubmitStudentVerification();
  const [schoolEmail, setSchoolEmail] = useState("");
  const status = statusQuery.data?.status || "unverified";
  const isLocked = status === "pending" || status === "verified";
  const statusLabel = {
    unverified: "Not verified",
    pending: "Waiting for review",
    verified: "Verified student",
    rejected: "Not verified",
  }[status] || "Status unavailable";

  async function requestReview(event) {
    event.preventDefault();
    try {
      await submit.mutateAsync(schoolEmail);
      setSchoolEmail("");
    } catch {
      // Mutation errors are shown below without exposing database details.
    }
  }

  return <>
    <SettingsHeader active="/settings/verification" title="Campus verification"
      description="Request a manual check that you’re currently studying at your school."/>
    <section className="settings-panel">
      <div className="settings-panel-heading">
        <div><h2>Your student status</h2><p>This public badge confirms only that a reviewer approved your student request.</p></div>
        <span className={`verification-status-chip ${status}`}>{statusLabel}</span>
      </div>
      {statusQuery.isLoading && <p className="settings-status">Checking your status…</p>}
      {statusQuery.error && <p role="alert" className="settings-error">Your status could not be checked. Refresh and try again.</p>}
      {!statusQuery.isLoading && !statusQuery.error && status === "pending" && <p className="settings-explainer">Your request is in the private school-review queue. Your sign-in email and private messages are not shown to the reviewer.</p>}
      {!statusQuery.isLoading && !statusQuery.error && status === "verified" && <p className="settings-explainer">Your institution email was removed after review. Only your verified-student badge remains on your public profile.</p>}
      {!statusQuery.isLoading && !statusQuery.error && status === "rejected" && <p className="settings-explainer">The reviewer could not confirm the request. You can submit again seven days after the decision.</p>}
      {!statusQuery.isLoading && !statusQuery.error && !isLocked && <form onSubmit={requestReview} className="mt-5 space-y-3">
        <label className="block text-xs font-bold text-[#c5bdce]" htmlFor="school-verification-email">
          Email issued by your school
          <input id="school-verification-email" type="email" autoComplete="email" required maxLength={254}
            value={schoolEmail} onChange={(event) => setSchoolEmail(event.target.value)}
            className="field mt-2 w-full px-4 py-3 text-sm" placeholder="you@your-school.edu"/>
        </label>
        <p className="settings-explainer">A staff reviewer checks this address manually; RUNSecrets does not send a code or email. Entering it does not verify your status. We do not collect student ID documents, and we erase this school email once a decision is made.</p>
        {submit.error && <p role="alert" className="settings-error">{submit.error.message || "Your request could not be sent. Try again."}</p>}
        <button type="submit" disabled={submit.isPending || !schoolEmail.trim()}
          className="pill-button min-h-11 rounded-full bg-[#c7f36b] px-5 py-3 text-xs font-extrabold text-[#1b2011] disabled:opacity-50">
          {submit.isPending ? "Sending request…" : "Request review"}
        </button>
      </form>}
      {!statusQuery.isLoading && !statusQuery.error && statusQuery.data?.submitted_at && <p className="mt-4 text-[11px] text-[#898293]">Submitted {new Date(statusQuery.data.submitted_at).toLocaleDateString()}{statusQuery.data.reviewed_at ? ` · reviewed ${new Date(statusQuery.data.reviewed_at).toLocaleDateString()}` : ""}</p>}
    </section>
  </>;
}
