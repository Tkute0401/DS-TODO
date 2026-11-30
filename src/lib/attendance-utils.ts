import type { AttendanceMonthlyUserSummary, AttendanceRecord, UserRole } from '../types/index.ts';

export const IST_TIMEZONE = 'Asia/Kolkata';
export const GEOFENCE_THRESHOLD_METERS = 500;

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
  }

  return Array.from(map.values()).sort((a, b) => a.user_name.localeCompare(b.user_name));
}
