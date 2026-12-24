import { neon } from '@neondatabase/serverless';
import {
  User,
  Task,
  Blocker,
  NotificationItem,
  KudosItem,
  ClientDeliverable,
  DeliverableType,
  AttendanceRecord,
  OfficeLocationConfig,
  LeaveApplication,
  PushSubscriptionRecord,
} from '@/types';
import { getMonthWorkingDaysInfo, isLateCheckInIST } from './attendance-utils';

function toIsoString(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') {
    const parsed = new Date(val);
    return Number.isNaN(parsed.getTime()) ? val : parsed.toISOString();
  }
  return String(val);
}

function normalizeAttendanceRow(row: Record<string, unknown>): AttendanceRecord {
  const checkInIso = toIsoString(row.check_in_at) || new Date().toISOString();
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    user_name: row.user_name ? String(row.user_name) : undefined,
    user_role: row.user_role ? (String(row.user_role) as AttendanceRecord['user_role']) : undefined,
    user_designation: row.user_designation ? String(row.user_designation) : undefined,
    work_date: String(row.work_date),
    check_in_at: checkInIso,
    checkin_lat: Number(row.checkin_lat),
    checkin_lng: Number(row.checkin_lng),
    checkin_work_mode: String(row.checkin_work_mode) as AttendanceRecord['checkin_work_mode'],
    checkin_distance_from_office_m:
      row.checkin_distance_from_office_m !== null && row.checkin_distance_from_office_m !== undefined
        ? Number(row.checkin_distance_from_office_m)
        : null,
    checkin_outside_office_geofence: Boolean(row.checkin_outside_office_geofence),
    checkin_outside_geofence_reason: row.checkin_outside_geofence_reason
      ? String(row.checkin_outside_geofence_reason)
      : null,
    check_out_at: toIsoString(row.check_out_at),
    checkout_lat:
      row.checkout_lat !== null && row.checkout_lat !== undefined ? Number(row.checkout_lat) : null,
    checkout_lng:
      row.checkout_lng !== null && row.checkout_lng !== undefined ? Number(row.checkout_lng) : null,
    checkout_work_mode: row.checkout_work_mode
      ? (String(row.checkout_work_mode) as AttendanceRecord['checkout_work_mode'])
      : null,
    checkout_distance_from_checkin_m:
      row.checkout_distance_from_checkin_m !== null && row.checkout_distance_from_checkin_m !== undefined
        ? Number(row.checkout_distance_from_checkin_m)
        : null,
    checkout_distance_from_office_m:
      row.checkout_distance_from_office_m !== null && row.checkout_distance_from_office_m !== undefined
        ? Number(row.checkout_distance_from_office_m)
        : null,
    is_location_mismatch: Boolean(row.is_location_mismatch),
    location_mismatch_reason: row.location_mismatch_reason ? String(row.location_mismatch_reason) : null,
    is_manual_checkout: Boolean(row.is_manual_checkout),
    missed_checkout_note: row.missed_checkout_note ? String(row.missed_checkout_note) : null,
    duration_minutes:
      row.duration_minutes !== null && row.duration_minutes !== undefined
        ? Number(row.duration_minutes)
        : null,
    is_half_day: Boolean(row.is_half_day) || isLateCheckInIST(checkInIso),
    created_at: toIsoString(row.created_at) || new Date().toISOString(),
    updated_at: toIsoString(row.updated_at) || undefined,
  };
}

function normalizeLeaveRow(row: Record<string, unknown>): LeaveApplication {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    user_name: row.user_name ? String(row.user_name) : undefined,
    user_role: row.user_role ? (String(row.user_role) as LeaveApplication['user_role']) : undefined,
    user_designation: row.user_designation ? String(row.user_designation) : undefined,
    leave_type: String(row.leave_type) as LeaveApplication['leave_type'],
    start_date: String(row.start_date),
    end_date: String(row.end_date),
    days_count: Number(row.days_count || 0),
    reason: String(row.reason || ''),
    status: String(row.status || 'PENDING') as LeaveApplication['status'],
    reviewed_by: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewer_name: row.reviewer_name ? String(row.reviewer_name) : null,
    review_note: row.review_note ? String(row.review_note) : null,
    reviewed_at: toIsoString(row.reviewed_at),
    created_at: toIsoString(row.created_at) || new Date().toISOString(),
    updated_at: toIsoString(row.updated_at) || undefined,
  };
}

function normalizeOfficeRow(row: Record<string, unknown>): OfficeLocationConfig {
  return {
    id: String(row.id),
    label: String(row.label || 'Main Office'),
    lat: Number(row.lat),
    lng: Number(row.lng),
    radius_m: Number(row.radius_m || 500),
    updated_by: row.updated_by ? String(row.updated_by) : null,
    updated_at: toIsoString(row.updated_at) || new Date().toISOString(),
  };
}

// Initial seed administrator (Tanmay Kute)
const SEED_USERS: (User & { password_hash: string })[] = [
  {
    id: 'u-admin-tanmay',
    email: 'tanmay@firm.com',
    password_hash: 'password123',
    name: 'Tanmay Kute',
    role: 'ADMIN',
    designation: 'Managing Director · Digital Supremacy',
    phone: '+919876543210',
    avatar_url: '',
    is_active: true,
    is_on_leave: false,
    theme_skin: 'OBSIDIAN',
    sound_enabled: true,
    email_notifications: true,
    push_notifications: true,
    current_streak: 1,
    created_at: new Date().toISOString(),
  },
];

const SEED_TASKS: Task[] = [];

// In-Memory Database Class
export class InMemoryDB {
  users = [...SEED_USERS];
  tasks = [...SEED_TASKS];
  blockers: Blocker[] = [];
  notifications: NotificationItem[] = [];
  kudos: KudosItem[] = [];
  clientDeliverables: ClientDeliverable[] = [];
  officeConfig: OfficeLocationConfig | null = null;
  attendanceRecords: AttendanceRecord[] = [];
  leaveApplications: LeaveApplication[] = [];
  pushSubscriptions: PushSubscriptionRecord[] = [];

  async getUserByEmail(email: string, includeInactive = false) {
    return this.users.find((u) => u.email.toLowerCase() === email.toLowerCase() && (includeInactive || u.is_active));
  }

  async getUserById(id: string, includeInactive = true) {
    return this.users.find((u) => u.id === id && (includeInactive || u.is_active));
  }

  async getAllUsers(includeInactive = false) {
    return includeInactive ? this.users : this.users.filter((u) => u.is_active);
  }

  async createUser(user: User & { password_hash: string }) {
    this.users.push(user);
    return user;
  }

  async updateUser(id: string, updates: Partial<User & { password_hash?: string }>) {
    const idx = this.users.findIndex((u) => u.id === id);
    if (idx !== -1) {
      this.users[idx] = { ...this.users[idx], ...updates };
      return this.users[idx];
    }
    return null;
  }

  async deleteUser(id: string) {
    const idx = this.users.findIndex((u) => u.id === id);
    if (idx !== -1) {
      this.users.splice(idx, 1);
      this.attendanceRecords = this.attendanceRecords.filter((a) => a.user_id !== id);
      this.leaveApplications = this.leaveApplications.filter((l) => l.user_id !== id);
      return true;
    }
    return false;
  }

  async getTasksForUser(userId: string) {
    return this.tasks
      .filter((t) => t.assignee_id === userId)
      .map((t) => this.enrichTask(t));
  }

  async getAllTasks() {
    return this.tasks.map((t) => this.enrichTask(t));
  }

  async getTaskById(id: string) {
    const t = this.tasks.find((task) => task.id === id);
    return t ? this.enrichTask(t) : null;
  }

  enrichTask(task: Task): Task {
    const creator = this.users.find((u) => u.id === task.creator_id);
    const assignee = this.users.find((u) => u.id === task.assignee_id);
    const reviewer = task.reviewer_id ? this.users.find((u) => u.id === task.reviewer_id) : undefined;
    const activeBlocker = this.blockers.find(
      (b) => b.task_id === task.id && b.status === 'ACTIVE'
    );
    return {
      ...task,
      creator_name: creator?.name || 'Unknown',
      creator_role: creator?.role,
      assignee_name: assignee?.name || 'Unknown',
      assignee_role: assignee?.role,
      assignee_designation: assignee?.designation || '',
      reviewer_name: reviewer?.name,
      active_blocker: activeBlocker ? this.enrichBlocker(activeBlocker) : undefined,
    };
  }

