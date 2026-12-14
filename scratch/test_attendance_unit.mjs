import assert from 'node:assert/strict';
import {
  buildLeaveMonthlySummaries,
  buildMonthlyUserSummaries,
  calculateDurationMinutes,
  calculateHaversineDistanceMeters,
  canUserAccessTask,
  countLeaveWorkingDays,
  formatDuration,
  formatISTTime,
  formatISTWorkDate,
  getISTDateString,
  getISTMonthString,
  getMonthWorkingDaysInfo,
  isLateCheckInIST,
  parseISTDateAndTimeToISO,
  parseValidLatLng,
} from '../src/lib/attendance-utils.ts';

console.log('--- 1. Testing IST Timezone Utilities ---');
// 2026-11-30T19:00:00Z is 2026-12-01 00:30 AM IST!
const lateUtc = new Date('2026-11-30T19:00:00.000Z');
assert.equal(getISTDateString(lateUtc), '2026-12-01');
assert.equal(getISTMonthString(lateUtc), '2026-12');

// 2026-11-30T18:29:00Z is 2026-11-30 23:59 IST
const beforeMidnightIst = new Date('2026-11-30T18:29:00.000Z');
assert.equal(getISTDateString(beforeMidnightIst), '2026-11-30');
assert.equal(getISTMonthString(beforeMidnightIst), '2026-11');

const parsedIso = parseISTDateAndTimeToISO('2026-11-30', '09:30');
assert.equal(parsedIso, '2026-11-30T04:00:00.000Z');
assert.ok(formatISTTime(parsedIso).toLowerCase().includes('09:30'));
assert.ok(formatISTWorkDate('2026-11-30').includes('2026'));

// Invalid date / time rejection
assert.equal(parseISTDateAndTimeToISO('2026-02-30', '10:00'), null);
assert.equal(parseISTDateAndTimeToISO('2026-11-30', '25:00'), null);
assert.equal(parseISTDateAndTimeToISO('2026-11-30', 'bad'), null);

console.log('--- 2. Testing GPS & Haversine Distance ---');
assert.deepEqual(parseValidLatLng(19.076, 72.8777), { lat: 19.076, lng: 72.8777 });
assert.equal(parseValidLatLng(91, 72.8), null);
assert.equal(parseValidLatLng(19, 181), null);
assert.equal(parseValidLatLng(NaN, 72.8), null);
assert.equal(parseValidLatLng(undefined, 72.8), null);

assert.equal(calculateHaversineDistanceMeters(19.076, 72.8777, 19.076, 72.8777), 0);
const d400 = calculateHaversineDistanceMeters(19.076, 72.8777, 19.0796, 72.8777);
assert.ok(d400 > 350 && d400 <= 450, `Expected ~400m, got ${d400}`);
const d800 = calculateHaversineDistanceMeters(19.076, 72.8777, 19.0832, 72.8777);
assert.ok(d800 > 700 && d800 < 900, `Expected ~800m, got ${d800}`);

console.log('--- 3. Testing Duration & Summary Rollups ---');
assert.equal(
  calculateDurationMinutes('2026-11-30T04:00:00.000Z', '2026-11-30T12:45:00.000Z'),
  525
);
assert.equal(formatDuration(525), '8h 45m');
assert.equal(formatDuration(45), '45m');
assert.equal(formatDuration(0), '0m');
assert.equal(formatDuration(null), '—');

const summaries = buildMonthlyUserSummaries([
  {
    id: 'a1',
    user_id: 'u1',
    user_name: 'Riya',
    user_role: 'EMPLOYEE',
    user_designation: 'Designer',
    work_date: '2026-11-29',
    check_in_at: '2026-11-29T04:00:00.000Z',
    checkin_lat: 19.076,
    checkin_lng: 72.8777,
    checkin_work_mode: 'OFFICE',
    checkin_outside_office_geofence: true,
    check_out_at: '2026-11-29T12:30:00.000Z',
    is_location_mismatch: true,
    is_manual_checkout: false,
    duration_minutes: 510,
    created_at: '2026-11-29T04:00:00.000Z',
  },
  {
    id: 'a2',
    user_id: 'u1',
    user_name: 'Riya',
    user_role: 'EMPLOYEE',
    user_designation: 'Designer',
    work_date: '2026-11-30',
    check_in_at: '2026-11-30T04:00:00.000Z',
    checkin_lat: 19.076,
    checkin_lng: 72.8777,
    checkin_work_mode: 'WFH',
    checkin_outside_office_geofence: false,
    is_location_mismatch: false,
    is_manual_checkout: false,
    created_at: '2026-11-30T04:00:00.000Z',
  },
]);

