import { supabase } from './supabase';

export type AdminRole = 'admin' | 'moderator' | 'school_reviewer';

export type Summary = {
  total_students: number;
  posts_today: number;
  pending_reports: number;
  active_restrictions: number;
  moderators: number;
};

export type ReportCase = {
  report_id: string;
  post_id: string | null;
  story_id: string | null;
  message_id: string | null;
  target_type: 'post' | 'story' | 'message' | 'removed';
  reporter_id: string;
  reporter_username: string | null;
  reason: string;
  status: 'pending' | 'resolved' | 'dismissed';
  reported_at: string;
  post_body: string | null;
  post_author_id: string | null;
  post_author_username: string | null;
  post_moderation_status: 'visible' | 'hidden' | null;
  post_media_url: string | null;
  post_media_path: string | null;
  story_body: string | null;
  story_caption: string | null;
  story_author_id: string | null;
  story_author_username: string | null;
  story_kind: 'text' | 'image' | 'video' | null;
  story_media_path: string | null;
  story_moderation_status: 'visible' | 'hidden' | null;
  message_body: string | null;
  message_author_id: string | null;
  message_author_username: string | null;
  message_moderation_status: 'visible' | 'hidden' | null;
  assigned_to: string | null;
};

export type StudentAccount = {
  profile_id: string;
  username: string;
  display_name: string;
  school: string;
  joined_at: string;
  restricted: boolean;
  restriction_reason: string | null;
  restriction_expires_at: string | null;
};

export type AuditEvent = {
  event_id: string;
  actor_username: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  reason: string;
  details: Record<string, unknown>;
  created_at: string;
};

export type Moderator = {
  user_id: string;
  username: string;
  display_name: string;
  role: 'admin' | 'moderator' | 'school_reviewer';
  created_at: string;
};

export type StudentVerificationRequest = {
  request_id: string;
  username: string;
  school: string;
  institution_email: string;
  submitted_at: string;
};

export type RestrictionAppeal = {
  appeal_id: string;
  student_id: string;
  username: string;
  display_name: string;
  school: string;
  restriction_reason: string;
  restriction_expires_at: string | null;
  appeal_text: string;
  submitted_at: string;
  restriction_still_active: boolean;
};

export type ReportNote = {
  note_id: string;
  moderator_username: string;
  body: string;
  created_at: string;
};

export async function loadSummary() {
  const { data, error } = await supabase.rpc('admin_dashboard_summary');
  if (error) throw error;
  return data as Summary;
}

export async function loadReports() {
  const { data, error } = await supabase.rpc('admin_report_queue');
  if (error) throw error;
  return (data ?? []) as ReportCase[];
}

export async function loadAudit() {
  const { data, error } = await supabase.rpc('admin_recent_audit', {
    max_rows: 100,
  });
  if (error) throw error;
  return (data ?? []) as AuditEvent[];
}

export async function loadModerators() {
  const { data, error } = await supabase.rpc('admin_list_moderators');
  if (error) throw error;
  return (data ?? []) as Moderator[];
}

export async function loadReportNotes(reportId: string) {
  const { data, error } = await supabase.rpc('admin_report_notes', {
    target_report_id: reportId,
  });
  if (error) throw error;
  return (data ?? []) as ReportNote[];
}

export async function searchAccounts(query: string) {
  const { data, error } = await supabase.rpc('admin_search_users', {
    search_text: query,
  });
  if (error) throw error;
  return (data ?? []) as StudentAccount[];
}

export async function loadStudentVerificationQueue() {
  const { data, error } = await supabase.rpc('admin_school_verification_queue');
  if (error) throw error;
  return (data ?? []) as StudentVerificationRequest[];
}

export async function loadRestrictionAppeals() {
  const { data, error } = await supabase.rpc('admin_restriction_appeal_queue');
  if (error) throw error;
  return (data ?? []) as RestrictionAppeal[];
}

export async function resolveRestrictionAppeal(
  appealId: string,
  decision: 'accepted' | 'declined',
  reason: string,
) {
  const { data, error } = await supabase.rpc('admin_resolve_restriction_appeal', {
    target_appeal_id: appealId,
    target_decision: decision,
    resolution_reason: reason,
  });
  if (error) throw error;
  return data as string;
}

export async function reviewStudentVerification(
  requestId: string,
  decision: 'verified' | 'rejected',
  reason: string,
) {
  const { error } = await supabase.rpc('admin_review_student_verification', {
    target_request_id: requestId,
    decision,
    decision_reason: reason,
  });
  if (error) throw error;
}

export async function resolveReport(
  reportId: string,
  status: 'resolved' | 'dismissed',
  reason: string,
) {
  const { error } = await supabase.rpc('admin_resolve_report', {
    target_report_id: reportId,
    resolution: status,
    reason,
  });
  if (error) throw error;
}

export async function addReportNote(reportId: string, note: string) {
  const { error } = await supabase.rpc('admin_add_report_note', {
    target_report_id: reportId,
    note_body: note,
  });
  if (error) throw error;
}

export async function assignReport(reportId: string, moderatorId: string) {
  const { error } = await supabase.rpc('admin_assign_report', {
    target_report_id: reportId,
    target_moderator_id: moderatorId,
  });
  if (error) throw error;
}

export async function setAccountRestriction(
  userId: string,
  reason: string,
  expiresAt: string,
) {
  const { error } = await supabase.rpc('admin_set_user_restriction', {
    target_user_id: userId,
    restriction_reason: reason,
    restriction_expires_at: expiresAt,
  });
  if (error) throw error;
}

export async function clearAccountRestriction(userId: string, reason: string) {
  const { error } = await supabase.rpc('admin_clear_user_restriction', {
    target_user_id: userId,
    reason,
  });
  if (error) throw error;
}

export async function setContentVisibility(
  kind: 'post' | 'comment' | 'story' | 'message',
  contentId: string,
  visible: boolean,
  reason: string,
) {
  const { error } = await supabase.rpc('admin_set_content_visibility', {
    target_kind: kind,
    target_content_id: contentId,
    make_visible: visible,
    reason,
  });
  if (error) throw error;
}

export async function setModeratorRole(userId: string, role: Moderator['role'] | null) {
  const { error } = await supabase.rpc('admin_set_moderator', {
    target_user_id: userId,
    new_role: role,
  });
  if (error) throw error;
}
