import type {
  AttendanceMonthlyUserSummary,
  AttendanceRecord,
  LeaveApplication,
  LeaveMonthlyEmployeeSummary,
  MonthWorkingDaysInfo,
  Task,
  User,
  UserRole,
} from '../types/index.ts';

export const IST_TIMEZONE = 'Asia/Kolkata';
export const GEOFENCE_THRESHOLD_METERS = 500;
export const MEDICAL_LEAVE_ALLOWANCE = 2;
export const PERSONAL_LEAVE_ALLOWANCE = 1;
export const PAID_HALF_DAY_ALLOWANCE = 4;

/**
 * Determines whether a viewer is authorized to see a task.
 * - ADMIN: sees all tasks.
 * - EMPLOYEE: sees only tasks assigned to themselves.
 * - MANAGER: sees tasks they created/assigned, tasks assigned to them, and employee/manager tasks,
 *   but NEVER tasks created by or assigned to an ADMIN (unless the manager themselves created it or is the assignee).
 */
export function canUserAccessTask(
  viewer: { id: string; role: UserRole },
  task: Pick<Task, 'creator_id' | 'assignee_id' | 'creator_role' | 'assignee_role'>
): boolean {
  if (viewer.role === 'ADMIN') return true;
  if (viewer.role === 'EMPLOYEE') return task.assignee_id === viewer.id;

  // MANAGER
  if (task.assignee_id === viewer.id || task.creator_id === viewer.id) {
    return true;
  }
  if (task.creator_role === 'ADMIN' || task.assignee_role === 'ADMIN') {
    return false;
  }
  return true;
}

/**
 * Returns true when an ISO timestamp is after 10:30 AM IST (10:31 AM IST or later).
 */
export function isLateCheckInIST(isoOrDate?: string | Date | null): boolean {
  if (!isoOrDate) return false;
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return false;

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);

  const hourRaw = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const hour = hourRaw === 24 ? 0 : hourRaw;

  return hour > 10 || (hour === 10 && minute >= 31);
}

/**
 * Calculates total calendar days, Sundays, and working days (total - Sundays) for YYYY-MM.
 */
export function getMonthWorkingDaysInfo(monthStr: string): MonthWorkingDaysInfo {
  const match = /^(\d{4})-(\d{2})$/.exec(monthStr);
  if (!match) {
    return { month: monthStr, total_days: 0, sundays_count: 0, working_days: 0 };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    return { month: monthStr, total_days: 0, sundays_count: 0, working_days: 0 };
  }

  const totalDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let sundaysCount = 0;
  for (let day = 1; day <= totalDays; day++) {
    if (new Date(Date.UTC(year, month - 1, day)).getUTCDay() === 0) {
      sundaysCount += 1;
    }
  }

  return {
    month: monthStr,
    total_days: totalDays,
    sundays_count: sundaysCount,
    working_days: totalDays - sundaysCount,
  };
}

function isValidYYYYMMDD(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Counts working days (excluding Sundays) between startDate and endDate (YYYY-MM-DD inclusive).
 * Optionally restricts counting to a specific YYYY-MM month.
 */
export function countLeaveWorkingDays(
  startDate: string,
  endDate: string,
  restrictToMonth?: string
): number {
  if (!isValidYYYYMMDD(startDate) || !isValidYYYYMMDD(endDate) || endDate < startDate) {
    return 0;
  }

  let effectiveStart = startDate;
  let effectiveEnd = endDate;

  if (restrictToMonth && /^\d{4}-\d{2}$/.test(restrictToMonth)) {
    const { total_days } = getMonthWorkingDaysInfo(restrictToMonth);
    if (total_days === 0) return 0;
    const monthStart = `${restrictToMonth}-01`;
    const monthEnd = `${restrictToMonth}-${String(total_days).padStart(2, '0')}`;
    if (effectiveEnd < monthStart || effectiveStart > monthEnd) return 0;
    if (effectiveStart < monthStart) effectiveStart = monthStart;
    if (effectiveEnd > monthEnd) effectiveEnd = monthEnd;
  }

  const [sy, sm, sd] = effectiveStart.split('-').map(Number);
  const [ey, em, ed] = effectiveEnd.split('-').map(Number);
  const cur = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));

  let count = 0;
  while (cur <= end) {
    if (cur.getUTCDay() !== 0) {
      count += 1;
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return count;
}

/**
 * Returns YYYY-MM-DD in IST (Asia/Kolkata) regardless of server/browser timezone.
 */
export function getISTDateString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return `${year}-${month}-${day}`;
}

