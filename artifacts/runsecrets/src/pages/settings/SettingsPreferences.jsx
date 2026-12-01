import { useState } from "react";
import { Link } from "react-router-dom";
import { FiArrowLeft, FiBell, FiCheck, FiLock, FiShield, FiSliders, FiUserCheck, FiX } from "react-icons/fi";
import Avatar from "../../components/runsecrets/Avatar";
import {
  useAccountPreferences,
  useIncomingFollowRequests,
  useRespondToFollowRequest,
  useUpdateAccountPreferences,
} from "../../hooks/runsecrets";

const settingsLinks = [
  { to: "/settings", label: "Account", icon: FiLock },
  { to: "/settings/privacy", label: "Privacy", icon: FiShield },
  { to: "/settings/notifications", label: "Notifications", icon: FiBell },
  { to: "/settings/accessibility", label: "Accessibility", icon: FiSliders },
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
  const preferences = query.data || {};
  return <>
    <SettingsHeader active="/settings/privacy" title="Privacy & safety"
      description="Choose who can follow you and how sensitive posts appear."/>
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
  </>;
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
