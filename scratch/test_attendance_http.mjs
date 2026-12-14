import assert from 'node:assert/strict';

const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3105';

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, headers: res.headers, data: json };
}

async function login(email, password = 'password123') {
  const res = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}: ${JSON.stringify(res.data)}`);
  const setCookie = res.headers.get('set-cookie');
  assert.ok(setCookie, 'Expected set-cookie header');
  const cookie = setCookie.split(';')[0];
  return { user: res.data.user, cookie };
}

async function run() {
  console.log(`=== Attendance HTTP E2E Suite (${BASE}) ===`);

  // 1. Unauthenticated guards (401)
  for (const [method, path] of [
    ['GET', '/api/attendance/status'],
    ['POST', '/api/attendance/check-in'],
    ['POST', '/api/attendance/check-out'],
    ['POST', '/api/attendance/close-previous'],
    ['GET', '/api/attendance/report'],
    ['GET', '/api/attendance/office'],
    ['PUT', '/api/attendance/office'],
  ]) {
    const r = await api(path, { method, body: method !== 'GET' ? '{}' : undefined });
    assert.equal(r.status, 401, `Expected 401 for ${method} ${path}, got ${r.status}`);
  }
  console.log('PASS [1]: Unauthenticated requests return 401.');

  // 2. Login Admin & create Manager + Employee
  const admin = await login('tanmay@firm.com');
  const adminHeaders = { Cookie: admin.cookie };

  const mgrRes = await api('/api/users', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      name: 'Meera Manager',
      email: 'meera.att@firm.com',
      role: 'MANAGER',
      designation: 'Ops Lead',
      password: 'password123',
    }),
  });
  assert.equal(mgrRes.status, 200, `Create manager failed: ${JSON.stringify(mgrRes.data)}`);

  const empRes = await api('/api/users', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      name: 'Riya Employee',
      email: 'riya.att@firm.com',
      role: 'EMPLOYEE',
      designation: 'Editor',
      password: 'password123',
    }),
  });
  assert.equal(empRes.status, 200, `Create employee failed: ${JSON.stringify(empRes.data)}`);

  const manager = await login('meera.att@firm.com');
  const employee = await login('riya.att@firm.com');
  const mgrHeaders = { Cookie: manager.cookie };
  const empHeaders = { Cookie: employee.cookie };
  console.log('PASS [2]: Admin, Manager, and Employee sessions established.');

  // 3. Office configuration permissions & validation
  const badOffice = await api('/api/attendance/office', {
    method: 'PUT',
    headers: adminHeaders,
    body: JSON.stringify({ lat: 95, lng: 72.8 }),
  });
  assert.equal(badOffice.status, 400);

  const empOfficeAttempt = await api('/api/attendance/office', {
    method: 'PUT',
    headers: empHeaders,
    body: JSON.stringify({ lat: 19.076, lng: 72.8777 }),
  });
  assert.equal(empOfficeAttempt.status, 403);

  const mgrOfficeAttempt = await api('/api/attendance/office', {
    method: 'PUT',
    headers: mgrHeaders,
    body: JSON.stringify({ lat: 19.076, lng: 72.8777 }),
  });
  assert.equal(mgrOfficeAttempt.status, 403);

  const setOffice = await api('/api/attendance/office', {
    method: 'PUT',
    headers: adminHeaders,
    body: JSON.stringify({ label: 'Mumbai HQ', lat: 19.076, lng: 72.8777, radius_m: 500 }),
  });
  assert.equal(setOffice.status, 200);
  assert.equal(setOffice.data.office.label, 'Mumbai HQ');
  console.log('PASS [3]: Office config restricted to ADMIN and validated.');

  // 4. Missing / invalid GPS blocked on check-in
  const noGps = await api('/api/attendance/check-in', {
    method: 'POST',
    headers: empHeaders,
    body: JSON.stringify({ work_mode: 'OFFICE' }),
  });
  assert.equal(noGps.status, 400);

  const invalidGps = await api('/api/attendance/check-in', {
    method: 'POST',
    headers: empHeaders,
    body: JSON.stringify({ lat: 200, lng: 72.8, work_mode: 'OFFICE' }),
  });
  assert.equal(invalidGps.status, 400);
  console.log('PASS [4]: Missing/invalid GPS rejected on check-in.');

  // 5. Office check-in >500m away requires reason modal (422), then allows check-in (200) and flags Outside Office Geofence
  const outsideNoReason = await api('/api/attendance/check-in', {
    method: 'POST',
    headers: empHeaders,
    body: JSON.stringify({ lat: 19.09, lng: 72.8777, work_mode: 'OFFICE' }),
  });
  assert.equal(outsideNoReason.status, 422, JSON.stringify(outsideNoReason.data));
  assert.equal(outsideNoReason.data.requiresOutsideGeofenceModal, true);
  assert.ok(outsideNoReason.data.distanceFromOffice > 500);

  const outsideEmptyReason = await api('/api/attendance/check-in', {
    method: 'POST',
    headers: empHeaders,
    body: JSON.stringify({
      lat: 19.09,
      lng: 72.8777,
      work_mode: 'OFFICE',
      outside_geofence_reason: '   ',
    }),
  });
  assert.equal(outsideEmptyReason.status, 422);

  const outsideCheckIn = await api('/api/attendance/check-in', {
    method: 'POST',
    headers: empHeaders,
    body: JSON.stringify({
      lat: 19.09,
      lng: 72.8777,
      work_mode: 'OFFICE',
      outside_geofence_reason: 'Client studio visit before coming to HQ',
    }),
  });
  assert.equal(outsideCheckIn.status, 200, JSON.stringify(outsideCheckIn.data));
  assert.equal(outsideCheckIn.data.record.checkin_work_mode, 'OFFICE');
  assert.equal(outsideCheckIn.data.record.checkin_outside_office_geofence, true);
  assert.equal(
    outsideCheckIn.data.record.checkin_outside_geofence_reason,
    'Client studio visit before coming to HQ'
  );
  assert.ok(outsideCheckIn.data.record.checkin_distance_from_office_m > 500);
  console.log('PASS [5]: Office check-in >500m away requires reason modal, allows check-in & flags Outside Office Geofence.');

  // 6. 1 shift per day enforced
  const dupCheckIn = await api('/api/attendance/check-in', {
    method: 'POST',
    headers: empHeaders,
    body: JSON.stringify({ lat: 19.076, lng: 72.8777, work_mode: 'OFFICE' }),
  });
  assert.equal(dupCheckIn.status, 409);
  console.log('PASS [6]: 1 shift per day enforced (409 on duplicate check-in).');

  // 7. Check-out >500m from check-in requires mismatch modal fields (422), then succeeds (200)
  const mismatchNoFields = await api('/api/attendance/check-out', {
    method: 'POST',
    headers: empHeaders,
    body: JSON.stringify({ lat: 19.105, lng: 72.8777 }),
  });
  assert.equal(mismatchNoFields.status, 422);
  assert.equal(mismatchNoFields.data.requiresMismatchModal, true);

  const mismatchEmptyReason = await api('/api/attendance/check-out', {
    method: 'POST',
    headers: empHeaders,
    body: JSON.stringify({ lat: 19.105, lng: 72.8777, checkout_work_mode: 'WFH', location_mismatch_reason: '   ' }),
  });
  assert.equal(mismatchEmptyReason.status, 422);

  const mismatchOk = await api('/api/attendance/check-out', {
    method: 'POST',
    headers: empHeaders,
    body: JSON.stringify({
      lat: 19.105,
      lng: 72.8777,
      checkout_work_mode: 'WFH',
      location_mismatch_reason: 'Returned home for evening edits',
    }),
  });
  assert.equal(mismatchOk.status, 200, JSON.stringify(mismatchOk.data));
  assert.equal(mismatchOk.data.record.is_location_mismatch, true);
  assert.equal(mismatchOk.data.record.checkout_work_mode, 'WFH');
  assert.equal(mismatchOk.data.record.location_mismatch_reason, 'Returned home for evening edits');
  console.log('PASS [7]: Location-mismatch (>500m) check-out requires reason + Office/WFH and flags record.');

  // 8. Second check-out same day rejected (409)
  const dupCheckOut = await api('/api/attendance/check-out', {
    method: 'POST',
    headers: empHeaders,
    body: JSON.stringify({ lat: 19.105, lng: 72.8777 }),
  });
  assert.equal(dupCheckOut.status, 409);

  // 9. Manager checks in WFH far from office -> NOT flagged Outside Office Geofence, checks out within 500m -> NOT mismatch
  const mgrIn = await api('/api/attendance/check-in', {
    method: 'POST',
    headers: mgrHeaders,
    body: JSON.stringify({ lat: 19.2, lng: 72.9, work_mode: 'WFH' }),
  });
  assert.equal(mgrIn.status, 200);
  assert.equal(mgrIn.data.record.checkin_outside_office_geofence, false);

  const mgrOut = await api('/api/attendance/check-out', {
    method: 'POST',
    headers: mgrHeaders,
    body: JSON.stringify({ lat: 19.2005, lng: 72.9005 }),
  });
  assert.equal(mgrOut.status, 200);
  assert.equal(mgrOut.data.record.is_location_mismatch, false);
  console.log('PASS [8]: WFH check-in and same-location check-out verified.');

  // 10. Monthly Report permissions: ADMIN sees all, MANAGER & EMPLOYEE see only own history
  const empReport = await api('/api/attendance/report', { headers: empHeaders });
  assert.equal(empReport.status, 200);
  assert.equal(empReport.data.isAdminView, false);
  assert.equal(empReport.data.records.length, 1);
  assert.equal(empReport.data.records[0].user_id, employee.user.id);

  const empIdor = await api(`/api/attendance/report?userId=${manager.user.id}`, { headers: empHeaders });
  assert.equal(empIdor.status, 403);

  const mgrReport = await api('/api/attendance/report', { headers: mgrHeaders });
  assert.equal(mgrReport.status, 200);
  assert.equal(mgrReport.data.isAdminView, false);
  assert.equal(mgrReport.data.records.length, 1);
  assert.equal(mgrReport.data.records[0].user_id, manager.user.id);

  const mgrIdor = await api(`/api/attendance/report?userId=${employee.user.id}`, { headers: mgrHeaders });
  assert.equal(mgrIdor.status, 403);

  const adminReport = await api('/api/attendance/report', { headers: adminHeaders });
  assert.equal(adminReport.status, 200);
  assert.equal(adminReport.data.isAdminView, true);
  assert.equal(adminReport.data.records.length, 2);
  assert.equal(adminReport.data.summaries.length, 2);

  const adminFiltered = await api(`/api/attendance/report?userId=${employee.user.id}`, { headers: adminHeaders });
  assert.equal(adminFiltered.status, 200);
  assert.equal(adminFiltered.data.records.length, 1);
  assert.equal(adminFiltered.data.records[0].user_id, employee.user.id);
  console.log('PASS [9]: Monthly Report permissions verified (ADMIN=team, MANAGER=self, EMPLOYEE=self).');

  // 11. close-previous validation checks via HTTP
  const closeMissing = await api('/api/attendance/close-previous', {
    method: 'POST',
    headers: empHeaders,
    body: JSON.stringify({ record_id: outsideCheckIn.data.record.id, checkout_time: '19:00', note: 'forgot' }),
  });
  assert.equal(closeMissing.status, 400); // Today's record cannot be closed via close-previous

  const closeNotFound = await api('/api/attendance/close-previous', {
    method: 'POST',
    headers: empHeaders,
    body: JSON.stringify({ record_id: 'non-existent', checkout_time: '19:00', note: 'forgot' }),
  });
  assert.equal(closeNotFound.status, 404);
  console.log('PASS [10]: close-previous guards verified over HTTP.');

  // 12. DELETE /api/attendance/office permissions and reset
  const empDelOffice = await api('/api/attendance/office', {
    method: 'DELETE',
    headers: empHeaders,
  });
  assert.equal(empDelOffice.status, 403);

  const mgrDelOffice = await api('/api/attendance/office', {
    method: 'DELETE',
    headers: mgrHeaders,
  });
  assert.equal(mgrDelOffice.status, 403);

  const adminDelOffice = await api('/api/attendance/office', {
    method: 'DELETE',
    headers: adminHeaders,
  });
  assert.equal(adminDelOffice.status, 200);

  const officeAfterDel = await api('/api/attendance/office', { headers: adminHeaders });
  assert.equal(officeAfterDel.status, 200);
  assert.equal(officeAfterDel.data.office, null);
  console.log('PASS [11]: Office config DELETE restricted to ADMIN and clears coordinates.');

  // 13. Manager vs Admin task visibility & assignment
  const adminSelfTask = await api('/api/tasks', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ title: 'Admin Secret Task', assignee_id: admin.user.id, due_date: '2026-12-15' }),
  });
  assert.equal(adminSelfTask.status, 200);

  const adminAssignedEmpTask = await api('/api/tasks', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ title: 'Admin Assigned To Employee', assignee_id: employee.user.id, due_date: '2026-12-15' }),
  });
  assert.equal(adminAssignedEmpTask.status, 200);

  const mgrAssignedTask = await api('/api/tasks', {
    method: 'POST',
    headers: mgrHeaders,
    body: JSON.stringify({ title: 'Manager Assigned To Employee', assignee_id: employee.user.id, due_date: '2026-12-15' }),
  });
  assert.equal(mgrAssignedTask.status, 200);

  const mgrAssignedToAdmin = await api('/api/tasks', {
    method: 'POST',
    headers: mgrHeaders,
    body: JSON.stringify({ title: 'Manager Assigned To Admin', assignee_id: admin.user.id, due_date: '2026-12-15' }),
  });
  assert.equal(mgrAssignedToAdmin.status, 200);

  const mgrBoardTasks = await api('/api/tasks?view=all', { headers: mgrHeaders });
  assert.equal(mgrBoardTasks.status, 200);
  const mgrTaskIds = new Set(mgrBoardTasks.data.tasks.map((t) => t.id));
  assert.equal(mgrTaskIds.has(adminSelfTask.data.task.id), false, 'Manager must NOT see Admin self-task');
  assert.equal(mgrTaskIds.has(adminAssignedEmpTask.data.task.id), false, 'Manager must NOT see task added by Admin');
  assert.equal(mgrTaskIds.has(mgrAssignedTask.data.task.id), true, 'Manager MUST see task assigned by Manager');
  assert.equal(mgrTaskIds.has(mgrAssignedToAdmin.data.task.id), true, 'Manager MUST see task Manager assigned to Admin');

  const mgrPatchAdminTask = await api(`/api/tasks/${adminSelfTask.data.task.id}`, {
    method: 'PATCH',
    headers: mgrHeaders,
    body: JSON.stringify({ status: 'DONE' }),
  });
  assert.equal(mgrPatchAdminTask.status, 403);
  console.log('PASS [12]: Manager vs Admin task visibility & authorization verified.');

  // 14. Leave Applications API, Working Days, Privacy, and Admin Month-Wise Report
  const unauthLeaves = await api('/api/leaves?month=2026-12');
  assert.equal(unauthLeaves.status, 401);

  // Sunday-only leave rejected (Dec 13, 2026 is Sunday)
  const sundayLeave = await api('/api/leaves', {
    method: 'POST',
    headers: empHeaders,
    body: JSON.stringify({
      leave_type: 'MEDICAL',
      start_date: '2026-12-13',
      end_date: '2026-12-13',
      reason: 'Sunday test',
    }),
  });
  assert.equal(sundayLeave.status, 400);

  // Valid Medical leave Dec 12..14 (Sat+Mon = 2 working days, Sun skipped)
  const applyLeave = await api('/api/leaves', {
    method: 'POST',
    headers: empHeaders,
    body: JSON.stringify({
      leave_type: 'MEDICAL',
      start_date: '2026-12-12',
      end_date: '2026-12-14',
      reason: 'Doctor checkup',
    }),
  });
  assert.equal(applyLeave.status, 200);
  assert.equal(applyLeave.data.application.days_count, 2);
  assert.equal(applyLeave.data.application.status, 'PENDING');

  // Manager / Employee cannot approve leaves (403)
  const mgrApprove = await api(`/api/leaves/${applyLeave.data.application.id}`, {
    method: 'PATCH',
    headers: mgrHeaders,
    body: JSON.stringify({ status: 'APPROVED' }),
  });
  assert.equal(mgrApprove.status, 403);

  // Manager / Employee cannot query other users' leave & half-day reports (403)
  const mgrOtherLeaves = await api(`/api/leaves?month=2026-12&userId=${employee.user.id}`, { headers: mgrHeaders });
  assert.equal(mgrOtherLeaves.status, 403);

  const mgrOwnLeaves = await api('/api/leaves?month=2026-12', { headers: mgrHeaders });
  assert.equal(mgrOwnLeaves.status, 200);
  assert.equal(mgrOwnLeaves.data.isAdminView, false);
  assert.deepEqual(mgrOwnLeaves.data.monthInfo, { month: '2026-12', total_days: 31, sundays_count: 4, working_days: 27 });
  assert.equal(mgrOwnLeaves.data.applications.length, 0);

  // Admin approves Employee leave and views all-employee month-wise report
  const adminApprove = await api(`/api/leaves/${applyLeave.data.application.id}`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ status: 'APPROVED', review_note: 'Get well soon' }),
  });
  assert.equal(adminApprove.status, 200);
  assert.equal(adminApprove.data.application.status, 'APPROVED');

  const adminLeaves = await api('/api/leaves?month=2026-12', { headers: adminHeaders });
  assert.equal(adminLeaves.status, 200);
  assert.equal(adminLeaves.data.isAdminView, true);
  assert.ok(Array.isArray(adminLeaves.data.autoMarkedLeaves), 'autoMarkedLeaves array must be returned');
  assert.equal(adminLeaves.data.summaries.length, 3); // Admin + Manager + Employee
  const riyaSummary = adminLeaves.data.summaries.find((s) => s.user_id === employee.user.id);
  assert.equal(riyaSummary.medical_used, 2);
  assert.equal(riyaSummary.medical_remaining, 0);
  assert.equal(typeof riyaSummary.checked_in_all_workdays, 'boolean');
  assert.equal(typeof riyaSummary.auto_marked_leave_days, 'number');

  // Admin checking past month (2026-11) for seed admin (created_at before Nov or today) verifies autoMarkedLeaves structure
  const novLeaves = await api('/api/leaves?month=2026-11', { headers: adminHeaders });
  assert.equal(novLeaves.status, 200);
  assert.ok(Array.isArray(novLeaves.data.autoMarkedLeaves));
  console.log('PASS [13]: Leave Applications, Auto-Marked Leaves, Privacy (Admin-only team / self-only), and Month-Wise Report verified.');

  console.log('=== ALL HTTP E2E ATTENDANCE & LEAVE TESTS PASSED! ===');
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
