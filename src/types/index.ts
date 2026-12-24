export type UserRole = 'ADMIN' | 'MANAGER' | 'EMPLOYEE';
export type ThemeSkin = 'OBSIDIAN' | 'CYBERPUNK' | 'MATCHA' | 'SUNSET';
export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'NEEDS_REVIEW' | 'DONE';
export type DeliverableType = 'REEL' | 'GRAPHIC';
export type DeliverableStage = 'PRE_PRODUCTION' | 'PRODUCTION' | 'PUBLISHED';
export type BlockerType = 'COLLEAGUE' | 'CLIENT' | 'EXTERNAL';
export type BlockerStatus = 'ACTIVE' | 'RESOLVED';
export type KudosType = 'SPEED_DEMON' | 'PIXEL_PERFECT' | 'BIG_BRAIN' | 'CHEFS_KISS';

export type NotificationType =
  | 'TASK_ASSIGNED'
  | 'TASK_BLOCKED'
  | 'BLOCKER_RESOLVED'
  | 'NEEDS_REVIEW'
  | 'REVIEW_APPROVED'
  | 'REVIEW_REVISION'
  | 'GENTLE_NUDGE'
  | 'LEAVE_REQUESTED'
  | 'LEAVE_STATUS';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  designation: string;
  phone?: string;
  avatar_url?: string;
  is_active: boolean;
  is_on_leave: boolean;
  theme_skin: ThemeSkin;
  sound_enabled: boolean;
  email_notifications: boolean;
  push_notifications: boolean;
  current_streak: number;
  created_at: string;
}

export interface Task {
  id: string;
  title: string;
  creator_id: string;
  creator_name?: string;
  creator_role?: UserRole;
  assignee_id: string;
  assignee_name?: string;
  assignee_role?: UserRole;
  assignee_designation?: string;
  reviewer_id?: string;
  reviewer_name?: string;
  status: TaskStatus;
  is_urgent: boolean;
  due_date: string; // YYYY-MM-DD
  deadline_extended?: boolean;
  deliverable_link?: string;
  completed_at?: string;
  review_started_at?: string;
  revision_note?: string;
  kudos_badge?: KudosType;
  client_id?: string;
  client_name?: string;
  deliverable_type?: DeliverableType;
  deliverable_stage?: DeliverableStage;
  deliverable_count?: number;
  active_blocker?: Blocker;
  created_at: string;
}

export interface Blocker {
  id: string;
  task_id: string;
  task_title?: string;
  blocked_by_type: BlockerType;
  blocking_user_id?: string;
  blocking_user_name?: string;
  blocked_user_id?: string;
  blocked_user_name?: string;
  reason: string;
  status: BlockerStatus;
  resolved_at?: string;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  actor_id: string;
  actor_name?: string;
  task_id?: string;
  type: NotificationType;
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
}

export interface KudosItem {
  id: string;
  task_id: string;
  from_user_id: string;
  from_user_name?: string;
  to_user_id: string;
  badge_type: KudosType;
  created_at: string;
}

export interface PushSubscriptionRecord {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  created_at: string;
}

export interface ClientDeliverable {
  id: string;
  client_name: string;
  month: string; // Format: YYYY-MM (e.g., '2026-11')
  target_reels: number;
  completed_reels: number;
  target_graphics: number;
  completed_graphics: number;
  notes?: string;
  is_active?: boolean;
  created_at: string;
  updated_at?: string;
}

export type WorkMode = 'OFFICE' | 'WFH';

export interface OfficeLocationConfig {
  id: string;
  label: string;
  lat: number;
  lng: number;
  radius_m: number;
  updated_by?: string | null;
  updated_at: string;
}

export interface AttendanceRecord {
  id: string;
  user_id: string;
  user_name?: string;
  user_role?: UserRole;
  user_designation?: string;
  work_date: string; // YYYY-MM-DD in IST (Asia/Kolkata)
  check_in_at: string; // ISO timestamp
  checkin_lat: number;
  checkin_lng: number;
  checkin_work_mode: WorkMode;
  checkin_distance_from_office_m?: number | null;
  checkin_outside_office_geofence: boolean;
  checkin_outside_geofence_reason?: string | null;
  check_out_at?: string | null;
  checkout_lat?: number | null;
  checkout_lng?: number | null;
  checkout_work_mode?: WorkMode | null;
  checkout_distance_from_checkin_m?: number | null;
  checkout_distance_from_office_m?: number | null;
  is_location_mismatch: boolean;
  location_mismatch_reason?: string | null;
  is_manual_checkout: boolean;
  missed_checkout_note?: string | null;
  duration_minutes?: number | null;
  is_half_day?: boolean;
  created_at: string;
  updated_at?: string;
}

export interface AttendanceMonthlyUserSummary {
  user_id: string;
  user_name: string;
  user_role: UserRole;
  user_designation: string;
  total_days: number;
  completed_days: number;
  open_days: number;
  total_minutes: number;
  office_checkins: number;
  wfh_checkins: number;
  outside_geofence_count: number;
  location_mismatch_count: number;
  manual_checkout_count: number;
  late_half_days: number;
}

export type LeaveType = 'MEDICAL' | 'PERSONAL';
export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface LeaveApplication {
  id: string;
  user_id: string;
  user_name?: string;
  user_role?: UserRole;
  user_designation?: string;
  leave_type: LeaveType;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  days_count: number; // Working days (excluding Sundays)
  reason: string;
  status: LeaveStatus;
  reviewed_by?: string | null;
  reviewer_name?: string | null;
  review_note?: string | null;
  reviewed_at?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface MonthWorkingDaysInfo {
  month: string; // YYYY-MM
  total_days: number;
  sundays_count: number;
  working_days: number;
}

export interface AutoMarkedLeaveEntry {
  user_id: string;
  user_name: string;
  user_role: UserRole;
  work_date: string; // YYYY-MM-DD (non-Sunday elapsed working day with no check-in or approved leave)
  reason: string;
}

export interface LeaveMonthlyEmployeeSummary {
  user_id: string;
  user_name: string;
  user_role: UserRole;
  user_designation: string;
  is_active: boolean;
  attendance_days: number;
  elapsed_working_days: number;
  checked_in_all_workdays: boolean;
  missing_checkin_dates: string[];
  auto_marked_leave_days: number;
  auto_marked_leave_dates: string[];
  late_half_days: number;
  paid_half_days_used: number;
  paid_half_days_remaining: number;
  unpaid_half_days: number;
  medical_used: number;
  medical_remaining: number;
  medical_excess: number;
  personal_used: number;
  personal_remaining: number;
  personal_excess: number;
  pending_leave_days: number;
  unpaid_deduction_days: number;
}
