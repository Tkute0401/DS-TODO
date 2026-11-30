import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import {
  calculateDurationMinutes,
  calculateHaversineDistanceMeters,
  GEOFENCE_THRESHOLD_METERS,
  getISTDateString,
  parseValidLatLng,
} from '@/lib/attendance-utils';
import { WorkMode } from '@/types';

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { lat, lng, checkout_work_mode, location_mismatch_reason } = body as {
      lat?: unknown;
      lng?: unknown;
      checkout_work_mode?: unknown;
      location_mismatch_reason?: unknown;
    };

    const coords = parseValidLatLng(lat, lng);
    if (!coords) {
      return NextResponse.json(
        { error: 'Valid GPS coordinates (lat, lng) are required to check out.' },
        { status: 400 }
      );
    }

    const todayIST = getISTDateString();
    const todayRecord = await db.getAttendanceForUserOnDate(user.id, todayIST);

    if (!todayRecord) {
      return NextResponse.json(
        { error: 'No active check-in found for today.' },
        { status: 404 }
      );
    }

    if (todayRecord.check_out_at) {
      return NextResponse.json(
        { error: 'You have already checked out for today.' },
        { status: 409 }
      );
    }

    const distanceFromCheckin = calculateHaversineDistanceMeters(
      todayRecord.checkin_lat,
      todayRecord.checkin_lng,
      coords.lat,
      coords.lng
    );
    const isLocationMismatch = distanceFromCheckin > GEOFENCE_THRESHOLD_METERS;

    if (isLocationMismatch) {
      if (checkout_work_mode !== 'OFFICE' && checkout_work_mode !== 'WFH') {
        return NextResponse.json(
          {
            error: 'Check-out location is >500m from check-in. Please indicate whether you are working from Office or WFH.',
            requiresMismatchModal: true,
            distanceFromCheckin,
          },
          { status: 422 }
        );
      }
      if (typeof location_mismatch_reason !== 'string' || !location_mismatch_reason.trim()) {
        return NextResponse.json(
          {
            error: 'Check-out location is >500m from check-in. Please enter a reason for the location change.',
            requiresMismatchModal: true,
            distanceFromCheckin,
          },
          { status: 422 }
        );
      }
    }

    const finalCheckoutMode: WorkMode =
      checkout_work_mode === 'OFFICE' || checkout_work_mode === 'WFH'
        ? checkout_work_mode
        : todayRecord.checkin_work_mode;

    const officeConfig = await db.getOfficeLocationConfig();
    const checkoutDistanceFromOffice = officeConfig
      ? calculateHaversineDistanceMeters(coords.lat, coords.lng, officeConfig.lat, officeConfig.lng)
      : null;

    const nowIso = new Date().toISOString();
    const durationMinutes = calculateDurationMinutes(todayRecord.check_in_at, nowIso);

    const updated = await db.updateAttendanceRecord(todayRecord.id, {
      check_out_at: nowIso,
      checkout_lat: coords.lat,
      checkout_lng: coords.lng,
      checkout_work_mode: finalCheckoutMode,
      checkout_distance_from_checkin_m: distanceFromCheckin,
      checkout_distance_from_office_m: checkoutDistanceFromOffice,
      is_location_mismatch: isLocationMismatch,
      location_mismatch_reason: isLocationMismatch ? String(location_mismatch_reason).trim() : null,
      is_manual_checkout: false,
      duration_minutes: durationMinutes,
    });

    return NextResponse.json({ record: updated });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
