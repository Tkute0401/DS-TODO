import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { getISTDateString, getISTMonthString } from '@/lib/attendance-utils';

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const todayIST = getISTDateString();
    const currentMonthIST = getISTMonthString();
    const [todayRecord, unclosedPriorRecord, officeConfig] = await Promise.all([
      db.getAttendanceForUserOnDate(user.id, todayIST),
      db.getUnclosedPriorAttendance(user.id, todayIST),
      db.getOfficeLocationConfig(),
    ]);

    return NextResponse.json({
      todayIST,
      currentMonthIST,
      todayRecord,
      unclosedPriorRecord,
      officeConfig,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