  enrichBlocker(b: Blocker): Blocker {
    const task = this.tasks.find((t) => t.id === b.task_id);
    const blockingUser = b.blocking_user_id ? this.users.find((u) => u.id === b.blocking_user_id) : undefined;
    const blockedUser = task ? this.users.find((u) => u.id === task.assignee_id) : undefined;
    return {
      ...b,
      task_title: task?.title || '',
      blocking_user_name: blockingUser?.name,
      blocked_user_id: task?.assignee_id,
      blocked_user_name: blockedUser?.name,
    };
  }

  async syncTaskDeliverableDelta(
    clientName?: string,
    month?: string,
    type?: DeliverableType,
    delta?: number
  ) {
    if (!clientName || !month || !type || !delta) return;
    const normalizedName = clientName.trim().toLowerCase();
    const deliverables = await this.getClientDeliverables(month);
    const client = deliverables.find((c) => c.client_name.trim().toLowerCase() === normalizedName);
    if (client) {
      const updated = { ...client };
      if (type === 'REEL') {
        updated.completed_reels = Math.max(0, (updated.completed_reels || 0) + delta);
      } else if (type === 'GRAPHIC') {
        updated.completed_graphics = Math.max(0, (updated.completed_graphics || 0) + delta);
      }
      await this.upsertClientDeliverable(updated);
    }
  }

  async syncDeliverablesForTaskTransition(oldTask: Task | null, newTask: Task | null) {
    const wasContributed = Boolean(oldTask && oldTask.status === 'DONE' && oldTask.deliverable_stage === 'PUBLISHED' && oldTask.client_name && oldTask.deliverable_type);
    const isContributed = Boolean(newTask && newTask.status === 'DONE' && newTask.deliverable_stage === 'PUBLISHED' && newTask.client_name && newTask.deliverable_type);

    if (wasContributed && isContributed && oldTask && newTask) {
      const oldMonth = (oldTask.due_date || oldTask.created_at || '').slice(0, 7);
      const newMonth = (newTask.due_date || newTask.created_at || '').slice(0, 7);
      if (oldMonth === newMonth && oldTask.client_name === newTask.client_name && oldTask.deliverable_type === newTask.deliverable_type) {
        const delta = (newTask.deliverable_count || 1) - (oldTask.deliverable_count || 1);
        if (delta !== 0) {
          await this.syncTaskDeliverableDelta(newTask.client_name, newMonth, newTask.deliverable_type, delta);
        }
      } else {
        await this.syncTaskDeliverableDelta(oldTask.client_name, oldMonth, oldTask.deliverable_type, -(oldTask.deliverable_count || 1));
        await this.syncTaskDeliverableDelta(newTask.client_name, newMonth, newTask.deliverable_type, +(newTask.deliverable_count || 1));
      }
    } else if (wasContributed && !isContributed && oldTask) {
      const oldMonth = (oldTask.due_date || oldTask.created_at || '').slice(0, 7);
      await this.syncTaskDeliverableDelta(oldTask.client_name, oldMonth, oldTask.deliverable_type, -(oldTask.deliverable_count || 1));
    } else if (!wasContributed && isContributed && newTask) {
      const newMonth = (newTask.due_date || newTask.created_at || '').slice(0, 7);
      await this.syncTaskDeliverableDelta(newTask.client_name, newMonth, newTask.deliverable_type, +(newTask.deliverable_count || 1));
    }
  }

  async createTask(task: Task) {
    this.tasks.unshift(task);
    const enriched = this.enrichTask(task);
    await this.syncDeliverablesForTaskTransition(null, enriched);
    return enriched;
  }

  async updateTask(id: string, updates: Partial<Task>) {
    const idx = this.tasks.findIndex((t) => t.id === id);
    if (idx !== -1) {
      const oldTask = { ...this.tasks[idx] };
      this.tasks[idx] = { ...this.tasks[idx], ...updates };
      const enriched = this.enrichTask(this.tasks[idx]);
      await this.syncDeliverablesForTaskTransition(oldTask, enriched);
      return enriched;
    }
    return null;
  }

  async deleteTask(id: string) {
    const idx = this.tasks.findIndex((t) => t.id === id);
    if (idx !== -1) {
      const oldTask = { ...this.tasks[idx] };
      this.tasks.splice(idx, 1);
      await this.syncDeliverablesForTaskTransition(oldTask, null);
      return true;
    }
    return false;
  }

  async createBlocker(blocker: Blocker) {
    this.blockers.push(blocker);
    return this.enrichBlocker(blocker);
  }

  async resolveBlocker(blockerId: string) {
    const idx = this.blockers.findIndex((b) => b.id === blockerId);
    if (idx !== -1) {
      this.blockers[idx].status = 'RESOLVED';
      this.blockers[idx].resolved_at = new Date().toISOString();
      return this.enrichBlocker(this.blockers[idx]);
    }
    return null;
  }

  async getBlockersForUser(userId: string) {
    return this.blockers
      .filter((b) => b.blocking_user_id === userId && b.status === 'ACTIVE')
      .map((b) => this.enrichBlocker(b));
  }

  async getNotifications(userId: string) {
    return this.notifications.filter((n) => n.user_id === userId);
  }

  async createNotification(notif: NotificationItem) {
    this.notifications.unshift(notif);
    return notif;
  }

  async savePushSubscription(sub: PushSubscriptionRecord): Promise<PushSubscriptionRecord> {
    const idx = this.pushSubscriptions.findIndex((s) => s.endpoint === sub.endpoint);
    if (idx !== -1) {
      this.pushSubscriptions[idx] = { ...this.pushSubscriptions[idx], ...sub };
      return this.pushSubscriptions[idx];
    }
    this.pushSubscriptions.push(sub);
    return sub;
  }

  async getPushSubscriptionsForUser(userId: string): Promise<PushSubscriptionRecord[]> {
    return this.pushSubscriptions.filter((s) => s.user_id === userId);
  }

  async deletePushSubscription(endpoint: string, userId?: string): Promise<boolean> {
    const before = this.pushSubscriptions.length;
    this.pushSubscriptions = this.pushSubscriptions.filter(
      (s) => !(s.endpoint === endpoint && (!userId || s.user_id === userId))
    );
    return this.pushSubscriptions.length < before;
  }

  async markNotificationRead(id: string) {
    const n = this.notifications.find((notif) => notif.id === id);
    if (n) n.is_read = true;
    return n;
  }

  async markAllNotificationsRead(userId: string) {
    this.notifications.forEach((n) => {
      if (n.user_id === userId) n.is_read = true;
    });
    return true;
  }

  async addKudos(kudos: KudosItem) {
    this.kudos.unshift(kudos);
    return kudos;
  }

