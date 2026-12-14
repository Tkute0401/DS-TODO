import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import {
  buildLeaveMonthlySummaries,
  collectAutoMarkedLeaveEntries,
  countLeaveWorkingDays,
  getISTMonthString,
  getMonthWorkingDaysInfo,
} from '@/lib/attendance-utils';
import { LeaveApplication, LeaveType } from '@/types';

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const monthParam = searchParams.get('month') || getISTMonthString();
    const requestedUserId = searchParams.get('userId') || undefined;

    if (!/^\d{4}-\d{2}$/.test(monthParam)) {
      return NextResponse.json(
        { error: 'Invalid month format. Expected YYYY-MM.' },
        { status: 400 }
      );
    }

    const monthInfo = getMonthWorkingDaysInfo(monthParam);
    const isAdminView = user.role === 'ADMIN';

    // Strict Privacy Rule: ONLY Admins view all employees' leaves/late-comings/report.
    // Employees and Managers ONLY see their own records.
    if (!isAdminView) {
      if (requestedUserId && requestedUserId !== user.id) {
        return NextResponse.json(
          { error: 'Forbidden: Only administrators can view team leave & half-day reports.' },
          { status: 403 }
        );
      }

      const [applications, attendanceRecords] = await Promise.all([
        db.getLeaveApplications(monthParam, user.id),
        db.getAttendanceReport(monthParam, user.id),
      ]);

      const summaries = buildLeaveMonthlySummaries(
        monthParam,
        [user],
        attendanceRecords,
        applications
      );

      const lateComings = attendanceRecords.filter((r) => Boolean(r.is_half_day));
      const autoMarkedLeaves = collectAutoMarkedLeaveEntries(summaries);

      return NextResponse.json({
        month: monthParam,
        monthInfo,
        isAdminView: false,
        applications,
        lateComings,
        autoMarkedLeaves,
        summaries,
      });
    }

    const filterUserId = requestedUserId && requestedUserId !== 'ALL' ? requestedUserId : undefined;
    const [allUsers, applications, attendanceRecords] = await Promise.all([
      db.getAllUsers(true),
      db.getLeaveApplications(monthParam, filterUserId),
      db.getAttendanceReport(monthParam, filterUserId),
    ]);

    const targetUsers = filterUserId
      ? allUsers.filter((u) => u.id === filterUserId)
      : allUsers.filter((u) => u.is_active !== false);

    const summaries = buildLeaveMonthlySummaries(
      monthParam,
      targetUsers,
      attendanceRecords,
      applications
    );

    const lateComings = attendanceRecords.filter((r) => Boolean(r.is_half_day));
    const autoMarkedLeaves = collectAutoMarkedLeaveEntries(summaries);

    return NextResponse.json({
      month: monthParam,
      monthInfo,
      isAdminView: true,
      applications,
      lateComings,
      autoMarkedLeaves,
      summaries,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { leave_type, start_date, end_date, reason } = body as {
      leave_type?: unknown;
      start_date?: unknown;
      end_date?: unknown;
      reason?: unknown;
    };

    if (leave_type !== 'MEDICAL' && leave_type !== 'PERSONAL') {
      return NextResponse.json(
        { error: 'Leave type must be MEDICAL or PERSONAL.' },
        { status: 400 }
      );
    }

    if (typeof start_date !== 'string' || typeof end_date !== 'string') {
      return NextResponse.json(
        { error: 'Start date and end date (YYYY-MM-DD) are required.' },
        { status: 400 }
      );
    }

    const start = start_date.trim();
    const end = end_date.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
      return NextResponse.json(
        { error: 'Invalid date format. Expected YYYY-MM-DD.' },
        { status: 400 }
      );
    }

    if (end < start) {
      return NextResponse.json(
        { error: 'End date cannot be earlier than start date.' },
        { status: 400 }
      );
    }

    const workingDaysCount = countLeaveWorkingDays(start, end);
    if (workingDaysCount <= 0) {
      return NextResponse.json(
        { error: 'Selected date range has 0 working days (Sundays are already off).' },
        { status: 400 }
      );
    }

    if (typeof reason !== 'string' || !reason.trim()) {
      return NextResponse.json(
        { error: 'A reason is required for leave applications.' },
        { status: 400 }
      );
    }

    // Prevent overlapping PENDING/APPROVED applications for the same user
    const existingLeaves = await db.getLeaveApplications(undefined, user.id);
    const overlapping = existingLeaves.find(
      (l) =>
        l.status !== 'REJECTED' &&
        l.start_date <= end &&
        l.end_date >= start
    );
    if (overlapping) {
      return NextResponse.json(
        {
          error: `You already have a ${overlapping.status.toLowerCase()} leave overlapping ${overlapping.start_date} to ${overlapping.end_date}.`,
        },
        { status: 409 }
      );
    }

    const nowIso = new Date().toISOString();
    const newLeave: LeaveApplication = {
      id: `lv-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      user_id: user.id,
      leave_type: leave_type as LeaveType,
      start_date: start,
      end_date: end,
      days_count: workingDaysCount,
      reason: reason.trim(),
      status: 'PENDING',
      created_at: nowIso,
    };

    const created = await db.createLeaveApplication(newLeave);

    // Alert active Admins about the new leave application
    const allUsers = await db.getAllUsers();
    const admins = allUsers.filter((u) => u.is_active !== false && u.role === 'ADMIN' && u.id !== user.id);
    for (const admin of admins) {
      await db.createNotification({
        id: `n-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        user_id: admin.id,
        actor_id: user.id,
        actor_name: user.name,
        type: 'LEAVE_REQUESTED',
        title: `New ${leave_type === 'MEDICAL' ? 'Medical' : 'Personal'} Leave Request`,
        body: `${user.name} applied for ${workingDaysCount} day${workingDaysCount > 1 ? 's' : ''} (${start} to ${end}): "${reason.trim()}"`,
        is_read: false,
        created_at: nowIso,
      });
    }

    return NextResponse.json({ application: created });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