/**
 * Returns YYYY-MM in IST (Asia/Kolkata).
 */
export function getISTMonthString(date: Date = new Date()): string {
  return getISTDateString(date).slice(0, 7);
}

/**
 * Formats an ISO timestamp or Date as human-readable IST time (e.g., "09:30 AM").
 */
export function formatISTTime(isoOrDate?: string | Date | null): string {
  if (!isoOrDate) return '—';
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Formats a YYYY-MM-DD work_date into a readable IST date label (e.g., "Mon, 30 Nov 2026").
 */
export function formatISTWorkDate(workDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate)) return workDate;
  const d = new Date(`${workDate}T12:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return workDate;
  return d.toLocaleDateString('en-IN', {
    timeZone: IST_TIMEZONE,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Parses a YYYY-MM-DD workDate and 24-hour HH:MM time in IST (+05:30) into an ISO string.
 * Returns null if the format or calendar date is invalid.
 */
export function parseISTDateAndTimeToISO(workDate: string, timeHHMM: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate)) return null;
  if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(timeHHMM)) return null;

  const isoCandidate = `${workDate}T${timeHHMM}:00+05:30`;
  const parsed = new Date(isoCandidate);
  if (Number.isNaN(parsed.getTime())) return null;

  // Guard against overflowing calendar dates like 2026-02-30
  if (getISTDateString(parsed) !== workDate) return null;
  return parsed.toISOString();
}

/**
 * Validates finite numeric latitude [-90, 90] and longitude [-180, 180].
 */
export function isValidLatLng(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Validates and returns narrowed numeric { lat, lng } or null if invalid.
 */
export function parseValidLatLng(
  lat: unknown,
  lng: unknown
): { lat: number; lng: number } | null {
  if (!isValidLatLng(lat, lng)) return null;
  return { lat: lat as number, lng: lng as number };
}

/**
 * Computes great-circle Haversine distance in meters (rounded to nearest integer).
 */
export function calculateHaversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000; // Earth mean radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * Computes elapsed duration in non-negative whole minutes.
 */
export function calculateDurationMinutes(checkInIso: string, checkOutIso: string): number {
  const start = new Date(checkInIso).getTime();
  const end = new Date(checkOutIso).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.max(0, Math.round((end - start) / 60000));
}

/**
 * Formats duration in minutes as "8h 15m" or "45m".
 */
export function formatDuration(minutes?: number | null): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
  const safe = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h 0m`;
  return `${hrs}h ${mins}m`;
}

/**
 * Aggregates attendance records into per-user monthly rollups.
 */
export function buildMonthlyUserSummaries(records: AttendanceRecord[]): AttendanceMonthlyUserSummary[] {
  const map = new Map<string, AttendanceMonthlyUserSummary>();

  for (const r of records) {
    let summary = map.get(r.user_id);
    if (!summary) {
      summary = {
        user_id: r.user_id,
        user_name: r.user_name || 'Unknown',
        user_role: (r.user_role as UserRole) || 'EMPLOYEE',
        user_designation: r.user_designation || '',
        total_days: 0,
        completed_days: 0,
        open_days: 0,
        total_minutes: 0,
        office_checkins: 0,
        wfh_checkins: 0,
        outside_geofence_count: 0,
        location_mismatch_count: 0,
        manual_checkout_count: 0,
        late_half_days: 0,
      };
      map.set(r.user_id, summary);
    }

    summary.total_days += 1;
    if (r.check_out_at) {
      summary.completed_days += 1;
      const mins =
        typeof r.duration_minutes === 'number'
          ? r.duration_minutes
          : calculateDurationMinutes(r.check_in_at, r.check_out_at);
      summary.total_minutes += mins;
    } else {
      summary.open_days += 1;
    }

    if (r.checkin_work_mode === 'OFFICE') {
      summary.office_checkins += 1;
    } else {
      summary.wfh_checkins += 1;
    }

    if (r.checkin_outside_office_geofence) {
      summary.outside_geofence_count += 1;
    }
    if (r.is_location_mismatch) {
      summary.location_mismatch_count += 1;
    }
    if (r.is_manual_checkout) {
      summary.manual_checkout_count += 1;
    }
    if (r.is_half_day || isLateCheckInIST(r.check_in_at)) {
      summary.late_half_days += 1;
    }
  }

  return Array.from(map.values()).sort((a, b) => a.user_name.localeCompare(b.user_name));
}