  async getClientDeliverables(month?: string): Promise<ClientDeliverable[]> {
    if (!month) {
      return this.clientDeliverables.filter((c) => c.is_active !== false);
    }

    // Auto-rollover: Find all historical clients whose earliest record month <= requested month
    const clientMap = new Map<string, ClientDeliverable[]>();
    for (const c of this.clientDeliverables) {
      const key = c.client_name.trim().toLowerCase();
      if (!clientMap.has(key)) clientMap.set(key, []);
      clientMap.get(key)!.push(c);
    }

    for (const [, records] of clientMap.entries()) {
      const earliestMonth = records.reduce((min, r) => (r.month < min ? r.month : min), records[0].month);
      if (earliestMonth <= month) {
        const hasCurrentMonthEntry = records.some((r) => r.month === month);
        if (!hasCurrentMonthEntry) {
          const priorRecords = records
            .filter((r) => r.month < month)
            .sort((a, b) => b.month.localeCompare(a.month));
          const latestPrior = priorRecords[0];

          if (latestPrior && latestPrior.is_active !== false) {
            const seeded: ClientDeliverable = {
              id: `cd-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              client_name: latestPrior.client_name,
              month,
              target_reels: latestPrior.target_reels || 0,
              completed_reels: 0,
              target_graphics: latestPrior.target_graphics || 0,
              completed_graphics: 0,
              notes: latestPrior.notes,
              is_active: true,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
            this.clientDeliverables.push(seeded);
          }
        }
      }
    }

    return this.clientDeliverables
      .filter((c) => c.month === month && c.is_active !== false)
      .sort((a, b) => a.client_name.localeCompare(b.client_name));
  }

  async upsertClientDeliverable(data: ClientDeliverable): Promise<ClientDeliverable> {
    const idx = this.clientDeliverables.findIndex((c) => c.id === data.id);
    if (idx !== -1) {
      this.clientDeliverables[idx] = { 
        ...this.clientDeliverables[idx], 
        ...data, 
        is_active: data.is_active !== undefined ? data.is_active : this.clientDeliverables[idx].is_active !== false,
        updated_at: new Date().toISOString() 
      };
      return this.clientDeliverables[idx];
    }
    const item = { 
      ...data, 
      is_active: data.is_active !== undefined ? data.is_active : true,
      created_at: data.created_at || new Date().toISOString(), 
      updated_at: new Date().toISOString() 
    };
    this.clientDeliverables.push(item);
    return item;
  }

  async deleteClientDeliverable(id: string, scope: 'month' | 'all' = 'month'): Promise<boolean> {
    const idx = this.clientDeliverables.findIndex((c) => c.id === id);
    if (idx === -1) return false;
    const target = this.clientDeliverables[idx];

    if (scope === 'all') {
      const targetName = target.client_name.trim().toLowerCase();
      this.clientDeliverables = this.clientDeliverables.filter(
        (c) => c.client_name.trim().toLowerCase() !== targetName
      );
      return true;
    } else {
      // Mark as inactive for this month to prevent auto-resurrection
      this.clientDeliverables[idx] = { ...target, is_active: false, updated_at: new Date().toISOString() };
      return true;
    }
  }

  async getOfficeLocationConfig(): Promise<OfficeLocationConfig | null> {
    return this.officeConfig ? { ...this.officeConfig } : null;
  }

  async upsertOfficeLocationConfig(config: OfficeLocationConfig): Promise<OfficeLocationConfig> {
    this.officeConfig = { ...config, updated_at: new Date().toISOString() };
    return { ...this.officeConfig };
  }

  async clearOfficeLocationConfig(): Promise<boolean> {
    this.officeConfig = null;
    return true;
  }

  private enrichAttendance(record: AttendanceRecord): AttendanceRecord {
    const u = this.users.find((user) => user.id === record.user_id);
    return {
      ...record,
      is_half_day: Boolean(record.is_half_day) || isLateCheckInIST(record.check_in_at),
      user_name: u?.name || record.user_name || 'Unknown',
      user_role: u?.role || record.user_role,
      user_designation: u?.designation || record.user_designation || '',
    };
  }

  async getAttendanceById(id: string): Promise<AttendanceRecord | null> {
    const found = this.attendanceRecords.find((r) => r.id === id);
    return found ? this.enrichAttendance(found) : null;
  }

  async getAttendanceForUserOnDate(userId: string, workDate: string): Promise<AttendanceRecord | null> {
    const found = this.attendanceRecords.find((r) => r.user_id === userId && r.work_date === workDate);
    return found ? this.enrichAttendance(found) : null;
  }

  async getUnclosedPriorAttendance(userId: string, todayDate: string): Promise<AttendanceRecord | null> {
    const matches = this.attendanceRecords
      .filter((r) => r.user_id === userId && r.work_date < todayDate && !r.check_out_at)
      .sort((a, b) => b.work_date.localeCompare(a.work_date));
    return matches[0] ? this.enrichAttendance(matches[0]) : null;
  }

  async createAttendanceRecord(record: AttendanceRecord): Promise<AttendanceRecord> {
    const exists = this.attendanceRecords.some(
      (r) => r.user_id === record.user_id && r.work_date === record.work_date
    );
    if (exists) {
      const err = new Error('Duplicate attendance shift for this date') as Error & { code?: string };
      err.code = '23505';
      throw err;
    }
    this.attendanceRecords.unshift(record);
    return this.enrichAttendance(record);
  }

  async updateAttendanceRecord(id: string, updates: Partial<AttendanceRecord>): Promise<AttendanceRecord | null> {
    const idx = this.attendanceRecords.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    this.attendanceRecords[idx] = {
      ...this.attendanceRecords[idx],
      ...updates,
      updated_at: new Date().toISOString(),
    };
    return this.enrichAttendance(this.attendanceRecords[idx]);
  }

  async getAttendanceReport(month: string, userId?: string): Promise<AttendanceRecord[]> {
    const prefix = `${month}-`;
    return this.attendanceRecords
      .filter((r) => r.work_date.startsWith(prefix) && (!userId || r.user_id === userId))
      .map((r) => this.enrichAttendance(r))
      .sort((a, b) => {
        const dateCmp = b.work_date.localeCompare(a.work_date);
        if (dateCmp !== 0) return dateCmp;
        return b.check_in_at.localeCompare(a.check_in_at);
      });
  }

  private enrichLeave(leave: LeaveApplication): LeaveApplication {
    const u = this.users.find((user) => user.id === leave.user_id);
    const reviewer = leave.reviewed_by ? this.users.find((user) => user.id === leave.reviewed_by) : undefined;
    return {
      ...leave,
      user_name: u?.name || leave.user_name || 'Unknown',
      user_role: u?.role || leave.user_role,
      user_designation: u?.designation || leave.user_designation || '',
      reviewer_name: reviewer?.name || leave.reviewer_name || null,
    };
  }

  async getLeaveApplications(month?: string, userId?: string): Promise<LeaveApplication[]> {
    let items = this.leaveApplications;
    if (userId) {
      items = items.filter((l) => l.user_id === userId);
    }
    if (month) {
      const { total_days } = getMonthWorkingDaysInfo(month);
      if (total_days === 0) return [];
      const monthStart = `${month}-01`;
      const monthEnd = `${month}-${String(total_days).padStart(2, '0')}`;
      items = items.filter((l) => l.start_date <= monthEnd && l.end_date >= monthStart);
    }
    return items
      .map((l) => this.enrichLeave(l))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async getLeaveApplicationById(id: string): Promise<LeaveApplication | null> {
    const found = this.leaveApplications.find((l) => l.id === id);
    return found ? this.enrichLeave(found) : null;
  }

  async createLeaveApplication(leave: LeaveApplication): Promise<LeaveApplication> {
    this.leaveApplications.unshift(leave);
    return this.enrichLeave(leave);
  }

  async updateLeaveApplication(id: string, updates: Partial<LeaveApplication>): Promise<LeaveApplication | null> {
    const idx = this.leaveApplications.findIndex((l) => l.id === id);
    if (idx === -1) return null;
    this.leaveApplications[idx] = {
      ...this.leaveApplications[idx],
      ...updates,
      updated_at: new Date().toISOString(),
    };
    return this.enrichLeave(this.leaveApplications[idx]);
  }

  async deleteLeaveApplication(id: string): Promise<boolean> {
    const idx = this.leaveApplications.findIndex((l) => l.id === id);
    if (idx === -1) return false;
    this.leaveApplications.splice(idx, 1);
    return true;
  }
}

// Neon Postgres Database Adapter Class
class NeonDB {
  private sql: ReturnType<typeof neon>;
  private schemaInitialized = false;
  private schemaPromise: Promise<void> | null = null;

  constructor(connectionString: string) {
    this.sql = neon(connectionString);
  }

  private async ensureSchema() {
    if (this.schemaInitialized) return;
    if (!this.schemaPromise) {
      this.schemaPromise = this.runSchemaInit().catch((err) => {
        this.schemaPromise = null;
        throw err;
      });
    }
    await this.schemaPromise;
  }

  private async runSchemaInit() {
    try {
      // Create tables if not exists
      await this.sql`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT UNIQUE NOT NULL,
          password_hash TEXT NOT NULL,
          name TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'EMPLOYEE',
          designation TEXT,
          phone TEXT,
          avatar_url TEXT,
          is_active BOOLEAN NOT NULL DEFAULT true,
          is_on_leave BOOLEAN NOT NULL DEFAULT false,
          theme_skin TEXT NOT NULL DEFAULT 'OBSIDIAN',
          sound_enabled BOOLEAN NOT NULL DEFAULT true,
          email_notifications BOOLEAN NOT NULL DEFAULT true,
          push_notifications BOOLEAN NOT NULL DEFAULT true,
          current_streak INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `;

      await this.sql`
        CREATE TABLE IF NOT EXISTS tasks (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          creator_id TEXT NOT NULL,
          assignee_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'TODO',
          is_urgent BOOLEAN NOT NULL DEFAULT false,
          due_date TEXT,
          deadline_extended BOOLEAN NOT NULL DEFAULT false,
          deliverable_link TEXT,
          completed_at TIMESTAMPTZ,
          review_started_at TIMESTAMPTZ,
          revision_note TEXT,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `;

      await this.sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS deadline_extended BOOLEAN DEFAULT false;`;
      await this.sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS kudos_badge TEXT;`;
      await this.sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS reviewer_id TEXT;`;
      await this.sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS client_id TEXT;`;
      await this.sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS client_name TEXT;`;
      await this.sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS deliverable_type TEXT;`;
      await this.sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS deliverable_stage TEXT;`;
      await this.sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS deliverable_count INTEGER DEFAULT 1;`;

      await this.sql`
        CREATE TABLE IF NOT EXISTS client_deliverables (
          id TEXT PRIMARY KEY,
          client_name TEXT NOT NULL,
          month TEXT NOT NULL,
          target_reels INTEGER NOT NULL DEFAULT 0,
          completed_reels INTEGER NOT NULL DEFAULT 0,
          target_graphics INTEGER NOT NULL DEFAULT 0,
          completed_graphics INTEGER NOT NULL DEFAULT 0,
          notes TEXT,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
      `;

      await this.sql`ALTER TABLE client_deliverables ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;`;

      await this.sql`
        CREATE TABLE IF NOT EXISTS blockers (
          id TEXT PRIMARY KEY,
          task_id TEXT NOT NULL,
          blocked_by_type TEXT NOT NULL,
          blocking_user_id TEXT,
          reason TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          resolved_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `;

      await this.sql`
        CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          actor_id TEXT NOT NULL,
          actor_name TEXT,
          task_id TEXT,
          type TEXT NOT NULL,
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          is_read BOOLEAN NOT NULL DEFAULT false,
          email_sent BOOLEAN NOT NULL DEFAULT false,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `;

      await this.sql`
        CREATE TABLE IF NOT EXISTS kudos (
          id TEXT PRIMARY KEY,
          task_id TEXT NOT NULL,
          from_user_id TEXT NOT NULL,
          from_user_name TEXT,
          to_user_id TEXT NOT NULL,
          badge_type TEXT NOT NULL,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `;

      await this.sql`
        CREATE TABLE IF NOT EXISTS office_settings (
          id TEXT PRIMARY KEY,
          label TEXT NOT NULL DEFAULT 'Main Office',
          lat DOUBLE PRECISION NOT NULL,
          lng DOUBLE PRECISION NOT NULL,
          radius_m INTEGER NOT NULL DEFAULT 500,
          updated_by TEXT,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `;

      await this.sql`
        CREATE TABLE IF NOT EXISTS attendance_records (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          work_date TEXT NOT NULL,
          check_in_at TIMESTAMPTZ NOT NULL,
          checkin_lat DOUBLE PRECISION NOT NULL,
          checkin_lng DOUBLE PRECISION NOT NULL,
          checkin_work_mode TEXT NOT NULL,
          checkin_distance_from_office_m DOUBLE PRECISION,
          checkin_outside_office_geofence BOOLEAN NOT NULL DEFAULT false,
          checkin_outside_geofence_reason TEXT,
          check_out_at TIMESTAMPTZ,
          checkout_lat DOUBLE PRECISION,
          checkout_lng DOUBLE PRECISION,
          checkout_work_mode TEXT,
          checkout_distance_from_checkin_m DOUBLE PRECISION,
          checkout_distance_from_office_m DOUBLE PRECISION,
          is_location_mismatch BOOLEAN NOT NULL DEFAULT false,
          location_mismatch_reason TEXT,
          is_manual_checkout BOOLEAN NOT NULL DEFAULT false,
          missed_checkout_note TEXT,
          duration_minutes INTEGER,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (user_id, work_date)
        );
      `;

      await this.sql`ALTER TABLE attendance_records ADD COLUMN IF NOT EXISTS checkin_outside_geofence_reason TEXT;`;
      await this.sql`ALTER TABLE attendance_records ADD COLUMN IF NOT EXISTS is_half_day BOOLEAN DEFAULT false;`;
      await this.sql`CREATE INDEX IF NOT EXISTS idx_attendance_user_date ON attendance_records (user_id, work_date);`;
      await this.sql`CREATE INDEX IF NOT EXISTS idx_attendance_work_date ON attendance_records (work_date);`;

      await this.sql`
        CREATE TABLE IF NOT EXISTS leave_applications (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          leave_type TEXT NOT NULL,
          start_date TEXT NOT NULL,
          end_date TEXT NOT NULL,
          days_count INTEGER NOT NULL,
          reason TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          reviewed_by TEXT,
          review_note TEXT,
          reviewed_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `;
      await this.sql`CREATE INDEX IF NOT EXISTS idx_leaves_user_dates ON leave_applications (user_id, start_date, end_date);`;

      await this.sql`
        CREATE TABLE IF NOT EXISTS push_subscriptions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          endpoint TEXT UNIQUE NOT NULL,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `;
      await this.sql`CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions (user_id);`;

      // Seed initial admin if users table is empty
      const existing = (await this.sql`SELECT COUNT(*)::int AS count FROM users;`) as unknown as { count: number }[];
      if (existing[0]?.count === 0) {
        for (const u of SEED_USERS) {
          await this.sql`
            INSERT INTO users (id, email, password_hash, name, role, designation, phone, current_streak)
            VALUES (${u.id}, ${u.email}, ${u.password_hash}, ${u.name}, ${u.role}, ${u.designation}, ${u.phone}, ${u.current_streak});
          `;
        }
      }

      this.schemaInitialized = true;
    } catch (e) {
      console.error('Neon schema initialization error:', e);
      throw e;
    }
  }

  async getUserByEmail(email: string, includeInactive = false) {
    await this.ensureSchema();
    const rows = includeInactive
      ? ((await this.sql`SELECT * FROM users WHERE LOWER(email) = LOWER(${email}) LIMIT 1;`) as unknown as (User & { password_hash: string })[])
      : ((await this.sql`SELECT * FROM users WHERE LOWER(email) = LOWER(${email}) AND is_active = true LIMIT 1;`) as unknown as (User & { password_hash: string })[]);
    return rows[0] || null;
  }

  async getUserById(id: string) {
    await this.ensureSchema();
    const rows = (await this.sql`SELECT * FROM users WHERE id = ${id} LIMIT 1;`) as unknown as User[];
    return rows[0] || null;
  }

  async getAllUsers(includeInactive = false) {
    await this.ensureSchema();
    const rows = includeInactive
      ? await this.sql`SELECT * FROM users ORDER BY name ASC;`
      : await this.sql`SELECT * FROM users WHERE is_active = true ORDER BY name ASC;`;
    return rows as unknown as User[];
  }

  async createUser(user: User & { password_hash: string }) {
    await this.ensureSchema();
    await this.sql`
      INSERT INTO users (id, email, password_hash, name, role, designation, phone)
      VALUES (${user.id}, ${user.email}, ${user.password_hash}, ${user.name}, ${user.role}, ${user.designation}, ${user.phone});
    `;
    return user;
  }

  async updateUser(id: string, updates: Partial<User & { password_hash?: string }>) {
    await this.ensureSchema();
    // Dynamic update helper
    const current = (await this.getUserById(id)) as (User & { password_hash?: string }) | null;
    if (!current) return null;
    const merged = { ...current, ...updates };
    await this.sql`
      UPDATE users SET 
        name = ${merged.name},
        email = ${merged.email.trim().toLowerCase()},
        role = ${merged.role},
        designation = ${merged.designation},
        phone = ${merged.phone || null},
        password_hash = ${merged.password_hash || current.password_hash || 'password123'},
        theme_skin = ${merged.theme_skin},
        sound_enabled = ${merged.sound_enabled},
        push_notifications = ${merged.push_notifications !== undefined ? merged.push_notifications : true},
        is_active = ${merged.is_active !== undefined ? merged.is_active : true},
        is_on_leave = ${merged.is_on_leave},
        current_streak = ${merged.current_streak}
      WHERE id = ${id};
    `;
    return merged;
  }

  async deleteUser(id: string) {
    await this.ensureSchema();
    await this.sql`DELETE FROM leave_applications WHERE user_id = ${id};`;
    await this.sql`DELETE FROM attendance_records WHERE user_id = ${id};`;
    await this.sql`DELETE FROM kudos WHERE from_user_id = ${id} OR to_user_id = ${id};`;
    await this.sql`DELETE FROM notifications WHERE user_id = ${id} OR actor_id = ${id};`;
    await this.sql`DELETE FROM blockers WHERE blocking_user_id = ${id} OR task_id IN (SELECT id FROM tasks WHERE assignee_id = ${id} OR creator_id = ${id});`;
    await this.sql`DELETE FROM tasks WHERE assignee_id = ${id} OR creator_id = ${id};`;
    await this.sql`DELETE FROM users WHERE id = ${id};`;
    return true;
  }

  async getTasksForUser(userId: string) {
    await this.ensureSchema();
    const tasks = (await this.sql`
      SELECT t.*, 
        u_creator.name as creator_name, 
        u_creator.role as creator_role, 
        u_assignee.name as assignee_name, 
        u_assignee.role as assignee_role,
        u_assignee.designation as assignee_designation,
        u_reviewer.name as reviewer_name
      FROM tasks t
      LEFT JOIN users u_creator ON t.creator_id = u_creator.id
      LEFT JOIN users u_assignee ON t.assignee_id = u_assignee.id
      LEFT JOIN users u_reviewer ON t.reviewer_id = u_reviewer.id
      WHERE t.assignee_id = ${userId}
      ORDER BY t.created_at DESC;
    `) as unknown as Task[];
    return this.attachBlockers(tasks);
  }

  async getAllTasks() {
    await this.ensureSchema();
    const tasks = (await this.sql`
      SELECT t.*, 
        u_creator.name as creator_name, 
        u_creator.role as creator_role, 
        u_assignee.name as assignee_name, 
        u_assignee.role as assignee_role,
        u_assignee.designation as assignee_designation,
        u_reviewer.name as reviewer_name
      FROM tasks t
      LEFT JOIN users u_creator ON t.creator_id = u_creator.id
      LEFT JOIN users u_assignee ON t.assignee_id = u_assignee.id
      LEFT JOIN users u_reviewer ON t.reviewer_id = u_reviewer.id
      ORDER BY t.created_at DESC;
    `) as unknown as Task[];
    return this.attachBlockers(tasks);
  }

  private async attachBlockers(tasks: Task[]) {
    if (tasks.length === 0) return [];
    const blockers = (await this.sql`
      SELECT b.*, t.title as task_title, t.assignee_id as blocked_user_id, u_blocker.name as blocking_user_name, u_blocked.name as blocked_user_name
      FROM blockers b
      LEFT JOIN tasks t ON b.task_id = t.id
      LEFT JOIN users u_blocker ON b.blocking_user_id = u_blocker.id
      LEFT JOIN users u_blocked ON t.assignee_id = u_blocked.id
      WHERE b.status = 'ACTIVE';
    `) as unknown as Blocker[];

    return tasks.map((t) => ({
      ...t,
      active_blocker: blockers.find((b) => b.task_id === t.id),
    }));
  }

  async getTaskById(id: string) {
    await this.ensureSchema();
    const rows = (await this.sql`
      SELECT t.*, 
        u_creator.name as creator_name, 
        u_creator.role as creator_role, 
        u_assignee.name as assignee_name, 
        u_assignee.role as assignee_role,
        u_assignee.designation as assignee_designation,
        u_reviewer.name as reviewer_name
      FROM tasks t
      LEFT JOIN users u_creator ON t.creator_id = u_creator.id
      LEFT JOIN users u_assignee ON t.assignee_id = u_assignee.id
      LEFT JOIN users u_reviewer ON t.reviewer_id = u_reviewer.id
      WHERE t.id = ${id}
      LIMIT 1;
    `) as unknown as Task[];
    if (rows.length === 0) return null;
    const enriched = await this.attachBlockers([rows[0]]);
    return enriched[0];
  }

  async syncTaskDeliverableDelta(
    clientName?: string,
    month?: string,
    type?: DeliverableType,
    delta?: number
  ) {
    if (!clientName || !month || !type || !delta) return;
    await this.ensureSchema();
    const deliverables = await this.getClientDeliverables(month);
    const normalizedName = clientName.trim().toLowerCase();
    const client = deliverables.find((c) => c.client_name.trim().toLowerCase() === normalizedName);
    if (client) {
      if (type === 'REEL') {
        const newVal = Math.max(0, (client.completed_reels || 0) + delta);
        await this.sql`UPDATE client_deliverables SET completed_reels = ${newVal}, updated_at = NOW() WHERE id = ${client.id};`;
      } else if (type === 'GRAPHIC') {
        const newVal = Math.max(0, (client.completed_graphics || 0) + delta);
        await this.sql`UPDATE client_deliverables SET completed_graphics = ${newVal}, updated_at = NOW() WHERE id = ${client.id};`;
      }
    }
  }

  async syncDeliverablesForTaskTransition(oldTask: Task | null, newTask: Task | null) {
    const wasContributed = Boolean(oldTask && oldTask.status === 'DONE' && oldTask.deliverable_stage === 'PUBLISHED' && oldTask.client_name && oldTask.deliverable_type);
    const isContributed = Boolean(newTask && newTask.status === 'DONE' && newTask.deliverable_stage === 'PUBLISHED' && newTask.client_name && newTask.deliverable_type);

    if (wasContributed && isContributed && oldTask && newTask) {
      const oldMonth = (oldTask.due_date || oldTask.created_at || '').slice(0, 7);
      const newMonth = (newTask.due_date || newTask.created_at || '').slice(0, 7);
      if (oldMonth === newMonth && oldTask.client_name === newTask.client_name && oldTask.deliverable_type === newTask.deliverable_type) {
        const delta = (newTask.deliverable_count || 1) - (oldTask.deliverable_count || 1);
        if (delta !== 0) {
          await this.syncTaskDeliverableDelta(newTask.client_name, newMonth, newTask.deliverable_type, delta);
        }
      } else {
        await this.syncTaskDeliverableDelta(oldTask.client_name, oldMonth, oldTask.deliverable_type, -(oldTask.deliverable_count || 1));
        await this.syncTaskDeliverableDelta(newTask.client_name, newMonth, newTask.deliverable_type, +(newTask.deliverable_count || 1));
      }
    } else if (wasContributed && !isContributed && oldTask) {
      const oldMonth = (oldTask.due_date || oldTask.created_at || '').slice(0, 7);
      await this.syncTaskDeliverableDelta(oldTask.client_name, oldMonth, oldTask.deliverable_type, -(oldTask.deliverable_count || 1));
    } else if (!wasContributed && isContributed && newTask) {
      const newMonth = (newTask.due_date || newTask.created_at || '').slice(0, 7);
      await this.syncTaskDeliverableDelta(newTask.client_name, newMonth, newTask.deliverable_type, +(newTask.deliverable_count || 1));
    }
  }

  async createTask(task: Task) {
    await this.ensureSchema();
    await this.sql`
      INSERT INTO tasks (
        id, title, creator_id, assignee_id, reviewer_id, status, is_urgent, due_date, deadline_extended, deliverable_link, kudos_badge,
        client_id, client_name, deliverable_type, deliverable_stage, deliverable_count
      )
      VALUES (
        ${task.id}, ${task.title}, ${task.creator_id}, ${task.assignee_id}, ${task.reviewer_id || null}, ${task.status}, ${task.is_urgent}, ${task.due_date}, 
        ${Boolean(task.deadline_extended)}, ${task.deliverable_link || null}, ${task.kudos_badge || null},
        ${task.client_id || null}, ${task.client_name || null}, ${task.deliverable_type || null}, ${task.deliverable_stage || null}, ${task.deliverable_count || 1}
      );
    `;
    const created = await this.getTaskById(task.id) as Task;
    await this.syncDeliverablesForTaskTransition(null, created);
    return created;
  }

  async updateTask(id: string, updates: Partial<Task>) {
    await this.ensureSchema();
    const current = await this.getTaskById(id);
    if (!current) return null;
    const merged = { ...current, ...updates };
    await this.sql`
      UPDATE tasks SET
        title = ${merged.title},
        assignee_id = ${merged.assignee_id},
        reviewer_id = ${merged.reviewer_id || null},
        status = ${merged.status},
        is_urgent = ${merged.is_urgent},
        due_date = ${merged.due_date || null},
        deadline_extended = ${Boolean(merged.deadline_extended)},
        deliverable_link = ${merged.deliverable_link || null},
        completed_at = ${merged.completed_at ? new Date(merged.completed_at) : null},
        review_started_at = ${merged.review_started_at ? new Date(merged.review_started_at) : null},
        revision_note = ${merged.revision_note || null},
        kudos_badge = ${merged.kudos_badge || null},
        client_id = ${merged.client_id || null},
        client_name = ${merged.client_name || null},
        deliverable_type = ${merged.deliverable_type || null},
        deliverable_stage = ${merged.deliverable_stage || null},
        deliverable_count = ${merged.deliverable_count || 1}
      WHERE id = ${id};
    `;
    const updated = await this.getTaskById(id);
    await this.syncDeliverablesForTaskTransition(current, updated);
    return updated;
  }

  async deleteTask(id: string) {
    await this.ensureSchema();
    const current = await this.getTaskById(id);
    await this.sql`DELETE FROM tasks WHERE id = ${id};`;
    if (current) {
      await this.syncDeliverablesForTaskTransition(current, null);
    }
    return true;
  }

  async createBlocker(blocker: Blocker) {
    await this.ensureSchema();
    await this.sql`
      INSERT INTO blockers (id, task_id, blocked_by_type, blocking_user_id, reason, status)
      VALUES (${blocker.id}, ${blocker.task_id}, ${blocker.blocked_by_type}, ${blocker.blocking_user_id || null}, ${blocker.reason}, 'ACTIVE');
    `;
    return blocker;
  }

  async resolveBlocker(blockerId: string) {
    await this.ensureSchema();
    await this.sql`
      UPDATE blockers SET status = 'RESOLVED', resolved_at = NOW()
      WHERE id = ${blockerId};
    `;
    const rows = (await this.sql`
      SELECT b.*, t.title as task_title, t.assignee_id as blocked_user_id, u_blocker.name as blocking_user_name, u_blocked.name as blocked_user_name
      FROM blockers b
      LEFT JOIN tasks t ON b.task_id = t.id
      LEFT JOIN users u_blocker ON b.blocking_user_id = u_blocker.id
      LEFT JOIN users u_blocked ON t.assignee_id = u_blocked.id
      WHERE b.id = ${blockerId}
      LIMIT 1;
    `) as unknown as Blocker[];
    return rows[0] || null;
  }

  async getBlockersForUser(userId: string) {
    await this.ensureSchema();
    const rows = (await this.sql`
      SELECT b.*, t.title as task_title, t.assignee_id as blocked_user_id, u_blocker.name as blocking_user_name, u_blocked.name as blocked_user_name
      FROM blockers b
      LEFT JOIN tasks t ON b.task_id = t.id
      LEFT JOIN users u_blocker ON b.blocking_user_id = u_blocker.id
      LEFT JOIN users u_blocked ON t.assignee_id = u_blocked.id
      WHERE b.blocking_user_id = ${userId} AND b.status = 'ACTIVE';
    `) as unknown as Blocker[];
    return rows;
  }

  async getNotifications(userId: string) {
    await this.ensureSchema();
    const rows = (await this.sql`
      SELECT * FROM notifications WHERE user_id = ${userId} ORDER BY created_at DESC;
    `) as unknown as NotificationItem[];
    return rows;
  }

  async createNotification(notif: NotificationItem) {
    await this.ensureSchema();
    await this.sql`
      INSERT INTO notifications (id, user_id, actor_id, actor_name, task_id, type, title, body, is_read)
      VALUES (${notif.id}, ${notif.user_id}, ${notif.actor_id}, ${notif.actor_name || null}, ${notif.task_id || null}, ${notif.type}, ${notif.title}, ${notif.body}, false);
    `;
    try {
      const recipient = await this.getUserById(notif.user_id);
      if (recipient && recipient.push_notifications !== false) {
        const subs = await this.getPushSubscriptionsForUser(notif.user_id);
        if (subs.length > 0) {
          const url =
            notif.type === 'LEAVE_REQUESTED' || notif.type === 'LEAVE_STATUS'
              ? '/?view=leaves'
              : (notif.type === 'NEEDS_REVIEW' || notif.type === 'TASK_BLOCKED') &&
                  (recipient.role === 'ADMIN' || recipient.role === 'MANAGER')
                ? '/?view=team'
                : '/?view=my';
          const { dispatchWebPush } = await import('./push');
          await dispatchWebPush(
            subs,
            { title: notif.title, body: notif.body, url, tag: notif.id },
            (endpoint) => this.deletePushSubscription(endpoint)
          );
        }
      }
    } catch {
      // Never block notification creation if Web Push fails
    }
    return notif;
  }

  async savePushSubscription(sub: PushSubscriptionRecord): Promise<PushSubscriptionRecord> {
    await this.ensureSchema();
    await this.sql`
      INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth)
      VALUES (${sub.id}, ${sub.user_id}, ${sub.endpoint}, ${sub.p256dh}, ${sub.auth})
      ON CONFLICT (endpoint) DO UPDATE SET
        user_id = EXCLUDED.user_id,
        p256dh = EXCLUDED.p256dh,
        auth = EXCLUDED.auth;
    `;
    return sub;
  }

  async getPushSubscriptionsForUser(userId: string): Promise<PushSubscriptionRecord[]> {
    await this.ensureSchema();
    const rows = (await this.sql`
      SELECT id, user_id, endpoint, p256dh, auth, created_at
      FROM push_subscriptions
      WHERE user_id = ${userId};
    `) as unknown as PushSubscriptionRecord[];
    return rows.map((r) => ({
      ...r,
      created_at: toIsoString(r.created_at) || new Date().toISOString(),
    }));
  }

  async deletePushSubscription(endpoint: string, userId?: string): Promise<boolean> {
    await this.ensureSchema();
    if (userId) {
      await this.sql`DELETE FROM push_subscriptions WHERE endpoint = ${endpoint} AND user_id = ${userId};`;
    } else {
      await this.sql`DELETE FROM push_subscriptions WHERE endpoint = ${endpoint};`;
    }
    return true;
  }

  async markNotificationRead(id: string) {
    await this.ensureSchema();
    await this.sql`UPDATE notifications SET is_read = true WHERE id = ${id};`;
    return { id, is_read: true };
  }

  async markAllNotificationsRead(userId: string) {
    await this.ensureSchema();
    await this.sql`UPDATE notifications SET is_read = true WHERE user_id = ${userId};`;
    return true;
  }

  async addKudos(kudos: KudosItem) {
    await this.ensureSchema();
    await this.sql`
      INSERT INTO kudos (id, task_id, from_user_id, from_user_name, to_user_id, badge_type)
      VALUES (${kudos.id}, ${kudos.task_id}, ${kudos.from_user_id}, ${kudos.from_user_name || null}, ${kudos.to_user_id}, ${kudos.badge_type});
    `;
    return kudos;
  }

  async getClientDeliverables(month?: string): Promise<ClientDeliverable[]> {
    await this.ensureSchema();
    if (!month) {
      return (await this.sql`
        SELECT * FROM client_deliverables 
        WHERE (is_active IS NULL OR is_active = true)
        ORDER BY month DESC, client_name ASC;
      `) as unknown as ClientDeliverable[];
    }

    // 1. Fetch all records across all months to compute rollover
    const allRecords = (await this.sql`
      SELECT * FROM client_deliverables ORDER BY month ASC;
    `) as unknown as ClientDeliverable[];

    // 2. Discover client earliest months and missing entries for requested month
    const clientMap = new Map<string, ClientDeliverable[]>();
    for (const r of allRecords) {
      const key = r.client_name.trim().toLowerCase();
      if (!clientMap.has(key)) clientMap.set(key, []);
      clientMap.get(key)!.push(r);
    }

    const toInsert: ClientDeliverable[] = [];

    for (const [, records] of clientMap.entries()) {
      const earliestMonth = records.reduce((min, r) => (r.month < min ? r.month : min), records[0].month);
      if (earliestMonth <= month) {
        const hasMonthEntry = records.some((r) => r.month === month);
        if (!hasMonthEntry) {
          const priorRecords = records
            .filter((r) => r.month < month)
            .sort((a, b) => b.month.localeCompare(a.month));
          const latestPrior = priorRecords[0];

          if (latestPrior && latestPrior.is_active !== false) {
            toInsert.push({
              id: `cd-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              client_name: latestPrior.client_name,
              month,
              target_reels: latestPrior.target_reels || 0,
              completed_reels: 0,
              target_graphics: latestPrior.target_graphics || 0,
              completed_graphics: 0,
              notes: latestPrior.notes,
              is_active: true,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            });
          }
        }
      }
    }

    // Batch insert any auto-seeded records
    if (toInsert.length > 0) {
      for (const item of toInsert) {
        await this.sql`
          INSERT INTO client_deliverables (
            id, client_name, month, target_reels, completed_reels, target_graphics, completed_graphics, notes, is_active, updated_at
          ) VALUES (
            ${item.id}, ${item.client_name}, ${item.month}, ${item.target_reels || 0}, 0,
            ${item.target_graphics || 0}, 0, ${item.notes || null}, true, NOW()
          )
          ON CONFLICT (id) DO NOTHING;
        `;
      }
    }

    return (await this.sql`
      SELECT * FROM client_deliverables 
      WHERE month = ${month} AND (is_active IS NULL OR is_active = true)
      ORDER BY client_name ASC;
    `) as unknown as ClientDeliverable[];
  }

  async upsertClientDeliverable(data: ClientDeliverable): Promise<ClientDeliverable> {
    await this.ensureSchema();
    await this.sql`
      INSERT INTO client_deliverables (
        id, client_name, month, target_reels, completed_reels, target_graphics, completed_graphics, notes, is_active, updated_at
      ) VALUES (
        ${data.id}, ${data.client_name}, ${data.month}, ${data.target_reels || 0}, ${data.completed_reels || 0}, 
        ${data.target_graphics || 0}, ${data.completed_graphics || 0}, ${data.notes || null}, ${data.is_active !== undefined ? data.is_active : true}, NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        client_name = EXCLUDED.client_name,
        month = EXCLUDED.month,
        target_reels = EXCLUDED.target_reels,
        completed_reels = EXCLUDED.completed_reels,
        target_graphics = EXCLUDED.target_graphics,
        completed_graphics = EXCLUDED.completed_graphics,
        notes = EXCLUDED.notes,
        is_active = EXCLUDED.is_active,
        updated_at = NOW();
    `;
    const rows = (await this.sql`SELECT * FROM client_deliverables WHERE id = ${data.id} LIMIT 1;`) as unknown as ClientDeliverable[];
    return rows[0];
  }

  async deleteClientDeliverable(id: string, scope: 'month' | 'all' = 'month'): Promise<boolean> {
    await this.ensureSchema();
    if (scope === 'all') {
      const rows = (await this.sql`SELECT client_name FROM client_deliverables WHERE id = ${id} LIMIT 1;`) as unknown as { client_name: string }[];
      if (rows[0]?.client_name) {
        await this.sql`DELETE FROM client_deliverables WHERE LOWER(TRIM(client_name)) = LOWER(TRIM(${rows[0].client_name}));`;
        return true;
      }
      await this.sql`DELETE FROM client_deliverables WHERE id = ${id};`;
      return true;
    } else {
      // Month-specific removal: mark inactive for this month to prevent re-seeding
      await this.sql`UPDATE client_deliverables SET is_active = false, updated_at = NOW() WHERE id = ${id};`;
      return true;
    }
  }

  async getOfficeLocationConfig(): Promise<OfficeLocationConfig | null> {
    await this.ensureSchema();
    const rows = (await this.sql`
      SELECT * FROM office_settings WHERE id = 'default' LIMIT 1;
    `) as unknown as Record<string, unknown>[];
    return rows[0] ? normalizeOfficeRow(rows[0]) : null;
  }

  async upsertOfficeLocationConfig(config: OfficeLocationConfig): Promise<OfficeLocationConfig> {
    await this.ensureSchema();
    await this.sql`
      INSERT INTO office_settings (id, label, lat, lng, radius_m, updated_by, updated_at)
      VALUES ('default', ${config.label}, ${config.lat}, ${config.lng}, ${config.radius_m || 500}, ${config.updated_by || null}, NOW())
      ON CONFLICT (id) DO UPDATE SET
        label = EXCLUDED.label,
        lat = EXCLUDED.lat,
        lng = EXCLUDED.lng,
        radius_m = EXCLUDED.radius_m,
        updated_by = EXCLUDED.updated_by,
        updated_at = NOW();
    `;
    const saved = await this.getOfficeLocationConfig();
    return saved!;
  }

  async clearOfficeLocationConfig(): Promise<boolean> {
    await this.ensureSchema();
    await this.sql`DELETE FROM office_settings WHERE id = 'default';`;
    return true;
  }

  async getAttendanceById(id: string): Promise<AttendanceRecord | null> {
    await this.ensureSchema();
    const rows = (await this.sql`
      SELECT a.*, u.name as user_name, u.role as user_role, u.designation as user_designation
      FROM attendance_records a
      LEFT JOIN users u ON a.user_id = u.id
      WHERE a.id = ${id}
      LIMIT 1;
    `) as unknown as Record<string, unknown>[];
    return rows[0] ? normalizeAttendanceRow(rows[0]) : null;
  }

  async getAttendanceForUserOnDate(userId: string, workDate: string): Promise<AttendanceRecord | null> {
    await this.ensureSchema();
    const rows = (await this.sql`
      SELECT a.*, u.name as user_name, u.role as user_role, u.designation as user_designation
      FROM attendance_records a
      LEFT JOIN users u ON a.user_id = u.id
      WHERE a.user_id = ${userId} AND a.work_date = ${workDate}
      LIMIT 1;
    `) as unknown as Record<string, unknown>[];
    return rows[0] ? normalizeAttendanceRow(rows[0]) : null;
  }

  async getUnclosedPriorAttendance(userId: string, todayDate: string): Promise<AttendanceRecord | null> {
    await this.ensureSchema();
    const rows = (await this.sql`
      SELECT a.*, u.name as user_name, u.role as user_role, u.designation as user_designation
      FROM attendance_records a
      LEFT JOIN users u ON a.user_id = u.id
      WHERE a.user_id = ${userId} AND a.work_date < ${todayDate} AND a.check_out_at IS NULL
      ORDER BY a.work_date DESC
      LIMIT 1;
    `) as unknown as Record<string, unknown>[];
    return rows[0] ? normalizeAttendanceRow(rows[0]) : null;
  }

  async createAttendanceRecord(record: AttendanceRecord): Promise<AttendanceRecord> {
    await this.ensureSchema();
    await this.sql`
      INSERT INTO attendance_records (
        id, user_id, work_date, check_in_at, checkin_lat, checkin_lng, checkin_work_mode,
        checkin_distance_from_office_m, checkin_outside_office_geofence, checkin_outside_geofence_reason,
        check_out_at, checkout_lat, checkout_lng, checkout_work_mode,
        checkout_distance_from_checkin_m, checkout_distance_from_office_m,
        is_location_mismatch, location_mismatch_reason, is_manual_checkout,
        missed_checkout_note, duration_minutes, is_half_day
      ) VALUES (
        ${record.id}, ${record.user_id}, ${record.work_date}, ${new Date(record.check_in_at)},
        ${record.checkin_lat}, ${record.checkin_lng}, ${record.checkin_work_mode},
        ${record.checkin_distance_from_office_m ?? null}, ${Boolean(record.checkin_outside_office_geofence)},
        ${record.checkin_outside_geofence_reason || null},
        ${record.check_out_at ? new Date(record.check_out_at) : null},
        ${record.checkout_lat ?? null}, ${record.checkout_lng ?? null}, ${record.checkout_work_mode || null},
        ${record.checkout_distance_from_checkin_m ?? null}, ${record.checkout_distance_from_office_m ?? null},
        ${Boolean(record.is_location_mismatch)}, ${record.location_mismatch_reason || null},
        ${Boolean(record.is_manual_checkout)}, ${record.missed_checkout_note || null},
        ${record.duration_minutes ?? null}, ${Boolean(record.is_half_day)}
      );
    `;
    return (await this.getAttendanceById(record.id))!;
  }

  async updateAttendanceRecord(id: string, updates: Partial<AttendanceRecord>): Promise<AttendanceRecord | null> {
    await this.ensureSchema();
    const current = await this.getAttendanceById(id);
    if (!current) return null;
    const merged = { ...current, ...updates };
    await this.sql`
      UPDATE attendance_records SET
        check_out_at = ${merged.check_out_at ? new Date(merged.check_out_at) : null},
        checkout_lat = ${merged.checkout_lat ?? null},
        checkout_lng = ${merged.checkout_lng ?? null},
        checkout_work_mode = ${merged.checkout_work_mode || null},
        checkout_distance_from_checkin_m = ${merged.checkout_distance_from_checkin_m ?? null},
        checkout_distance_from_office_m = ${merged.checkout_distance_from_office_m ?? null},
        is_location_mismatch = ${Boolean(merged.is_location_mismatch)},
        location_mismatch_reason = ${merged.location_mismatch_reason || null},
        is_manual_checkout = ${Boolean(merged.is_manual_checkout)},
        missed_checkout_note = ${merged.missed_checkout_note || null},
        duration_minutes = ${merged.duration_minutes ?? null},
        updated_at = NOW()
      WHERE id = ${id};
    `;
    return await this.getAttendanceById(id);
  }

  async getAttendanceReport(month: string, userId?: string): Promise<AttendanceRecord[]> {
    await this.ensureSchema();
    const pattern = `${month}-%`;
    const rows = userId
      ? ((await this.sql`
          SELECT a.*, u.name as user_name, u.role as user_role, u.designation as user_designation
          FROM attendance_records a
          LEFT JOIN users u ON a.user_id = u.id
          WHERE a.work_date LIKE ${pattern} AND a.user_id = ${userId}
          ORDER BY a.work_date DESC, a.check_in_at DESC;
        `) as unknown as Record<string, unknown>[])
      : ((await this.sql`
          SELECT a.*, u.name as user_name, u.role as user_role, u.designation as user_designation
          FROM attendance_records a
          LEFT JOIN users u ON a.user_id = u.id
          WHERE a.work_date LIKE ${pattern}
          ORDER BY a.work_date DESC, a.check_in_at DESC;
        `) as unknown as Record<string, unknown>[]);
    return rows.map((r) => normalizeAttendanceRow(r));
  }

  async getLeaveApplications(month?: string, userId?: string): Promise<LeaveApplication[]> {
    await this.ensureSchema();
    let monthStart: string | null = null;
    let monthEnd: string | null = null;
    if (month) {
      const { total_days } = getMonthWorkingDaysInfo(month);
      if (total_days === 0) return [];
      monthStart = `${month}-01`;
      monthEnd = `${month}-${String(total_days).padStart(2, '0')}`;
    }

    const rows =
      userId && monthStart && monthEnd
        ? ((await this.sql`
            SELECT l.*, u.name as user_name, u.role as user_role, u.designation as user_designation, u_rev.name as reviewer_name
            FROM leave_applications l
            LEFT JOIN users u ON l.user_id = u.id
            LEFT JOIN users u_rev ON l.reviewed_by = u_rev.id
            WHERE l.user_id = ${userId} AND l.start_date <= ${monthEnd} AND l.end_date >= ${monthStart}
            ORDER BY l.created_at DESC;
          `) as unknown as Record<string, unknown>[])
        : userId
        ? ((await this.sql`
            SELECT l.*, u.name as user_name, u.role as user_role, u.designation as user_designation, u_rev.name as reviewer_name
            FROM leave_applications l
            LEFT JOIN users u ON l.user_id = u.id
            LEFT JOIN users u_rev ON l.reviewed_by = u_rev.id
            WHERE l.user_id = ${userId}
            ORDER BY l.created_at DESC;
          `) as unknown as Record<string, unknown>[])
        : monthStart && monthEnd
        ? ((await this.sql`
            SELECT l.*, u.name as user_name, u.role as user_role, u.designation as user_designation, u_rev.name as reviewer_name
            FROM leave_applications l
            LEFT JOIN users u ON l.user_id = u.id
            LEFT JOIN users u_rev ON l.reviewed_by = u_rev.id
            WHERE l.start_date <= ${monthEnd} AND l.end_date >= ${monthStart}
            ORDER BY l.created_at DESC;
          `) as unknown as Record<string, unknown>[])
        : ((await this.sql`
            SELECT l.*, u.name as user_name, u.role as user_role, u.designation as user_designation, u_rev.name as reviewer_name
            FROM leave_applications l
            LEFT JOIN users u ON l.user_id = u.id
            LEFT JOIN users u_rev ON l.reviewed_by = u_rev.id
            ORDER BY l.created_at DESC;
          `) as unknown as Record<string, unknown>[]);

    return rows.map((r) => normalizeLeaveRow(r));
  }

  async getLeaveApplicationById(id: string): Promise<LeaveApplication | null> {
    await this.ensureSchema();
    const rows = (await this.sql`
      SELECT l.*, u.name as user_name, u.role as user_role, u.designation as user_designation, u_rev.name as reviewer_name
      FROM leave_applications l
      LEFT JOIN users u ON l.user_id = u.id
      LEFT JOIN users u_rev ON l.reviewed_by = u_rev.id
      WHERE l.id = ${id}
      LIMIT 1;
    `) as unknown as Record<string, unknown>[];
    return rows[0] ? normalizeLeaveRow(rows[0]) : null;
  }

  async createLeaveApplication(leave: LeaveApplication): Promise<LeaveApplication> {
    await this.ensureSchema();
    await this.sql`
      INSERT INTO leave_applications (
        id, user_id, leave_type, start_date, end_date, days_count, reason, status,
        reviewed_by, review_note, reviewed_at
      ) VALUES (
        ${leave.id}, ${leave.user_id}, ${leave.leave_type}, ${leave.start_date}, ${leave.end_date},
        ${leave.days_count}, ${leave.reason}, ${leave.status},
        ${leave.reviewed_by || null}, ${leave.review_note || null},
        ${leave.reviewed_at ? new Date(leave.reviewed_at) : null}
      );
    `;
    return (await this.getLeaveApplicationById(leave.id))!;
  }

  async updateLeaveApplication(id: string, updates: Partial<LeaveApplication>): Promise<LeaveApplication | null> {
    await this.ensureSchema();
    const current = await this.getLeaveApplicationById(id);
    if (!current) return null;
    const merged = { ...current, ...updates };
    await this.sql`
      UPDATE leave_applications SET
        status = ${merged.status},
        reviewed_by = ${merged.reviewed_by || null},
        review_note = ${merged.review_note || null},
        reviewed_at = ${merged.reviewed_at ? new Date(merged.reviewed_at) : null},
        updated_at = NOW()
      WHERE id = ${id};
    `;
    return await this.getLeaveApplicationById(id);
  }

  async deleteLeaveApplication(id: string): Promise<boolean> {
    await this.ensureSchema();
    await this.sql`DELETE FROM leave_applications WHERE id = ${id};`;
    return true;
  }
}

// Global Singleton factory: Switches seamlessly between Neon and In-Memory
const globalForDb = globalThis as unknown as { dbInstance?: InMemoryDB | NeonDB };

function getDatabase(): InMemoryDB | NeonDB {
  if (globalForDb.dbInstance) return globalForDb.dbInstance;

  const connectionString = process.env.DATABASE_URL;
  if (connectionString && connectionString.trim() !== '') {
    globalForDb.dbInstance = new NeonDB(connectionString.trim());
  } else {
    globalForDb.dbInstance = new InMemoryDB();
  }

  return globalForDb.dbInstance;
}

export const db = getDatabase();

export function getNeonSql() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return null;
  return neon(connectionString);
}
