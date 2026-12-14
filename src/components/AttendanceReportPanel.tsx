'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  AttendanceMonthlyUserSummary,
  AttendanceRecord,
  User,
} from '@/types';
import {
  calculateDurationMinutes,
  formatDuration,
  formatISTTime,
  formatISTWorkDate,
  getISTMonthString,
  IST_TIMEZONE,
} from '@/lib/attendance-utils';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Building2,
  Home,
  MapPin,
  AlertTriangle,
  Clock,
  Users,
  Download,
} from 'lucide-react';

interface AttendanceReportPanelProps {
  currentUser: User;
  allUsers?: User[];
  mode: 'personal' | 'admin-team';
  refreshKey?: number;
  showErrorToast: (msg: string) => void;
}

export function AttendanceReportPanel({
  currentUser,
  allUsers = [],
  mode,
  refreshKey = 0,
  showErrorToast,
}: AttendanceReportPanelProps) {
  const isAdminTeam = mode === 'admin-team' && currentUser.role === 'ADMIN';
  const currentISTMonth = useMemo(() => getISTMonthString(), []);
  const [selectedMonth, setSelectedMonth] = useState<string>(currentISTMonth);
  const [selectedUserId, setSelectedUserId] = useState<string>('ALL');
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [summaries, setSummaries] = useState<AttendanceMonthlyUserSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const loadReport = useCallback(async () => {
    const params = new URLSearchParams({ month: selectedMonth });
    if (isAdminTeam) {
      if (selectedUserId !== 'ALL') {
        params.set('userId', selectedUserId);
      }
    } else if (currentUser.role === 'ADMIN') {
      // Admin viewing their own personal history modal from the POS strip
      params.set('userId', currentUser.id);
    }

    const res = await fetch(`/api/attendance/report?${params.toString()}`);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to load attendance report.');
    }
    return {
      records: (data.records || []) as AttendanceRecord[],
      summaries: (data.summaries || []) as AttendanceMonthlyUserSummary[],
    };
  }, [selectedMonth, selectedUserId, isAdminTeam, currentUser.id, currentUser.role]);

  useEffect(() => {
    let cancelled = false;
    loadReport()
      .then((data) => {
        if (cancelled) return;
        setRecords(data.records);
        setSummaries(data.summaries);
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        showErrorToast(err instanceof Error ? err.message : 'Network error loading attendance report.');
        setRecords([]);
        setSummaries([]);
        setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadReport, refreshKey, showErrorToast]);

  const handleMonthStep = (step: number) => {
    const [year, month] = selectedMonth.split('-').map(Number);
    const d = new Date(Date.UTC(year, month - 1 + step, 15));
    setIsLoading(true);
    setSelectedMonth(
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
    );
  };

  const formattedMonthTitle = useMemo(() => {
    const d = new Date(`${selectedMonth}-15T12:00:00+05:30`);
    if (Number.isNaN(d.getTime())) return selectedMonth;
    return d.toLocaleDateString('en-IN', {
      timeZone: IST_TIMEZONE,
      month: 'long',
      year: 'numeric',
    });
  }, [selectedMonth]);

  const filterUsers = useMemo(() => {
    const map = new Map<string, { id: string; name: string; role: string }>();
    for (const u of allUsers) {
      map.set(u.id, { id: u.id, name: u.name, role: u.role });
    }
    for (const s of summaries) {
      if (!map.has(s.user_id)) {
        map.set(s.user_id, {
          id: s.user_id,
          name: `${s.user_name} (Archived)`,
          role: s.user_role,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [allUsers, summaries]);

  const totals = useMemo(() => {
    const totalShifts = records.length;
    const totalMinutes = records.reduce(
      (acc, r) =>
        acc +
        (r.check_out_at
          ? typeof r.duration_minutes === 'number'
            ? r.duration_minutes
            : calculateDurationMinutes(r.check_in_at, r.check_out_at)
          : 0),
      0
    );
    const officeShifts = records.filter((r) => r.checkin_work_mode === 'OFFICE').length;
    const wfhShifts = records.filter((r) => r.checkin_work_mode === 'WFH').length;
    const outsideGeofence = records.filter((r) => r.checkin_outside_office_geofence).length;
    const mismatches = records.filter((r) => r.is_location_mismatch).length;
    const manualClosures = records.filter((r) => r.is_manual_checkout).length;

    return {
      totalShifts,
      totalMinutes,
      officeShifts,
      wfhShifts,
      outsideGeofence,
      mismatches,
      manualClosures,
    };
  }, [records]);

  const handleExportCSV = () => {
    if (records.length === 0) return;
    const escapeCell = (val: string | number | boolean | null | undefined) => {
      let s = String(val ?? '');
      if (typeof val === 'string' && /^[=+\-@\t\r]/.test(s)) {
        s = `'${s}`;
      }
      return `"${s.replace(/"/g, '""')}"`;
    };

    const headers = [
      'Work Date (IST)',
      'Employee',
      'Role',
      'Check-In (IST)',
      'Check-In Mode',
      'Half Day (>10:30 AM)',
      'Outside Office Geofence',
      'Outside Geofence Reason',
      'Check-Out (IST)',
      'Check-Out Mode',
      'Duration (min)',
      'Location Mismatch (>500m)',
      'Mismatch Reason',
      'Manual Checkout',
      'Missed Checkout Note',
    ];

    const rows = records.map((r) => [
      r.work_date,
      r.user_name || '',
      r.user_role || '',
      formatISTTime(r.check_in_at),
      r.checkin_work_mode,
      r.is_half_day ? 'YES' : 'NO',
      r.checkin_outside_office_geofence ? 'YES' : 'NO',
      r.checkin_outside_geofence_reason || '',
      r.check_out_at ? formatISTTime(r.check_out_at) : 'OPEN',
      r.checkout_work_mode || '',
      r.duration_minutes ?? '',
      r.is_location_mismatch ? 'YES' : 'NO',
      r.location_mismatch_reason || '',
      r.is_manual_checkout ? 'YES' : 'NO',
      r.missed_checkout_note || '',
    ]);

    const csv = [
      headers.map(escapeCell).join(','),
      ...rows.map((row) => row.map(escapeCell).join(',')),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance-${selectedMonth}-IST.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', width: '100%' }}>
      {/* Header & Month / Filter Controls */}
      <section className="glass-panel" style={{ padding: '1.1rem 1.25rem' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.85rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '11px',
                background: 'var(--theme-chip-bg)',
                color: 'var(--accent-theme)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Calendar size={17} />
            </div>
            <div>
              <h3 style={{ fontSize: '1.02rem', fontWeight: 800, color: 'var(--text-main)' }}>
                {isAdminTeam ? 'Team Monthly Attendance Report' : 'My Monthly Attendance History'}
              </h3>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                Dates, check-ins &amp; monthly rollups in <strong>IST (Asia/Kolkata)</strong>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
            {isAdminTeam && (
              <select
                value={selectedUserId}
                onChange={(e) => {
                  setIsLoading(true);
                  setSelectedUserId(e.target.value);
                }}
                style={{
                  minHeight: '36px',
                  padding: '0.3rem 0.7rem',
                  borderRadius: '10px',
                  background: 'var(--support-pill)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-main)',
                  fontSize: '0.8rem',
                  fontWeight: 650,
                }}
              >
                <option value="ALL">All Employees ({filterUsers.length})</option>
                {filterUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.role})
                  </option>
                ))}
              </select>
            )}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.3rem',
                background: 'var(--support-pill)',
                padding: '3px',
                borderRadius: '11px',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <button
                type="button"
                onClick={() => handleMonthStep(-1)}
                style={{ width: '30px', height: '30px', minHeight: '30px', minWidth: '30px', borderRadius: '8px' }}
                title="Previous Month"
              >
                <ChevronLeft size={14} />
              </button>
              <span
                className="tabular-numbers"
                style={{ padding: '0 0.55rem', fontSize: '0.8rem', fontWeight: 750, color: 'var(--text-main)' }}
              >
                {formattedMonthTitle}
              </span>
              <button
                type="button"
                onClick={() => handleMonthStep(1)}
                style={{ width: '30px', height: '30px', minHeight: '30px', minWidth: '30px', borderRadius: '8px' }}
                title="Next Month"
              >
                <ChevronRight size={14} />
              </button>
            </div>

            {isAdminTeam && records.length > 0 && (
              <button
                type="button"
                onClick={handleExportCSV}
                style={{ minHeight: '36px', padding: '0.3rem 0.8rem', borderRadius: '10px', fontSize: '0.78rem' }}
                title="Export CSV"
              >
                <Download size={14} />
                <span>CSV</span>
              </button>
            )}
          </div>
        </div>

        {/* KPI Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: '0.65rem',
            marginTop: '0.9rem',
          }}
        >
          <div style={{ background: 'var(--support-pill)', padding: '0.7rem 0.9rem', borderRadius: '13px', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.68rem', fontWeight: 750, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
              Shifts Logged
            </div>
            <div className="tabular-numbers" style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-main)', marginTop: '2px' }}>
              {totals.totalShifts}
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
              {totals.officeShifts} Office &bull; {totals.wfhShifts} WFH
            </div>
          </div>

          <div style={{ background: 'var(--support-pill)', padding: '0.7rem 0.9rem', borderRadius: '13px', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.68rem', fontWeight: 750, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
              Total Hours Worked
            </div>
            <div className="tabular-numbers" style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--accent-theme)', marginTop: '2px' }}>
              {formatDuration(totals.totalMinutes)}
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Completed shifts</div>
          </div>

          <div style={{ background: 'var(--support-pill)', padding: '0.7rem 0.9rem', borderRadius: '13px', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.68rem', fontWeight: 750, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
              Outside Office Geofence
            </div>
            <div
              className="tabular-numbers"
              style={{
                fontSize: '1.25rem',
                fontWeight: 800,
                color: totals.outsideGeofence > 0 ? 'var(--accent-amber)' : 'var(--accent-green)',
                marginTop: '2px',
              }}
            >
              {totals.outsideGeofence}
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Office check-in &gt;500m</div>
          </div>

          <div style={{ background: 'var(--support-pill)', padding: '0.7rem 0.9rem', borderRadius: '13px', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.68rem', fontWeight: 750, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
              Mismatch / Manual Close
            </div>
            <div
              className="tabular-numbers"
              style={{
                fontSize: '1.25rem',
                fontWeight: 800,
                color: totals.mismatches + totals.manualClosures > 0 ? 'var(--accent-red)' : 'var(--accent-green)',
                marginTop: '2px',
              }}
            >
              {totals.mismatches} / {totals.manualClosures}
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Check-out flags</div>
          </div>
        </div>
      </section>

      {/* Admin Team Rollup Table */}
      {isAdminTeam && summaries.length > 0 && selectedUserId === 'ALL' && (
        <section className="glass-panel" style={{ padding: '1.05rem 1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.7rem' }}>
            <Users size={15} color="var(--accent-theme)" />
            <h4 style={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--text-main)' }}>
              Employee Monthly Rollup ({formattedMonthTitle})
            </h4>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-dim)', textAlign: 'left', fontSize: '0.7rem', textTransform: 'uppercase' }}>
                  <th style={{ padding: '0.5rem 0.55rem' }}>Employee</th>
                  <th style={{ padding: '0.5rem 0.55rem' }}>Days</th>
                  <th style={{ padding: '0.5rem 0.55rem' }}>Total Hours</th>
                  <th style={{ padding: '0.5rem 0.55rem' }}>Office / WFH</th>
                  <th style={{ padding: '0.5rem 0.55rem' }}>Outside Geofence</th>
                  <th style={{ padding: '0.5rem 0.55rem' }}>Location Mismatch</th>
                  <th style={{ padding: '0.5rem 0.55rem' }}>Manual Close</th>
                  <th style={{ padding: '0.5rem 0.55rem' }}>Late Half Days (&gt;10:30 AM)</th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((s) => (
                  <tr
                    key={s.user_id}
                    onClick={() => {
                      setIsLoading(true);
                      setSelectedUserId(s.user_id);
                    }}
                    style={{ borderBottom: '1px solid var(--border-subtle)', cursor: 'pointer' }}
                    title="Click to filter daily log for this employee"
                  >
                    <td style={{ padding: '0.6rem 0.55rem' }}>
                      <div style={{ fontWeight: 750, color: 'var(--text-main)' }}>{s.user_name}</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                        {s.user_role} {s.user_designation ? `· ${s.user_designation}` : ''}
                      </div>
                    </td>
                    <td className="tabular-numbers" style={{ padding: '0.6rem 0.55rem', fontWeight: 700 }}>
                      {s.total_days}
                      {s.open_days > 0 && (
                        <span style={{ fontSize: '0.68rem', color: 'var(--accent-amber)', marginLeft: '4px' }}>
                          ({s.open_days} open)
                        </span>
                      )}
                    </td>
                    <td className="tabular-numbers" style={{ padding: '0.6rem 0.55rem', fontWeight: 750, color: 'var(--accent-theme)' }}>
                      {formatDuration(s.total_minutes)}
                    </td>
                    <td className="tabular-numbers" style={{ padding: '0.6rem 0.55rem' }}>
                      {s.office_checkins} Office / {s.wfh_checkins} WFH
                    </td>
                    <td className="tabular-numbers" style={{ padding: '0.6rem 0.55rem' }}>
                      {s.outside_geofence_count > 0 ? (
                        <span className="pill-badge pill-badge-warning">{s.outside_geofence_count}</span>
                      ) : (
                        <span style={{ color: 'var(--text-dim)' }}>0</span>
                      )}
                    </td>
                    <td className="tabular-numbers" style={{ padding: '0.6rem 0.55rem' }}>
                      {s.location_mismatch_count > 0 ? (
                        <span className="pill-badge pill-badge-urgent">{s.location_mismatch_count}</span>
                      ) : (
                        <span style={{ color: 'var(--text-dim)' }}>0</span>
                      )}
                    </td>
                    <td className="tabular-numbers" style={{ padding: '0.6rem 0.55rem' }}>
                      {s.manual_checkout_count > 0 ? (
                        <span className="pill-badge pill-badge-warning">{s.manual_checkout_count}</span>
                      ) : (
                        <span style={{ color: 'var(--text-dim)' }}>0</span>
                      )}
                    </td>
                    <td className="tabular-numbers" style={{ padding: '0.6rem 0.55rem' }}>
                      {s.late_half_days > 0 ? (
                        <span className={`pill-badge ${s.late_half_days > 4 ? 'pill-badge-urgent' : 'pill-badge-warning'}`}>
                          {s.late_half_days} / 4
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-dim)' }}>0</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Daily Attendance Log */}
      <section className="glass-panel" style={{ padding: '1.05rem 1.25rem' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '0.7rem',
            flexWrap: 'wrap',
            gap: '0.5rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Clock size={15} color="var(--accent-theme)" />
            <h4 style={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--text-main)' }}>
              Daily Attendance Log ({formattedMonthTitle})
            </h4>
          </div>
          {isAdminTeam && selectedUserId !== 'ALL' && (
            <button
              type="button"
              onClick={() => {
                setIsLoading(true);
                setSelectedUserId('ALL');
              }}
              style={{ minHeight: '28px', padding: '0.2rem 0.6rem', fontSize: '0.74rem', borderRadius: '8px' }}
            >
              Show All Employees
            </button>
          )}
        </div>

        {isLoading ? (
          <div style={{ textAlign: 'center', padding: '1.75rem', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
            Loading attendance records...
          </div>
        ) : records.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2rem 1rem', color: 'var(--text-muted)' }}>
            <MapPin size={26} style={{ margin: '0 auto 0.45rem auto', opacity: 0.5 }} />
            <div style={{ fontWeight: 750, color: 'var(--text-main)', fontSize: '0.92rem' }}>
              No Attendance Records for {formattedMonthTitle}
            </div>
            <div style={{ fontSize: '0.78rem', marginTop: '0.2rem' }}>
              Use the Check-In POS bar to log shifts with GPS.
            </div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-dim)', textAlign: 'left', fontSize: '0.7rem', textTransform: 'uppercase' }}>
                  <th style={{ padding: '0.5rem 0.55rem' }}>Date (IST)</th>
                  {isAdminTeam && <th style={{ padding: '0.5rem 0.55rem' }}>Employee</th>}
                  <th style={{ padding: '0.5rem 0.55rem' }}>Check-In</th>
                  <th style={{ padding: '0.5rem 0.55rem' }}>Check-Out</th>
                  <th style={{ padding: '0.5rem 0.55rem' }}>Duration</th>
                  <th style={{ padding: '0.5rem 0.55rem' }}>Report Flags &amp; Notes</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.id} style={{ borderBottom: '1px solid var(--border-subtle)', verticalAlign: 'top' }}>
                    <td className="tabular-numbers" style={{ padding: '0.65rem 0.55rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
                      {formatISTWorkDate(r.work_date)}
                    </td>
                    {isAdminTeam && (
                      <td style={{ padding: '0.65rem 0.55rem' }}>
                        <div style={{ fontWeight: 750, color: 'var(--text-main)' }}>{r.user_name || 'Unknown'}</div>
                        <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>{r.user_role}</div>
                      </td>
                    )}
                    <td style={{ padding: '0.65rem 0.55rem' }}>
                      <div className="tabular-numbers" style={{ fontWeight: 750, color: 'var(--text-main)' }}>
                        {formatISTTime(r.check_in_at)} IST
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', marginTop: '3px', flexWrap: 'wrap' }}>
                        <span className="pill-badge" style={{ fontSize: '0.66rem', padding: '0.1rem 0.42rem' }}>
                          {r.checkin_work_mode === 'OFFICE' ? <Building2 size={10} /> : <Home size={10} />}
                          {r.checkin_work_mode}
                        </span>
                        {r.checkin_distance_from_office_m !== null &&
                          r.checkin_distance_from_office_m !== undefined && (
                            <span style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }} className="tabular-numbers">
                              {r.checkin_distance_from_office_m.toLocaleString()}m from office
                            </span>
                          )}
                      </div>
                    </td>
                    <td style={{ padding: '0.65rem 0.55rem' }}>
                      {r.check_out_at ? (
                        <>
                          <div className="tabular-numbers" style={{ fontWeight: 750, color: 'var(--text-main)' }}>
                            {formatISTTime(r.check_out_at)} IST
                          </div>
                          {r.checkout_work_mode && (
                            <div style={{ marginTop: '3px' }}>
                              <span className="pill-badge" style={{ fontSize: '0.66rem', padding: '0.1rem 0.42rem' }}>
                                {r.checkout_work_mode === 'OFFICE' ? <Building2 size={10} /> : <Home size={10} />}
                                {r.checkout_work_mode}
                              </span>
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="pill-badge pill-badge-warning" style={{ fontSize: '0.68rem' }}>
                          Open Shift
                        </span>
                      )}
                    </td>
                    <td className="tabular-numbers" style={{ padding: '0.65rem 0.55rem', fontWeight: 750, color: 'var(--accent-theme)', whiteSpace: 'nowrap' }}>
                      {r.check_out_at ? formatDuration(r.duration_minutes) : '—'}
                    </td>
                    <td style={{ padding: '0.65rem 0.55rem', minWidth: '210px' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                        {r.is_half_day && (
                          <div style={{ fontSize: '0.74rem' }}>
                            <span className="pill-badge pill-badge-warning" style={{ fontSize: '0.68rem' }}>
                              <Clock size={11} />
                              Half Day (Late &gt;10:30 AM IST)
                            </span>
                          </div>
                        )}
                        {r.checkin_outside_office_geofence && (
                          <div style={{ fontSize: '0.74rem' }}>
                            <span className="pill-badge pill-badge-warning" style={{ fontSize: '0.68rem' }}>
                              <AlertTriangle size={11} />
                              Outside Office Geofence
                            </span>
                            {r.checkin_outside_geofence_reason && (
                              <div style={{ color: 'var(--text-muted)', marginTop: '2px' }}>
                                Reason: {r.checkin_outside_geofence_reason}
                              </div>
                            )}
                          </div>
                        )}
                        {r.is_location_mismatch && (
                          <div style={{ fontSize: '0.74rem' }}>
                            <span className="pill-badge pill-badge-urgent" style={{ fontSize: '0.68rem', marginBottom: '2px' }}>
                              <MapPin size={11} />
                              Location Mismatch ({r.checkout_distance_from_checkin_m?.toLocaleString() || '>500'}m)
                            </span>
                            {r.location_mismatch_reason && (
                              <div style={{ color: 'var(--text-muted)', marginTop: '2px' }}>
                                Mode: <strong>{r.checkout_work_mode}</strong> &bull; Reason: {r.location_mismatch_reason}
                              </div>
                            )}
                          </div>
                        )}
                        {r.is_manual_checkout && (
                          <div style={{ fontSize: '0.74rem' }}>
                            <span className="pill-badge pill-badge-warning" style={{ fontSize: '0.68rem', marginBottom: '2px' }}>
                              <Clock size={11} />
                              Manual Close (Forgot Check-Out)
                            </span>
                            {r.missed_checkout_note && (
                              <div style={{ color: 'var(--text-muted)', marginTop: '2px' }}>
                                Note: {r.missed_checkout_note}
                              </div>
                            )}
                          </div>
                        )}
                        {!r.is_half_day && !r.checkin_outside_office_geofence && !r.is_location_mismatch && !r.is_manual_checkout && (
                          <span style={{ color: r.check_out_at ? 'var(--accent-green)' : 'var(--text-dim)', fontSize: '0.74rem', fontWeight: 650 }}>
                            {r.check_out_at ? 'Verified' : 'In Progress'}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