/**
 * Builds month-wise Leave, Late-Coming (Half Day), and Deduction summaries per employee for YYYY-MM.
 */
export function buildLeaveMonthlySummaries(
  month: string,
  users: Pick<User, 'id' | 'name' | 'role' | 'designation' | 'is_active'>[],
  attendanceRecords: AttendanceRecord[],
  leaveApplications: LeaveApplication[]
): LeaveMonthlyEmployeeSummary[] {
  const map = new Map<string, LeaveMonthlyEmployeeSummary>();

  const ensureSummary = (
    userId: string,
    fallback: { name?: string; role?: UserRole; designation?: string; is_active?: boolean }
  ) => {
    let entry = map.get(userId);
    if (!entry) {
      entry = {
        user_id: userId,
        user_name: fallback.name || 'Unknown',
        user_role: fallback.role || 'EMPLOYEE',
        user_designation: fallback.designation || '',
        is_active: fallback.is_active !== false,
        attendance_days: 0,
        late_half_days: 0,
        paid_half_days_used: 0,
        paid_half_days_remaining: PAID_HALF_DAY_ALLOWANCE,
        unpaid_half_days: 0,
        medical_used: 0,
        medical_remaining: MEDICAL_LEAVE_ALLOWANCE,
        medical_excess: 0,
        personal_used: 0,
        personal_remaining: PERSONAL_LEAVE_ALLOWANCE,
        personal_excess: 0,
        pending_leave_days: 0,
        unpaid_deduction_days: 0,
      };
      map.set(userId, entry);
    }
    return entry;
  };

  for (const u of users) {
    ensureSummary(u.id, {
      name: u.name,
      role: u.role,
      designation: u.designation,
      is_active: u.is_active,
    });
  }

  const monthPrefix = `${month}-`;
  for (const r of attendanceRecords) {
    if (!r.work_date.startsWith(monthPrefix)) continue;
    const entry = ensureSummary(r.user_id, {
      name: r.user_name,
      role: r.user_role,
      designation: r.user_designation,
      is_active: true,
    });
    entry.attendance_days += 1;
    if (r.is_half_day || isLateCheckInIST(r.check_in_at)) {
      entry.late_half_days += 1;
    }
  }

  for (const l of leaveApplications) {
    const monthDays = countLeaveWorkingDays(l.start_date, l.end_date, month);
    if (monthDays <= 0) continue;

    const entry = ensureSummary(l.user_id, {
      name: l.user_name,
      role: l.user_role,
      designation: l.user_designation,
      is_active: true,
    });

    if (l.status === 'APPROVED') {
      if (l.leave_type === 'MEDICAL') {
        entry.medical_used += monthDays;
      } else {
        entry.personal_used += monthDays;
      }
    } else if (l.status === 'PENDING') {
      entry.pending_leave_days += monthDays;
    }
  }

  for (const entry of map.values()) {
    entry.paid_half_days_used = Math.min(PAID_HALF_DAY_ALLOWANCE, entry.late_half_days);
    entry.paid_half_days_remaining = Math.max(0, PAID_HALF_DAY_ALLOWANCE - entry.late_half_days);
    entry.unpaid_half_days = Math.max(0, entry.late_half_days - PAID_HALF_DAY_ALLOWANCE);

    entry.medical_remaining = Math.max(0, MEDICAL_LEAVE_ALLOWANCE - entry.medical_used);
    entry.medical_excess = Math.max(0, entry.medical_used - MEDICAL_LEAVE_ALLOWANCE);

    entry.personal_remaining = Math.max(0, PERSONAL_LEAVE_ALLOWANCE - entry.personal_used);
    entry.personal_excess = Math.max(0, entry.personal_used - PERSONAL_LEAVE_ALLOWANCE);

    entry.unpaid_deduction_days =
      entry.medical_excess + entry.personal_excess + entry.unpaid_half_days * 0.5;
  }

  return Array.from(map.values()).sort((a, b) => a.user_name.localeCompare(b.user_name));
}