assert.equal(summaries.length, 1);
assert.equal(summaries[0].total_days, 2);
assert.equal(summaries[0].completed_days, 1);
assert.equal(summaries[0].open_days, 1);
assert.equal(summaries[0].total_minutes, 510);
assert.equal(summaries[0].office_checkins, 1);
assert.equal(summaries[0].wfh_checkins, 1);
assert.equal(summaries[0].outside_geofence_count, 1);
assert.equal(summaries[0].location_mismatch_count, 1);

// Fallback duration calculation when duration_minutes is null on completed shift
const fallbackSummaries = buildMonthlyUserSummaries([
  {
    id: 'a3',
    user_id: 'u2',
    user_name: 'Vikram',
    user_role: 'MANAGER',
    user_designation: 'Lead',
    work_date: '2026-11-28',
    check_in_at: '2026-11-28T04:00:00.000Z',
    checkin_lat: 19.076,
    checkin_lng: 72.8777,
    checkin_work_mode: 'OFFICE',
    checkin_outside_office_geofence: false,
    check_out_at: '2026-11-28T06:00:00.000Z',
    is_location_mismatch: false,
    is_manual_checkout: true,
    missed_checkout_note: 'Forgot checkout',
    duration_minutes: null,
    created_at: '2026-11-28T04:00:00.000Z',
  },
]);
assert.equal(fallbackSummaries[0].total_minutes, 120);
assert.equal(fallbackSummaries[0].manual_checkout_count, 1);

// Verify IST overnight / prior-day close-previous timestamp boundaries
const checkInYesterday = parseISTDateAndTimeToISO('2026-11-29', '09:30');
const checkOutYesterday = parseISTDateAndTimeToISO('2026-11-29', '18:30');
assert.ok(checkInYesterday && checkOutYesterday);
assert.equal(calculateDurationMinutes(checkInYesterday, checkOutYesterday), 540);
assert.equal(formatDuration(540), '9h 0m');

console.log('--- 4. Testing Manager vs Admin Task Visibility ---');
const mgrViewer = { id: 'm1', role: 'MANAGER' };
const adminViewer = { id: 'a1', role: 'ADMIN' };
const empViewer = { id: 'e1', role: 'EMPLOYEE' };

// Admin self-task & Admin-assigned task to employee: hidden from Manager, visible to Admin
assert.equal(canUserAccessTask(mgrViewer, { creator_id: 'a1', assignee_id: 'a1', creator_role: 'ADMIN', assignee_role: 'ADMIN' }), false);
assert.equal(canUserAccessTask(mgrViewer, { creator_id: 'a1', assignee_id: 'e1', creator_role: 'ADMIN', assignee_role: 'EMPLOYEE' }), false);
assert.equal(canUserAccessTask(adminViewer, { creator_id: 'a1', assignee_id: 'e1', creator_role: 'ADMIN', assignee_role: 'EMPLOYEE' }), true);
// Task created/assigned BY Manager (even if assigned to Admin) or assigned TO Manager: visible to Manager
assert.equal(canUserAccessTask(mgrViewer, { creator_id: 'm1', assignee_id: 'a1', creator_role: 'MANAGER', assignee_role: 'ADMIN' }), true);
assert.equal(canUserAccessTask(mgrViewer, { creator_id: 'm1', assignee_id: 'e1', creator_role: 'MANAGER', assignee_role: 'EMPLOYEE' }), true);
assert.equal(canUserAccessTask(mgrViewer, { creator_id: 'a1', assignee_id: 'm1', creator_role: 'ADMIN', assignee_role: 'MANAGER' }), true);
// Employee self-task or Employee task: visible to Manager, hidden from other employees
assert.equal(canUserAccessTask(mgrViewer, { creator_id: 'e1', assignee_id: 'e1', creator_role: 'EMPLOYEE', assignee_role: 'EMPLOYEE' }), true);
assert.equal(canUserAccessTask(empViewer, { creator_id: 'e2', assignee_id: 'e2', creator_role: 'EMPLOYEE', assignee_role: 'EMPLOYEE' }), false);

console.log('--- 5. Testing Working Days, 10:30 AM Cutoff & Leave Rollups ---');
// Dec 2026 has 31 days; Sundays: Dec 6, 13, 20, 27 = 4 Sundays -> 27 working days
const decInfo = getMonthWorkingDaysInfo('2026-12');
assert.deepEqual(decInfo, { month: '2026-12', total_days: 31, sundays_count: 4, working_days: 27 });

