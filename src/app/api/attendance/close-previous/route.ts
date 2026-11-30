import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import {
  calculateDurationMinutes,
  formatISTTime,
  getISTDateString,
  parseISTDateAndTimeToISO,
} from '@/lib/attendance-utils';

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { record_id, checkout_time, note } = body as {
      record_id?: unknown;
      checkout_time?: unknown;
      note?: unknown;
    };

    if (typeof record_id !== 'string' || !record_id.trim()) {
      return NextResponse.json({ error: 'Shift record_id is required.' }, { status: 400 });
    }

    if (typeof note !== 'string' || !note.trim()) {
      return NextResponse.json(
        { error: 'A reason/note is required to close an unclosed shift.' },
        { status: 400 }
      );
    }

    if (typeof checkout_time !== 'string' || !checkout_time.trim()) {
      return NextResponse.json(
        { error: 'Yesterday check-out time (HH:MM) is required.' },
        { status: 400 }
      );
    }

    const record = await db.getAttendanceById(record_id.trim());
    if (!record) {
      return NextResponse.json({ error: 'Attendance record not found.' }, { status: 404 });
    }

    if (record.user_id !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const todayIST = getISTDateString();
    if (record.work_date >= todayIST) {
      return NextResponse.json(
        { error: 'Only shifts from prior days can be closed via this flow.' },
        { status: 400 }
      );
    }

    if (record.check_out_at) {
      return NextResponse.json(
        { error: 'This shift has already been closed.' },
        { status: 409 }
      );
    }

    const checkOutIso = parseISTDateAndTimeToISO(record.work_date, checkout_time.trim());
    if (!checkOutIso) {
      return NextResponse.json(
        { error: 'Invalid check-out time format. Please select a valid time (HH:MM).' },
        { status: 400 }
      );
    }

    const checkInMs = new Date(record.check_in_at).getTime();
    const checkOutMs = new Date(checkOutIso).getTime();
    const nowMs = Date.now();

    if (checkOutMs <= checkInMs) {
      return NextResponse.json(
        {
          error: `Check-out time must be after your check-in time (${formatISTTime(record.check_in_at)} IST).`,
        },
        { status: 400 }
      );
    }

    if (checkOutMs > nowMs) {
      return NextResponse.json(
        { error: 'Check-out time cannot be in the future.' },
        { status: 400 }
      );
    }

    const durationMinutes = calculateDurationMinutes(record.check_in_at, checkOutIso);

    const updated = await db.updateAttendanceRecord(record.id, {
      check_out_at: checkOutIso,
      is_manual_checkout: true,
      missed_checkout_note: note.trim(),
      duration_minutes: durationMinutes,
    });

    return NextResponse.json({ record: updated });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
