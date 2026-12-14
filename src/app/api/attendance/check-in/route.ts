import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import {
  calculateHaversineDistanceMeters,
  GEOFENCE_THRESHOLD_METERS,
  getISTDateString,
  isLateCheckInIST,
  parseValidLatLng,
} from '@/lib/attendance-utils';
import { AttendanceRecord, WorkMode } from '@/types';

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { lat, lng, work_mode, outside_geofence_reason } = body as {
      lat?: unknown;
      lng?: unknown;
      work_mode?: unknown;
      outside_geofence_reason?: unknown;
    };

    const coords = parseValidLatLng(lat, lng);
    if (!coords) {
      return NextResponse.json(
        { error: 'Valid GPS coordinates (lat, lng) are required to check in.' },
        { status: 400 }
      );
    }

    if (work_mode !== 'OFFICE' && work_mode !== 'WFH') {
      return NextResponse.json(
        { error: 'Work mode must be OFFICE or WFH.' },
        { status: 400 }
      );
    }

    const todayIST = getISTDateString();

    // 1. Lock today's Check-In if any prior day shift is unclosed
    const unclosedPrior = await db.getUnclosedPriorAttendance(user.id, todayIST);
    if (unclosedPrior) {
      return NextResponse.json(
        {
          error: `You forgot to check out on ${unclosedPrior.work_date}. Please close that shift first before checking in today.`,
          unclosedRecord: unclosedPrior,
        },
        { status: 409 }
      );
    }

    // 2. Enforce 1 shift per day
    const existingToday = await db.getAttendanceForUserOnDate(user.id, todayIST);
    if (existingToday) {
      return NextResponse.json(
        {
          error: 'You have already logged a shift for today (1 shift per day).',
          todayRecord: existingToday,
        },
        { status: 409 }
      );
    }

    // 3. Evaluate office geofence (500m threshold).
    // If employee selects OFFICE while outside 500m geofence, require reason modal, allow check-in, and flag Outside Office Geofence.
    const officeConfig = await db.getOfficeLocationConfig();
    let distanceFromOffice: number | null = null;
    let outsideGeofence = false;
    let cleanOutsideReason: string | null = null;

    if (officeConfig) {
      distanceFromOffice = calculateHaversineDistanceMeters(
        coords.lat,
        coords.lng,
        officeConfig.lat,
        officeConfig.lng
      );
      const threshold = officeConfig.radius_m || GEOFENCE_THRESHOLD_METERS;
      if ((work_mode as WorkMode) === 'OFFICE' && distanceFromOffice > threshold) {
        outsideGeofence = true;
        if (typeof outside_geofence_reason !== 'string' || !outside_geofence_reason.trim()) {
          return NextResponse.json(
            {
              error: `You selected Office while ${distanceFromOffice.toLocaleString()}m from ${officeConfig.label} (>${threshold}m geofence). Please enter a reason to check in.`,
              requiresOutsideGeofenceModal: true,
              distanceFromOffice,
              threshold,
              officeLabel: officeConfig.label,
            },
            { status: 422 }
          );
        }
        cleanOutsideReason = outside_geofence_reason.trim();
      }
    }

    const nowIso = new Date().toISOString();
    const newRecord: AttendanceRecord = {
      id: `att-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      user_id: user.id,
      work_date: todayIST,
      check_in_at: nowIso,
      checkin_lat: coords.lat,
      checkin_lng: coords.lng,
      checkin_work_mode: work_mode,
      checkin_distance_from_office_m: distanceFromOffice,
      checkin_outside_office_geofence: outsideGeofence,
      checkin_outside_geofence_reason: cleanOutsideReason,
      is_location_mismatch: false,
      is_manual_checkout: false,
      is_half_day: isLateCheckInIST(nowIso),
      created_at: nowIso,
    };

    try {
      const saved = await db.createAttendanceRecord(newRecord);
      return NextResponse.json({ record: saved });
    } catch (insertErr: unknown) {
      const code = (insertErr as { code?: string })?.code;
      if (code === '23505') {
        return NextResponse.json(
          { error: 'You have already logged a shift for today (1 shift per day).' },
          { status: 409 }
        );
      }
      throw insertErr;
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
