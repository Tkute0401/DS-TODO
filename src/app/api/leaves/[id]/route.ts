import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (user.role !== 'ADMIN') {
    return NextResponse.json(
      { error: 'Forbidden: Only administrators can approve or reject leave applications.' },
      { status: 403 }
    );
  }

  const { id } = await params;
  const existing = await db.getLeaveApplicationById(id);
  if (!existing) {
    return NextResponse.json({ error: 'Leave application not found.' }, { status: 404 });
  }

  try {
    const body = await req.json();
    const { status, review_note } = body as {
      status?: unknown;
      review_note?: unknown;
    };

    if (status !== 'APPROVED' && status !== 'REJECTED') {
      return NextResponse.json(
        { error: 'Status must be APPROVED or REJECTED.' },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();
    const updated = await db.updateLeaveApplication(id, {
      status,
      reviewed_by: user.id,
      review_note: typeof review_note === 'string' && review_note.trim() ? review_note.trim() : null,
      reviewed_at: nowIso,
    });

    if (existing.user_id !== user.id) {
      await db.createNotification({
        id: `n-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        user_id: existing.user_id,
        actor_id: user.id,
        actor_name: user.name,
        type: 'LEAVE_STATUS',
        title: `Leave Request ${status === 'APPROVED' ? 'Approved' : 'Rejected'}`,
        body: `${user.name} ${status === 'APPROVED' ? 'approved' : 'rejected'} your ${existing.leave_type === 'MEDICAL' ? 'Medical' : 'Personal'} leave (${existing.start_date} to ${existing.end_date}).`,
        is_read: false,
        created_at: nowIso,
      });
    }

    return NextResponse.json({ application: updated });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  const existing = await db.getLeaveApplicationById(id);
  if (!existing) {
    return NextResponse.json({ error: 'Leave application not found.' }, { status: 404 });
  }

  if (user.role !== 'ADMIN') {
    if (existing.user_id !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (existing.status !== 'PENDING') {
      return NextResponse.json(
        { error: 'Only pending leave requests can be cancelled.' },
        { status: 403 }
      );
    }
  }

  await db.deleteLeaveApplication(id);
  return NextResponse.json({ success: true });
}