// Nov 2026 has 30 days; Sundays: Nov 1, 8, 15, 22, 29 = 5 Sundays -> 25 working days
const novInfo = getMonthWorkingDaysInfo('2026-11');
assert.deepEqual(novInfo, { month: '2026-11', total_days: 30, sundays_count: 5, working_days: 25 });

// Cutoff: 10:30 AM IST is on-time; 10:31 AM IST is Half Day
assert.equal(isLateCheckInIST(parseISTDateAndTimeToISO('2026-12-01', '10:30')), false);
assert.equal(isLateCheckInIST(parseISTDateAndTimeToISO('2026-12-01', '10:31')), true);
assert.equal(isLateCheckInIST(parseISTDateAndTimeToISO('2026-12-01', '09:15')), false);
assert.equal(isLateCheckInIST(parseISTDateAndTimeToISO('2026-12-01', '11:45')), true);

// Leave range excluding Sundays (Dec 12 Sat .. Dec 14 Mon -> Sat + Mon = 2 working days, Sun Dec 13 skipped)
assert.equal(countLeaveWorkingDays('2026-12-12', '2026-12-14'), 2);
// Sunday-only leave -> 0 working days
assert.equal(countLeaveWorkingDays('2026-12-13', '2026-12-13'), 0);
// Cross-month split: Dec 31 .. Jan 2 -> 1 day in Dec, 2 days in Jan
assert.equal(countLeaveWorkingDays('2026-12-31', '2027-01-02', '2026-12'), 1);
assert.equal(countLeaveWorkingDays('2026-12-31', '2027-01-02', '2027-01'), 2);

// Leave summary rollup: 3 Medical (1 excess), 1 Personal (0 excess), 5 Late Half Days (1 unpaid = 0.5d) -> 1.5d unpaid deduction
const leaveSummaries = buildLeaveMonthlySummaries(
  '2026-12',
  [
    { id: 'u1', name: 'Riya', role: 'EMPLOYEE', designation: 'Editor', is_active: true },
  ],
  [1, 2, 3, 4, 5].map((d, idx) => ({
    id: `att-dec-${idx}`,
    user_id: 'u1',
    work_date: `2026-12-0${d}`,
    check_in_at: parseISTDateAndTimeToISO(`2026-12-0${d}`, '10:45'),
    checkin_lat: 19.076,
    checkin_lng: 72.8777,
    checkin_work_mode: 'OFFICE',
    checkin_outside_office_geofence: false,
    is_location_mismatch: false,
    is_manual_checkout: false,
    is_half_day: true,
    created_at: '2026-12-01T05:15:00.000Z',
  })),
  [
    {
      id: 'lv1',
      user_id: 'u1',
      leave_type: 'MEDICAL',
      start_date: '2026-12-08',
      end_date: '2026-12-10',
      days_count: 3,
      reason: 'Fever',
      status: 'APPROVED',
      created_at: '2026-12-07T04:00:00.000Z',
    },
    {
      id: 'lv2',
      user_id: 'u1',
      leave_type: 'PERSONAL',
      start_date: '2026-12-15',
      end_date: '2026-12-15',
      days_count: 1,
      reason: 'Personal errand',
      status: 'APPROVED',
      created_at: '2026-12-14T04:00:00.000Z',
    },
    {
      id: 'lv3',
      user_id: 'u1',
      leave_type: 'PERSONAL',
      start_date: '2026-12-22',
      end_date: '2026-12-22',
      days_count: 1,
      reason: 'Family event',
      status: 'PENDING',
      created_at: '2026-12-20T04:00:00.000Z',
    },
  ]
);

assert.equal(leaveSummaries.length, 1);
assert.equal(leaveSummaries[0].attendance_days, 5);
assert.equal(leaveSummaries[0].late_half_days, 5);
assert.equal(leaveSummaries[0].paid_half_days_used, 4);
assert.equal(leaveSummaries[0].unpaid_half_days, 1);
assert.equal(leaveSummaries[0].medical_used, 3);
assert.equal(leaveSummaries[0].medical_excess, 1);
assert.equal(leaveSummaries[0].personal_used, 1);
assert.equal(leaveSummaries[0].personal_excess, 0);
assert.equal(leaveSummaries[0].pending_leave_days, 1);
assert.equal(leaveSummaries[0].unpaid_deduction_days, 1.5);

console.log('PASS: All attendance unit tests passed!');
