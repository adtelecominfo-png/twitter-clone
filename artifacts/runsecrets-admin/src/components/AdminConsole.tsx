import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Route, Switch, useLocation } from 'wouter';
import {
  Activity,
  ArrowUpRight,
  BadgeCheck,
  Ban,
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  FileSearch,
  Flag,
  Gauge,
  GraduationCap,
  LogOut,
  MessageSquareText,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type { AdminRole } from '@/lib/adminApi';
import {
  addReportNote,
  assignReport,
  clearAccountRestriction,
  loadAudit,
  loadModerators,
  loadReports,
  loadReportNotes,
  loadRestrictionAppeals,
  loadStudentVerificationQueue,
  loadSummary,
  resolveReport,
  resolveRestrictionAppeal,
  reviewStudentVerification,
  searchAccounts,
  setAccountRestriction,
  setContentVisibility,
  setModeratorRole,
  type AuditEvent,
  type Moderator,
  type ReportCase,
  type ReportNote,
  type RestrictionAppeal,
  type StudentAccount,
  type Summary,
  type StudentVerificationRequest,
} from '@/lib/adminApi';
import { supabase } from '@/lib/supabase';

export function AdminConsole({ role }: { role: AdminRole }) {
  return (
    <div className="console-frame">
      <ConsoleNavigation role={role} />
      <div className="console-main">
        <header className="console-topbar">
          <div className="mobile-brand">
            <img src={`${import.meta.env.BASE_URL}runsecrets.svg`} alt="" />
            <strong>RUN<span>Secrets</span></strong>
          </div>
          <div className="topbar-status"><span className="status-dot" /> MFA verified</div>
          <button
            className="button button-quiet topbar-signout"
            onClick={() => void supabase.auth.signOut()}
          >
            <LogOut size={16} /> <span>Sign out</span>
          </button>
        </header>
        <main className="page-wrap">
          <Switch>
            <Route path="/" component={() => role === 'school_reviewer' ? <SchoolVerificationQueue /> : <Dashboard />} />
            <Route path="/reports" component={() => role === 'school_reviewer' ? <RestrictedPage /> : <Reports role={role} />} />
            <Route path="/students" component={() => <Students role={role} />} />
            <Route path="/appeals" component={() => role === 'admin' ? <RestrictionAppealsPage /> : <RestrictedPage />} />
            <Route path="/activity" component={() => role === 'school_reviewer' ? <RestrictedPage /> : <ActivityPage />} />
            <Route path="/verification" component={() => role === 'moderator' ? <RestrictedPage /> : <SchoolVerificationQueue />} />
            <Route component={() => <NotFoundPage />} />
          </Switch>
        </main>
        <footer className="console-footer">
          RUNSecrets safety console <span>·</span> Every staff action is audited
        </footer>
      </div>
    </div>
  );
}

function ConsoleNavigation({ role }: { role: AdminRole }) {
  const [location] = useLocation();
  const links = role === 'school_reviewer' ? [
    { href: '/verification', title: 'Student verification', mobileTitle: 'Verify', Icon: GraduationCap },
  ] : [
    { href: '/', title: 'Overview', mobileTitle: 'Overview', Icon: Gauge },
    { href: '/reports', title: 'Report queue', mobileTitle: 'Reports', Icon: Flag },
    { href: '/students', title: 'Students & staff', mobileTitle: 'Students', Icon: Users },
    ...(role === 'admin' ? [
      { href: '/appeals', title: 'Restriction appeals', mobileTitle: 'Appeals', Icon: MessageSquareText },
      { href: '/verification', title: 'Student verification', mobileTitle: 'Verify', Icon: GraduationCap },
    ] : []),
    { href: '/activity', title: 'Audit activity', mobileTitle: 'Activity', Icon: Activity },
  ];
  return (
    <aside className="console-sidebar">
      <Link className="sidebar-brand" href="/">
        <img src={`${import.meta.env.BASE_URL}runsecrets.svg`} alt="" />
        <span>RUN<span>Secrets</span><small>SAFETY CONSOLE</small></span>
      </Link>
      <div className="workspace-pill"><ShieldCheck size={15} /> Private workspace</div>
      <p className="nav-label">WORKSPACE</p>
      <nav className="main-nav" aria-label="Admin navigation">
        {links.map(({ href, title, mobileTitle, Icon }) => (
          <Link key={href} className={`nav-link ${location === href ? 'active' : ''}`} href={href}>
            <Icon size={18} strokeWidth={1.9} /><span className="nav-desktop-title">{title}</span><span className="nav-mobile-title">{mobileTitle}</span>
            {location === href && <ChevronRight className="nav-chevron" size={15} />}
          </Link>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="role-card">
          <div className="role-avatar"><Shield size={17} /></div>
          <div><strong>{role === 'admin' ? 'Administrator' : role === 'school_reviewer' ? 'School reviewer' : 'Moderator'}</strong><span>Authenticator verified</span></div>
          <BadgeCheck size={16} className="role-check" />
        </div>
        <a className="public-site-link" href="/">Open student website <ArrowUpRight size={15} /></a>
      </div>
    </aside>
  );
}

function Dashboard() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [reports, setReports] = useState<ReportCase[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setLoading(true);
    setError('');
    try {
      const [nextSummary, nextReports] = await Promise.all([loadSummary(), loadReports()]);
      setSummary(nextSummary);
      setReports(nextReports.filter((item) => item.status === 'pending').slice(0, 4));
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void refresh(); }, []);

  return (
    <>
      <PageHeading
        eyebrow="SAFETY OVERVIEW"
        title="Good to see you."
        description="Review campus reports and keep the conversation safe."
        action={<button className="button button-quiet" onClick={() => void refresh()} disabled={loading}><RefreshCw size={15} /> Refresh</button>}
      />
      {error && <InlineError message={error} onRetry={() => void refresh()} />}
      <section className="metric-grid" aria-label="Community safety metrics">
        <Metric label="Pending reports" value={summary?.pending_reports} Icon={Flag} tone="lime" loading={loading} />
        <Metric label="Students" value={summary?.total_students} Icon={Users} loading={loading} />
        <Metric label="Posts today" value={summary?.posts_today} Icon={Activity} loading={loading} />
        <Metric label="Active restrictions" value={summary?.active_restrictions} Icon={ShieldAlert} tone="violet" loading={loading} />
      </section>
      <div className="dashboard-grid">
        <section className="panel">
          <div className="panel-heading">
            <div><p className="eyebrow">NEEDS A LOOK</p><h2>Open reports</h2></div>
            <Link href="/reports" className="inline-link">View queue <ArrowUpRight size={15} /></Link>
          </div>
          {loading && <LoadingRows />}
          {!loading && reports.length === 0 && <EmptyState Icon={ShieldCheck} title="You’re all caught up" copy="New reports will appear here when students ask for a review." />}
          {!loading && reports.map((report) => (
            <Link key={report.report_id} href="/reports" className="report-preview">
              <span className="report-icon"><CircleAlert size={17} /></span>
              <span className="report-preview-copy">
                <strong>{report.reason}</strong>
                 <small>{report.target_type === 'message'
                   ? `Private message by @${report.message_author_username ?? 'unknown'}`
                   : report.target_type === 'story'
                     ? `Story by @${report.story_author_username ?? 'unknown'}`
                     : report.post_author_username ? `Post by @${report.post_author_username}` : 'Reported post'} · {timeAgo(report.reported_at)}</small>
              </span>
              <ChevronRight size={16} className="subtle-icon" />
            </Link>
          ))}
        </section>
        <section className="panel privacy-panel">
          <div className="privacy-icon"><LockSymbol /></div>
          <p className="eyebrow">BUILT FOR STUDENT PRIVACY</p>
          <h2>Review content, not identities.</h2>
           <p>Staff tools show anonymous campus handles and reported content only. Sign-in emails and unreported conversation history stay private.</p>
          <div className="privacy-rule"><Check size={16} /> MFA-gated by the database</div>
          <div className="privacy-rule"><Check size={16} /> Admin decisions leave an audit trail</div>
        </section>
      </div>
    </>
  );
}

function Reports({ role }: { role: AdminRole }) {
  const [reports, setReports] = useState<ReportCase[]>([]);
  const [moderators, setModerators] = useState<Moderator[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [notes, setNotes] = useState<ReportNote[]>([]);
  const [decisionReason, setDecisionReason] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [mediaPreview, setMediaPreview] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const selected = reports.find((report) => report.report_id === selectedId);
  const visibleReports = useMemo(
    () => reports.filter((report) => filter === 'all' || report.status === 'pending'),
    [reports, filter],
  );

  async function refresh() {
    setLoading(true);
    setError('');
    try {
      const [nextReports, nextModerators] = await Promise.all([
        loadReports(),
        role === 'admin' ? loadModerators() : Promise.resolve([]),
      ]);
      setReports(nextReports);
      setModerators(nextModerators);
      setSelectedId((current) =>
        nextReports.some((item) => item.report_id === current)
          ? current
          : nextReports.find((item) => item.status === 'pending')?.report_id ?? nextReports[0]?.report_id ?? '',
      );
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void refresh(); }, [role]);

  useEffect(() => {
    setNotes([]);
    setDecisionReason('');
    setNoteDraft('');
    setMediaPreview('');
    if (!selected) return;
    let active = true;
    loadReportNotes(selected.report_id)
      .then((items) => { if (active) setNotes(items); })
      .catch((reason) => { if (active) setError(errorMessage(reason)); });
    const privatePath = selected.story_id ? selected.story_media_path : selected.post_media_path;
    if (privatePath) {
      const bucket = selected.story_id
        ? 'story-media'
        : privatePath.split('/').length === 3
          ? 'private-community-media'
          : 'protected-post-media';
      supabase.storage.from(bucket)
        .createSignedUrl(privatePath, 300)
        .then(({ data, error: storageError }) => {
          if (!active) return;
          if (storageError) setError(`Could not load protected report media: ${storageError.message}`);
          else setMediaPreview(data.signedUrl);
        });
    } else if (selected.post_media_url) {
      setMediaPreview(selected.post_media_url);
    }
    return () => { active = false; };
  }, [selected?.report_id]);

  async function decide(status: 'resolved' | 'dismissed', hide = false) {
    if (!selected || decisionReason.trim().length < 5) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (hide && (selected.post_id || selected.story_id || selected.message_id)) {
        const kind = selected.target_type === 'message' ? 'message' : selected.story_id ? 'story' : 'post';
        const contentId = selected.message_id || selected.story_id || selected.post_id!;
        await setContentVisibility(kind, contentId, false, decisionReason.trim());
      }
      await resolveReport(selected.report_id, status, decisionReason.trim());
      setDecisionReason('');
      const targetName = selected.target_type === 'message' ? 'Private message' : selected.story_id ? 'Story' : 'Post';
      setNotice(hide ? `${targetName} hidden and report resolved.` : status === 'dismissed' ? 'Report dismissed.' : 'Report marked resolved.');
      await refresh();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function restoreReportedContent() {
    if ((!selected?.post_id && !selected?.story_id && !selected?.message_id) || decisionReason.trim().length < 5) return;
    setBusy(true);
    setError('');
    try {
      const kind = selected.target_type === 'message' ? 'message' : selected.story_id ? 'story' : 'post';
      const contentId = selected.message_id || selected.story_id || selected.post_id!;
      await setContentVisibility(kind, contentId, true, decisionReason.trim());
      setDecisionReason('');
      setNotice(`${selected.target_type === 'message' ? 'Private message' : selected.story_id ? 'Story' : 'Post'} restored.`);
      await refresh();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function saveNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !noteDraft.trim()) return;
    setBusy(true);
    setError('');
    try {
      await addReportNote(selected.report_id, noteDraft.trim());
      setNoteDraft('');
      setNotes(await loadReportNotes(selected.report_id));
      setNotice('Internal note saved.');
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function changeAssignee(moderatorId: string) {
    if (!selected || !moderatorId) return;
    setBusy(true);
    setError('');
    try {
      await assignReport(selected.report_id, moderatorId);
      setNotice('Report assigned.');
      await refresh();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="TRUST & SAFETY"
        title="Report queue"
        description="Review reported posts, stories, and private messages; add staff notes and record a reason for every decision."
        action={<button className="button button-quiet" disabled={loading} onClick={() => void refresh()}><RefreshCw size={15} /> Refresh</button>}
      />
      <NoticeLine error={error} notice={notice} />
      <div className="queue-toolbar">
        <div className="segmented-control" role="group" aria-label="Filter report queue">
          <button className={filter === 'pending' ? 'selected' : ''} onClick={() => setFilter('pending')}>Pending</button>
          <button className={filter === 'all' ? 'selected' : ''} onClick={() => setFilter('all')}>All reports</button>
        </div>
        <span className="queue-count">{visibleReports.length} {filter === 'pending' ? 'open' : 'total'}</span>
      </div>
      <div className="reports-layout">
        <section className="report-list" aria-label="Reported content">
          {loading && <LoadingRows />}
          {!loading && visibleReports.length === 0 && (
            <EmptyState Icon={ShieldCheck} title="No reports in this view" copy="Try the other filter or check again later." />
          )}
          {!loading && visibleReports.map((report) => (
            <button
              key={report.report_id}
              className={`case-card ${selectedId === report.report_id ? 'selected' : ''}`}
              onClick={() => setSelectedId(report.report_id)}
            >
              <span className={`case-status ${report.status}`}><span />{report.status}</span>
              <strong>{report.reason}</strong>
              <small>@{report.reporter_username ?? 'anonymous'} · {timeAgo(report.reported_at)}</small>
              <span className="case-target">{report.target_type === 'message'
                ? `Private message by @${report.message_author_username ?? 'unknown'}`
                : report.target_type === 'story'
                  ? `Story by @${report.story_author_username ?? 'unknown'}`
                  : report.post_author_username ? `Post by @${report.post_author_username}` : 'Reported post'}</span>
            </button>
          ))}
        </section>
        <section className="case-detail panel" aria-label="Report details">
          {!selected && !loading ? (
            <EmptyState Icon={FileSearch} title="Choose a report" copy="Select a case to review the reported content and add an action." />
          ) : selected ? (
            <>
              <div className="detail-head">
                 <div><p className="eyebrow">CASE DETAILS</p><h2>Reported {selected.target_type === 'message' ? 'private message' : selected.target_type === 'story' ? 'story' : 'post'}</h2></div>
                <span className={`case-status ${selected.status}`}><span />{selected.status}</span>
              </div>
              <div className="report-meta">
                <div><small>Reported by</small><strong>@{selected.reporter_username ?? 'anonymous'}</strong></div>
                <div><small>{selected.target_type === 'message' ? 'Message sender' : selected.target_type === 'story' ? 'Story author' : 'Post author'}</small><strong>{selected.target_type === 'message' ? `@${selected.message_author_username ?? 'unknown'}` : `@${selected.story_id ? selected.story_author_username ?? 'unknown' : selected.post_author_username ?? 'unknown'}`}</strong></div>
                <div><small>Received</small><strong>{new Date(selected.reported_at).toLocaleString()}</strong></div>
              </div>
              <div className="reason-box"><span>REPORT REASON</span><p>{selected.reason}</p></div>
              <div className="reported-content">
                <div className="content-head"><span>REPORTED CONTENT</span>{(selected.target_type === 'message' ? selected.message_moderation_status : selected.story_id ? selected.story_moderation_status : selected.post_moderation_status) && <span className={`visibility-pill ${selected.target_type === 'message' ? selected.message_moderation_status : selected.story_id ? selected.story_moderation_status : selected.post_moderation_status}`}>{selected.target_type === 'message' ? selected.message_moderation_status : selected.story_id ? selected.story_moderation_status : selected.post_moderation_status}</span>}</div>
                {(selected.target_type === 'message' ? selected.message_body : selected.story_id ? selected.story_body || selected.story_caption : selected.post_body) ? <p>{selected.target_type === 'message' ? selected.message_body : selected.story_id ? selected.story_body || selected.story_caption : selected.post_body}</p> : <p className="muted-copy">This content is unavailable or was removed.</p>}
                {selected.story_id && selected.story_body && selected.story_caption && <p>{selected.story_caption}</p>}
                {mediaPreview && (selected.story_kind === 'video' || /\.(mp4|webm|mov)(?:[?#]|$)/i.test(selected.post_media_url || selected.post_media_path || '')) ? <video className="report-media" src={mediaPreview} controls playsInline preload="metadata" aria-label={`Video attached to the reported ${selected.story_id ? 'story' : 'post'}`} /> : mediaPreview && <img className="report-media" src={mediaPreview} alt={`Media attached to the reported ${selected.story_id ? 'story' : 'post'}`} />}
              </div>
              {role === 'admin' && selected.status === 'pending' && moderators.length > 0 && (
                <label className="field-label assignment-field">
                  Assign to
                  <select
                    className="text-input"
                    value={selected.assigned_to ?? ''}
                    onChange={(event) => void changeAssignee(event.target.value)}
                    disabled={busy}
                  >
                    <option value="" disabled>{selected.assigned_to ? 'Assigned to a staff member' : 'Choose a moderator'}</option>
                    {moderators.map((moderator) => (
                      <option key={moderator.user_id} value={moderator.user_id}>
                        @{moderator.username} · {moderator.role.replace('_', ' ')}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="notes-section">
                <div className="section-title"><h3>Internal notes</h3><span>{notes.length}</span></div>
                {notes.map((note) => (
                  <div className="note-item" key={note.note_id}>
                    <div><strong>@{note.moderator_username}</strong><time>{timeAgo(note.created_at)}</time></div>
                    <p>{note.body}</p>
                  </div>
                ))}
                <form className="note-form" onSubmit={saveNote}>
                  <textarea
                    className="text-input"
                    rows={2}
                    maxLength={3000}
                    value={noteDraft}
                    onChange={(event) => setNoteDraft(event.target.value)}
                    placeholder="Add a note only staff can see…"
                    aria-label="Add an internal note"
                  />
                  <button className="button button-quiet" disabled={busy || !noteDraft.trim()}>Save note</button>
                </form>
              </div>
              {selected.status === 'pending' ? (
                <div className="decision-section">
                  <label className="field-label" htmlFor="decision-reason">Decision reason <span>required</span></label>
                  <textarea
                    id="decision-reason"
                    className="text-input"
                    rows={2}
                    maxLength={1000}
                    value={decisionReason}
                    onChange={(event) => setDecisionReason(event.target.value)}
                    placeholder="Explain why this report is resolved or dismissed…"
                  />
                  <div className="decision-actions">
                    <button className="button button-quiet" disabled={busy || decisionReason.trim().length < 5} onClick={() => void decide('dismissed')}>
                      <X size={15} /> Dismiss
                    </button>
                    <button className="button button-primary" disabled={busy || decisionReason.trim().length < 5} onClick={() => void decide('resolved')}>
                      <Check size={15} /> Resolve
                    </button>
                    {role === 'admin' && (selected.post_id || selected.story_id || selected.message_id) && (
                      <button className="button button-danger" disabled={busy || decisionReason.trim().length < 5} onClick={() => void decide('resolved', true)}>
                        <Ban size={15} /> Hide & resolve
                      </button>
                    )}
                  </div>
                </div>
              ) : role === 'admin' && (selected.post_id || selected.story_id || selected.message_id) && (selected.target_type === 'message' ? selected.message_moderation_status : selected.story_id ? selected.story_moderation_status : selected.post_moderation_status) === 'hidden' ? (
                <div className="decision-section">
                  <label className="field-label" htmlFor="decision-reason">Reason to restore <span>required</span></label>
                  <textarea id="decision-reason" className="text-input" rows={2} maxLength={1000} value={decisionReason} onChange={(event) => setDecisionReason(event.target.value)} placeholder={`Record why the ${selected.target_type === 'message' ? 'private message' : selected.story_id ? 'story' : 'post'} is being restored…`} />
                  <button className="button button-primary" disabled={busy || decisionReason.trim().length < 5} onClick={() => void restoreReportedContent()}><Check size={15} /> Restore {selected.target_type === 'message' ? 'message' : selected.story_id ? 'story' : 'post'}</button>
                </div>
              ) : null}
            </>
          ) : <LoadingRows />}
        </section>
      </div>
    </>
  );
}

function Students({ role }: { role: AdminRole }) {
  const [query, setQuery] = useState('');
  const [students, setStudents] = useState<StudentAccount[]>([]);
  const [moderators, setModerators] = useState<Moderator[]>([]);
  const [staffRole, setStaffRole] = useState<'moderator' | 'school_reviewer'>('moderator');
  const [restrictionTarget, setRestrictionTarget] = useState<StudentAccount | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  const roleById = useMemo(() => new Map(moderators.map((staff) => [staff.user_id, staff])), [moderators]);

  async function refreshModerators() {
    if (role !== 'admin') return;
    try { setModerators(await loadModerators()); } catch (reason) { setError(errorMessage(reason)); }
  }
  useEffect(() => { void refreshModerators(); }, [role]);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (query.trim().length < 2) return;
    setLoading(true);
    setError('');
    setNotice('');
    try { setStudents(await searchAccounts(query.trim())); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setLoading(false); }
  }

  async function grantStaff(student: StudentAccount) {
    if (!window.confirm(`Give @${student.username} the ${staffRole.replace('_', ' ')} role?`)) return;
    setError('');
    setNotice('');
    try {
      await setModeratorRole(student.profile_id, staffRole);
      setNotice(`@${student.username} is now a ${staffRole.replace('_', ' ')}.`);
      await refreshModerators();
    } catch (reason) { setError(errorMessage(reason)); }
  }

  async function changeStaffRole(staff: Moderator, newRole: Moderator['role'] | null) {
    const action = newRole ? `change @${staff.username} to ${newRole.replace('_', ' ')}` : `remove @${staff.username} from staff`;
    if (!window.confirm(`Confirm: ${action}?`)) return;
    setError('');
    setNotice('');
    try {
      await setModeratorRole(staff.user_id, newRole);
      setNotice('Staff access updated.');
      await refreshModerators();
    } catch (reason) { setError(errorMessage(reason)); }
  }

  async function completeRestriction(
    student: StudentAccount,
    reason: string,
    durationDays: number | null,
  ) {
    let saved = false;
    setError('');
    setNotice('');
    try {
      if (durationDays === null) {
        await clearAccountRestriction(student.profile_id, reason);
        setNotice(`The restriction for @${student.username} was lifted.`);
      } else {
        const expiresAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();
        await setAccountRestriction(student.profile_id, reason, expiresAt);
        setNotice(`A ${durationDays}-day restriction was applied to @${student.username}.`);
      }
      saved = true;
      setStudents(await searchAccounts(query.trim()));
    } catch (reason) { setError(errorMessage(reason)); }
    finally { if (saved) setRestrictionTarget(null); }
  }

  if (role !== 'admin') {
    return (
      <>
        <PageHeading eyebrow="ACCOUNT SAFETY" title="Student accounts" description="Account search and restriction controls are limited to administrators." />
        <EmptyState Icon={ShieldAlert} title="Administrator access required" copy="Your moderator role can review reports, but it cannot search student accounts or change restrictions." />
      </>
    );
  }

  return (
    <>
      <PageHeading eyebrow="ACCOUNT SAFETY" title="Students & staff" description="Search by anonymous campus handle or display name. Sign-in emails and private messages are never shown." />
      <NoticeLine error={error} notice={notice} />
      <section className="panel search-panel">
        <div className="panel-heading"><div><p className="eyebrow">STUDENT DIRECTORY</p><h2>Find an account</h2></div><span className="privacy-chip"><LockSymbol /> Anonymous profiles only</span></div>
        <form className="search-form" onSubmit={search}>
          <div className="search-input-wrap"><Search size={17} /><input className="text-input" value={query} onChange={(event) => setQuery(event.target.value)} minLength={2} maxLength={80} placeholder="Search handle or display name" aria-label="Search by username or display name" /></div>
          <button className="button button-primary" disabled={loading || query.trim().length < 2}>{loading ? 'Searching…' : 'Search'}</button>
        </form>
        {students.length > 0 && (
          <div className="student-results">
            {students.map((student) => {
              const staff = roleById.get(student.profile_id);
              return (
                <article className="student-card" key={student.profile_id}>
                  <div className="student-avatar">{student.username.slice(0, 1).toUpperCase()}</div>
                  <div className="student-info">
                    <strong>{student.display_name}</strong><span>@{student.username} · {student.school}</span>
                    <small>Joined {new Date(student.joined_at).toLocaleDateString()}</small>
                    {student.restricted && <p className="restriction-detail"><ShieldAlert size={14} /> Restricted{student.restriction_expires_at ? ` until ${new Date(student.restriction_expires_at).toLocaleDateString()}` : ' indefinitely'} · {student.restriction_reason}</p>}
                  </div>
                  <div className="student-actions">
                    {student.restricted ? (
                      <button className="button button-quiet" onClick={() => setRestrictionTarget(student)}>Lift restriction</button>
                    ) : (
                      <button className="button button-danger" onClick={() => setRestrictionTarget(student)}>Restrict</button>
                    )}
                    {staff ? (
                      <span className={`staff-badge ${staff.role}`}>{staff.role.replace('_', ' ')}</span>
                    ) : (
                      <div className="grant-role">
                        <select className="text-input" value={staffRole} onChange={(event) => setStaffRole(event.target.value as typeof staffRole)} aria-label={`Staff role for ${student.username}`}>
                          <option value="moderator">Moderator</option>
                          <option value="school_reviewer">School reviewer</option>
                        </select>
                        <button className="button button-quiet" onClick={() => void grantStaff(student)}>Grant</button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {!loading && query.length >= 2 && students.length === 0 && <EmptyState Icon={Search} title="No accounts found" copy="Search by a public handle or display name. Email is intentionally not searchable." />}
      </section>

      <section className="panel staff-panel">
        <div className="panel-heading"><div><p className="eyebrow">ACCESS CONTROL</p><h2>Trusted staff</h2></div><span className="staff-count">{moderators.length} accounts</span></div>
        {moderators.length === 0 ? <LoadingRows /> : moderators.map((staff) => (
          <div className="staff-row" key={staff.user_id}>
            <div className="student-avatar staff-avatar"><Shield size={16} /></div>
            <div className="student-info"><strong>@{staff.username}</strong><span>{staff.display_name} · {staff.role.replace('_', ' ')}</span></div>
            {staff.role === 'admin' ? <span className="staff-badge admin">Administrator</span> : (
              <div className="staff-actions">
                <select className="text-input" value={staff.role} onChange={(event) => void changeStaffRole(staff, event.target.value as Moderator['role'])} aria-label={`Change role for ${staff.username}`}>
                  <option value="moderator">Moderator</option>
                  <option value="school_reviewer">School reviewer</option>
                </select>
                <button className="text-button danger-text" onClick={() => void changeStaffRole(staff, null)}>Remove</button>
              </div>
            )}
          </div>
        ))}
      </section>
      {restrictionTarget && (
        <RestrictionDialog
          student={restrictionTarget}
          isRestricted={restrictionTarget.restricted}
          onClose={() => setRestrictionTarget(null)}
          onSubmit={(reason, days) => completeRestriction(restrictionTarget, reason, days)}
        />
      )}
    </>
  );
}

function RestrictionDialog({
  student,
  isRestricted,
  onClose,
  onSubmit,
}: {
  student: StudentAccount;
  isRestricted: boolean;
  onClose: () => void;
  onSubmit: (reason: string, days: number | null) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [duration, setDuration] = useState('7');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reason.trim().length < 5) return;
    setBusy(true);
    await onSubmit(reason.trim(), isRestricted ? null : Number(duration));
    setBusy(false);
  }
  return (
    <div className="modal-scrim" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="restriction-title">
        <button className="icon-button modal-close" onClick={onClose} aria-label="Close dialog"><X size={19} /></button>
        <span className="modal-icon"><ShieldAlert size={20} /></span>
        <p className="eyebrow">ACCOUNT ACTION</p>
        <h2 id="restriction-title">{isRestricted ? 'Lift restriction' : 'Restrict account'}</h2>
        <p className="muted-copy">For <strong>@{student.username}</strong>. The student keeps access to their account but cannot post or interact while restricted.</p>
        <form className="stack-form" onSubmit={submit}>
          {!isRestricted && (
            <>
              <label className="field-label" htmlFor="restriction-duration">Duration</label>
              <select id="restriction-duration" className="text-input" value={duration} onChange={(event) => setDuration(event.target.value)}>
                <option value="1">24 hours</option><option value="7">7 days</option><option value="30">30 days</option>
              </select>
            </>
          )}
          <label className="field-label" htmlFor="restriction-reason">{isRestricted ? 'Reason for lifting' : 'Reason for restriction'}</label>
          <textarea id="restriction-reason" className="text-input" rows={3} minLength={5} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="This reason is recorded in the audit trail…" required />
          <div className="button-row">
            <button type="button" className="button button-quiet" onClick={onClose}>Cancel</button>
            <button className={isRestricted ? 'button button-primary' : 'button button-danger'} disabled={busy || reason.trim().length < 5}>{busy ? 'Saving…' : isRestricted ? 'Lift restriction' : 'Apply restriction'}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function SchoolVerificationQueue() {
  const [requests, setRequests] = useState<StudentVerificationRequest[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function refresh() {
    setLoading(true);
    setError('');
    try { setRequests(await loadStudentVerificationQueue()); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setLoading(false); }
  }

  useEffect(() => { void refresh(); }, []);

  async function decide(request: StudentVerificationRequest, decision: 'verified' | 'rejected') {
    const reason = (reasons[request.request_id] || '').trim();
    if (reason.length < 5) return;
    const action = decision === 'verified' ? 'verify' : 'reject';
    if (!window.confirm(`Confirm ${action} for @${request.username}? The school email will be erased after this decision.`)) return;
    setBusy(request.request_id);
    setError('');
    setNotice('');
    try {
      await reviewStudentVerification(request.request_id, decision, reason);
      setNotice(`@${request.username} was ${decision === 'verified' ? 'verified' : 'rejected'}. The school email was erased.`);
      setReasons((current) => { const next = { ...current }; delete next[request.request_id]; return next; });
      await refresh();
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(''); }
  }

  return (
    <>
      <PageHeading
        eyebrow="CAMPUS ELIGIBILITY"
        title="Student verification"
        description="Review enrollment requests using the school address supplied by the student."
        action={<button className="button button-quiet" disabled={loading} onClick={() => void refresh()}><RefreshCw size={15} /> Refresh</button>}
      />
      <div className="verification-privacy-note">
        <ShieldCheck size={17} />
        <p>The student’s sign-in email, real identity, and private messages are not shown. The submitted school email is erased as soon as a decision is saved.</p>
      </div>
      <div className="verification-review-note">
        <GraduationCap size={17} />
        <p>Manually confirm current enrollment using an independent school directory. A typed school email alone is not proof; RUNSecrets does not send a confirmation code.</p>
      </div>
      <NoticeLine error={error} notice={notice} />
      <section className="panel verification-queue" aria-label="Pending student verification requests">
        {loading && <LoadingRows />}
        {!loading && !error && requests.length === 0 && (
          <EmptyState Icon={GraduationCap} title="No pending student requests" copy="New requests will appear here after a student submits their school-issued email." />
        )}
        {!loading && requests.map((request) => (
          <article className="verification-case" key={request.request_id}>
            <header className="verification-case-heading">
              <div className="verification-student-avatar">{request.username.slice(0, 1).toUpperCase()}</div>
              <div className="verification-student-copy">
                <strong>@{request.username}</strong>
                <span>{request.school}</span>
              </div>
              <time dateTime={request.submitted_at}><Clock3 size={13} />{timeAgo(request.submitted_at)}</time>
            </header>
            <div className="verification-evidence">
              <span>School-issued email</span>
              <strong>{request.institution_email}</strong>
            </div>
            <label className="field-label" htmlFor={`verification-reason-${request.request_id}`}>
              Decision reason <span>required for audit</span>
            </label>
            <textarea
              id={`verification-reason-${request.request_id}`}
              className="text-input"
              rows={2}
              minLength={5}
              maxLength={1000}
              value={reasons[request.request_id] || ''}
              onChange={(event) => setReasons((current) => ({ ...current, [request.request_id]: event.target.value }))}
              placeholder="Record how enrollment was checked…"
            />
            <div className="verification-actions">
              <button className="button button-danger" disabled={Boolean(busy) || (reasons[request.request_id] || '').trim().length < 5} onClick={() => void decide(request, 'rejected')}>
                <X size={15} /> Reject
              </button>
              <button className="button button-primary" disabled={Boolean(busy) || (reasons[request.request_id] || '').trim().length < 5} onClick={() => void decide(request, 'verified')}>
                <Check size={15} /> Verify student
              </button>
            </div>
          </article>
        ))}
      </section>
    </>
  );
}

function RestrictionAppealsPage() {
  const [appeals, setAppeals] = useState<RestrictionAppeal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function refresh() {
    setLoading(true);
    setError('');
    try { setAppeals(await loadRestrictionAppeals()); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setLoading(false); }
  }

  async function decide(appeal: RestrictionAppeal, decision: 'accepted' | 'declined', reason: string) {
    setError('');
    setNotice('');
    try {
      const result = await resolveRestrictionAppeal(appeal.appeal_id, decision, reason);
      setNotice(result === 'superseded'
        ? `The appeal for @${appeal.username} was closed because its restriction changed or expired.`
        : result === 'accepted'
          ? `The appeal for @${appeal.username} was accepted and the matching restriction was lifted.`
          : `The appeal for @${appeal.username} was declined; the restriction remains in place.`);
      await refresh();
    } catch (reason) { setError(errorMessage(reason)); }
  }

  useEffect(() => { void refresh(); }, []);

  return (
    <>
      <PageHeading
        eyebrow="ACCOUNTABILITY"
        title="Restriction appeals"
        description="Review student appeals. Accepting one lifts only the restriction it was filed against."
        action={<button className="button button-quiet" onClick={() => void refresh()} disabled={loading}><RefreshCw size={15} /> Refresh</button>}
      />
      <NoticeLine error={error} notice={notice} />
      {loading && <section className="panel"><LoadingRows /></section>}
      {!loading && appeals.length === 0 && <section className="panel"><EmptyState Icon={ShieldCheck} title="No pending appeals" copy="New student appeals will appear here. School reviewers and standard moderators cannot access this queue." /></section>}
      {!loading && appeals.length > 0 && <section className="appeal-list" aria-label="Pending restriction appeals">
        {appeals.map((appeal) => <RestrictionAppealCard key={appeal.appeal_id} appeal={appeal} onDecide={decide} />)}
      </section>}
    </>
  );
}

function RestrictionAppealCard({
  appeal,
  onDecide,
}: {
  appeal: RestrictionAppeal;
  onDecide: (appeal: RestrictionAppeal, decision: 'accepted' | 'declined', reason: string) => Promise<void>;
}) {
  const [decision, setDecision] = useState<'accepted' | 'declined' | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const stale = !appeal.restriction_still_active;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError('');
    setBusy(true);
    try {
      await onDecide(appeal, decision || 'declined', reason.trim());
      setDecision(null);
      setReason('');
    } catch (cause) {
      setLocalError(errorMessage(cause));
    } finally { setBusy(false); }
  }

  return (
    <article className="panel appeal-card">
      <div className="appeal-card-top">
        <span className="student-avatar">{appeal.username.slice(0, 1).toUpperCase()}</span>
        <div className="student-info">
          <strong>@{appeal.username}</strong>
          <span>{appeal.display_name} · {appeal.school}</span>
          <small>Submitted {new Date(appeal.submitted_at).toLocaleString()}</small>
        </div>
        <span className={`appeal-status ${stale ? 'stale' : ''}`}>{stale ? 'Restriction changed' : 'Pending review'}</span>
      </div>
      <div className="appeal-context">
        <strong>Restriction reason</strong>
        <p>{appeal.restriction_reason}</p>
        <small>{appeal.restriction_expires_at
          ? `Scheduled to end ${new Date(appeal.restriction_expires_at).toLocaleString()}`
          : 'No automatic end date was set'}</small>
      </div>
      <div className="appeal-student-text">
        <strong>Student’s appeal</strong>
        <p>{appeal.appeal_text}</p>
      </div>
      {stale ? (
        <div className="appeal-stale-note">
          This appeal no longer matches an active restriction. Closing it will not change the student’s account.
          <button className="button button-quiet" disabled={busy} onClick={() => void onDecide(appeal, 'declined', 'Restriction changed or expired; closing this stale appeal.')}>
            {busy ? 'Closing…' : 'Close stale appeal'}
          </button>
        </div>
      ) : decision ? (
        <form className="appeal-decision" onSubmit={submit}>
          <label className="field-label" htmlFor={`appeal-reason-${appeal.appeal_id}`}>
            {decision === 'accepted' ? 'Why is the appeal accepted?' : 'Why is the appeal declined?'}
            <span>required for audit</span>
          </label>
          <textarea id={`appeal-reason-${appeal.appeal_id}`} className="text-input" required minLength={5} maxLength={1000}
            value={reason} onChange={(event) => setReason(event.target.value)}
            placeholder="Explain the decision without adding private identity details…" />
          {localError && <p role="alert" className="appeal-error">{localError}</p>}
          <div className="decision-actions">
            <button className={`button ${decision === 'accepted' ? 'button-primary' : 'button-danger'}`} disabled={busy || reason.trim().length < 5}>
              {busy ? 'Saving…' : decision === 'accepted' ? 'Confirm and lift restriction' : 'Confirm decline'}
            </button>
            <button type="button" className="button button-quiet" disabled={busy} onClick={() => setDecision(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="appeal-actions">
          <button className="button button-primary" onClick={() => setDecision('accepted')}>Accept and lift restriction</button>
          <button className="button button-danger" onClick={() => setDecision('declined')}>Decline appeal</button>
        </div>
      )}
    </article>
  );
}

function RestrictedPage() {
  return <section className="panel"><EmptyState Icon={ShieldAlert} title="This staff role cannot open this section" copy="School reviewers can access student-verification cases only. Content reports, account search, and audit history require a separate moderation role." /></section>;
}

function ActivityPage() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  async function refresh() {
    setLoading(true);
    setError('');
    try { setEvents(await loadAudit()); } catch (reason) { setError(errorMessage(reason)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []);
  return (
    <>
      <PageHeading eyebrow="ACCOUNTABILITY" title="Audit activity" description="A private timeline of report decisions, restrictions, content changes, and staff access updates." action={<button className="button button-quiet" disabled={loading} onClick={() => void refresh()}><RefreshCw size={15} /> Refresh</button>} />
      {error && <InlineError message={error} onRetry={() => void refresh()} />}
      <section className="panel audit-panel">
        <div className="audit-head"><span>STAFF MEMBER</span><span>ACTION</span><span>REASON</span><span>WHEN</span></div>
        {loading && <LoadingRows />}
        {!loading && events.length === 0 && <EmptyState Icon={Activity} title="No actions recorded yet" copy="Staff decisions will appear here with their recorded reasons." />}
        {!loading && events.map((event) => (
          <article className="audit-row" key={event.event_id}>
            <div className="audit-actor"><span className="mini-avatar"><Shield size={13} /></span><strong>@{event.actor_username ?? 'staff account'}</strong></div>
            <div><span className={`audit-action ${event.action.includes('restrict') ? 'attention' : ''}`}>{humanize(event.action)}</span><small>{humanize(event.target_type)}</small></div>
            <p>{event.reason}</p>
            <time><Clock3 size={13} />{new Date(event.created_at).toLocaleString()}</time>
          </article>
        ))}
      </section>
    </>
  );
}

function Metric({
  label,
  value,
  Icon,
  tone = 'default',
  loading,
}: {
  label: string;
  value?: number;
  Icon: typeof Users;
  tone?: 'default' | 'lime' | 'violet';
  loading: boolean;
}) {
  return (
    <article className="metric-card">
      <div className={`metric-icon ${tone}`}><Icon size={18} /></div>
      <span>{label}</span>
      <strong>{loading ? '—' : Number(value ?? 0).toLocaleString()}</strong>
      <small>Current campus snapshot</small>
    </article>
  );
}

function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="page-description">{description}</p></div>
      {action}
    </div>
  );
}

function EmptyState({ Icon, title, copy }: { Icon: typeof Users; title: string; copy: string }) {
  return <div className="empty-state"><span className="empty-icon"><Icon size={21} /></span><strong>{title}</strong><p>{copy}</p></div>;
}

function LoadingRows() {
  return <div className="loading-rows" aria-label="Loading"><span /><span /><span /></div>;
}

function InlineError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div className="inline-alert error"><CircleAlert size={17} /><span>{message}</span><button onClick={onRetry}>Retry</button></div>;
}

function NoticeLine({ error, notice }: { error: string; notice: string }) {
  if (error) return <div className="inline-alert error" role="alert"><CircleAlert size={17} /><span>{error}</span></div>;
  if (notice) return <div className="inline-alert success" role="status"><Check size={17} /><span>{notice}</span></div>;
  return null;
}

function LockSymbol() {
  return <span className="lock-symbol"><ShieldCheck size={14} /></span>;
}

function NotFoundPage() {
  return <section className="panel"><EmptyState Icon={FileSearch} title="Page not found" copy="That console page does not exist." /><Link className="inline-link" href="/">Return to overview <ArrowUpRight size={15} /></Link></section>;
}

function humanize(value: string) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

function timeAgo(date: string) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(date).toLocaleDateString();
}

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error && 'message' in error) return String(error.message);
  return 'Something went wrong. Try again.';
}
