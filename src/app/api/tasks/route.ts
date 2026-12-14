import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canUserAccessTask } from '@/lib/attendance-utils';
import { Task } from '@/types';

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const viewMode = searchParams.get('view'); // 'my' or 'all'

  // Strict Isolation: Employees can ONLY ever see their own tasks
  if (user.role === 'EMPLOYEE' || viewMode === 'my') {
    const tasks = await db.getTasksForUser(user.id);
    return NextResponse.json({ tasks });
  }

  // Admins see the global board; Managers see everything except Admin tasks
  const tasks = await db.getAllTasks();
  if (user.role === 'MANAGER') {
    return NextResponse.json({
      tasks: tasks.filter((t) => canUserAccessTask(user, t)),
    });
  }
  return NextResponse.json({ tasks });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { title, due_date, is_urgent, assignee_id, client_id, client_name, deliverable_type, deliverable_stage, deliverable_count } = body;

    if (!title || typeof title !== 'string' || !title.trim()) {
      return NextResponse.json({ error: 'Title is required' }, { status: 400 });
    }

    // Individual contributors can ONLY assign tasks to themselves
    const finalAssigneeId = user.role === 'EMPLOYEE' ? user.id : (assignee_id || user.id);

    const newTask: Task = {
      id: `t-${Date.now()}`,
      title: title.trim(),
      creator_id: user.id,
      assignee_id: finalAssigneeId,
      status: 'TODO',
      is_urgent: Boolean(is_urgent),
      due_date: due_date || new Date().toISOString().split('T')[0],
      created_at: new Date().toISOString(),
      client_id: client_id || undefined,
      client_name: client_name || undefined,
      deliverable_type: deliverable_type || (client_name ? 'REEL' : undefined),
      deliverable_stage: deliverable_stage || (client_name ? 'PRODUCTION' : undefined),
      deliverable_count: typeof deliverable_count === 'number' && deliverable_count > 0 ? deliverable_count : (client_name ? 1 : undefined),
    };

    const created = await db.createTask(newTask);

    // If a manager assigned this to someone else, dispatch notification
    if (finalAssigneeId !== user.id) {
      await db.createNotification({
        id: `n-${Date.now()}`,
        user_id: finalAssigneeId,
        actor_id: user.id,
        actor_name: user.name,
        task_id: created.id,
        type: 'TASK_ASSIGNED',
        title: 'New Deliverable Assigned',
        body: `${user.name} assigned you "${created.title}"`,
        is_read: false,
        created_at: new Date().toISOString(),
      });
    }

    return NextResponse.json({ task: created });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Server error';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
