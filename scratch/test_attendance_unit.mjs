import assert from 'node:assert/strict';
import {
  buildMonthlyUserSummaries,
  calculateDurationMinutes,
  calculateHaversineDistanceMeters,
  formatDuration,
  formatISTTime,
  formatISTWorkDate,
  getISTDateString,
  getISTMonthString,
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

console.log('PASS: All attendance unit tests passed!');
