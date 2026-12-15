import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';

const PORT = 3067;
const BASE_URL = `http://localhost:${PORT}`;

function killTree(proc) {
  if (!proc?.pid) return;
  try {
    execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
  } catch {
    // ignore
  }
}

async function waitUp() {
  for (let i = 0; i < 90; i++) {
    try {
      const r = await fetch(BASE_URL);
      if (r.ok) return;
    } catch {
      // booting
    }
    await new Promise((r) => setTimeout(r, 700));
  }
  throw new Error('Server boot timeout');
}

class Client {
  constructor() {
    this.cookie = '';
  }
  async req(method, path, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (this.cookie) headers.Cookie = this.cookie;
    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }
}

const server = spawn('cmd.exe', ['/c', 'npx', 'next', 'dev', '-p', String(PORT)], {
  cwd: 'c:\\Users\\Lenovo\\Documents\\ds',
  env: { ...process.env, DATABASE_URL: ' ', PORT: String(PORT) },
  stdio: 'ignore',
});

try {
  await waitUp();

  const admin = new Client();
  assert.equal((await admin.req('POST', '/api/auth/login', { email: 'tanmay@firm.com', password: 'password123' })).status, 200);

  const mgr1Res = await admin.req('POST', '/api/users', { name: 'Mgr One', email: 'm1@firm.com', role: 'MANAGER', designation: 'Lead 1', password: 'password123' });
  const mgr2Res = await admin.req('POST', '/api/users', { name: 'Mgr Two', email: 'm2@firm.com', role: 'MANAGER', designation: 'Lead 2', password: 'password123' });
  const empRes = await admin.req('POST', '/api/users', { name: 'Emp One', email: 'e1@firm.com', role: 'EMPLOYEE', designation: 'Editor', password: 'password123' });
  assert.equal(mgr1Res.status, 200);
  assert.equal(mgr2Res.status, 200);
  assert.equal(empRes.status, 200);

  const mgr1Id = mgr1Res.data.user.id;
  const emp = new Client();
  const mgr1 = new Client();
  const mgr2 = new Client();
  assert.equal((await emp.req('POST', '/api/auth/login', { email: 'e1@firm.com', password: 'password123' })).status, 200);
  assert.equal((await mgr1.req('POST', '/api/auth/login', { email: 'm1@firm.com', password: 'password123' })).status, 200);
  assert.equal((await mgr2.req('POST', '/api/auth/login', { email: 'm2@firm.com', password: 'password123' })).status, 200);

  // Employee creates a task and submits it for review strictly to Mgr One
  const createRes = await emp.req('POST', '/api/tasks', { title: 'Isolated Review Cut' });
  assert.equal(createRes.status, 200);
  const taskId = createRes.data.task.id;

  const submitRes = await emp.req('PATCH', `/api/tasks/${taskId}`, {
    status: 'NEEDS_REVIEW',
    reviewer_id: mgr1Id,
  });
  assert.equal(submitRes.status, 200);
  assert.equal(submitRes.data.task.status, 'NEEDS_REVIEW');
  assert.equal(submitRes.data.task.reviewer_id, mgr1Id);

  // 1. Employee still sees own task on My Tasks
  const empTasks = await emp.req('GET', '/api/tasks?view=my');
  assert.ok(empTasks.data.tasks.some((t) => t.id === taskId));

  // 2. Assigned Manager (mgr1) sees it
  const mgr1Tasks = await mgr1.req('GET', '/api/tasks?view=all');
  assert.ok(mgr1Tasks.data.tasks.some((t) => t.id === taskId), 'Assigned manager should see review task');

  // 3. Unassigned Manager (mgr2) and Admin MUST NOT see it while NEEDS_REVIEW
  const mgr2Tasks = await mgr2.req('GET', '/api/tasks?view=all');
  assert.equal(mgr2Tasks.data.tasks.some((t) => t.id === taskId), false, 'Other manager must not view task');

  const adminTasks = await admin.req('GET', '/api/tasks?view=all');
  assert.equal(adminTasks.data.tasks.some((t) => t.id === taskId), false, 'Unassigned admin must not view task');

  // 4. Unassigned Manager and Admin MUST get 403 on approve or revision
  assert.equal((await mgr2.req('PATCH', `/api/tasks/${taskId}`, { status: 'DONE', kudos_badge: 'PIXEL_PERFECT' })).status, 403);
  assert.equal((await mgr2.req('PATCH', `/api/tasks/${taskId}`, { revision_note: 'Unauthorized edit' })).status, 403);
  assert.equal((await admin.req('PATCH', `/api/tasks/${taskId}`, { status: 'DONE' })).status, 403);
  assert.equal((await admin.req('PATCH', `/api/tasks/${taskId}`, { revision_note: 'Unauthorized admin note' })).status, 403);

  // 5. Assigned Manager (mgr1) approves cleanly -> 200 OK
  const approveRes = await mgr1.req('PATCH', `/api/tasks/${taskId}`, {
    status: 'DONE',
    kudos_badge: 'PIXEL_PERFECT',
  });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.data.task.status, 'DONE');

  console.log('PASS: HTTP end-to-end assigned-reviewer isolation verified!');
} finally {
  killTree(server);
}
