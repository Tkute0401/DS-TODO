import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { buildMonthlyUserSummaries, getISTMonthString } from '@/lib/attendance-utils';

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

    // Strict permission rule: ADMIN only sees team-wide report; EMPLOYEE and MANAGER see only their own history.
    if (user.role !== 'ADMIN') {
      if (requestedUserId && requestedUserId !== user.id) {
        return NextResponse.json(
          { error: 'Forbidden: Only administrators can view team attendance reports.' },
          { status: 403 }
        );
      }
      const records = await db.getAttendanceReport(monthParam, user.id);
      const summaries = buildMonthlyUserSummaries(records);
      return NextResponse.json({
        month: monthParam,
        isAdminView: false,
        records,
        summaries,
      });
    }

    const records = await db.getAttendanceReport(monthParam, requestedUserId);
    const summaries = buildMonthlyUserSummaries(records);

    return NextResponse.json({
      month: monthParam,
      isAdminView: true,
      records,
      summaries,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
