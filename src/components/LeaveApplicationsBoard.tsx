'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  AttendanceRecord,
  AutoMarkedLeaveEntry,
  LeaveApplication,
  LeaveMonthlyEmployeeSummary,
  LeaveType,
  MonthWorkingDaysInfo,
  User,
} from '@/types';
import {
  countLeaveWorkingDays,
  formatISTTime,
  formatISTWorkDate,
  getISTDateString,
  getISTMonthString,
  getMonthWorkingDaysInfo,
  IST_TIMEZONE,
  MEDICAL_LEAVE_ALLOWANCE,
  PAID_HALF_DAY_ALLOWANCE,
  PERSONAL_LEAVE_ALLOWANCE,
} from '@/lib/attendance-utils';
import { playSound } from '@/lib/sound';
import {
  Calendar,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  Users,
  Download,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Stethoscope,
  UserCheck,
  X,
  Trash2,
} from 'lucide-react';

interface LeaveApplicationsBoardProps {
  currentUser: User;
  allUsers?: User[];
  soundEnabled?: boolean;
  showErrorToast: (msg: string) => void;
  refreshKey?: number;
}

export function LeaveApplicationsBoard({
  currentUser,
  allUsers = [],
  soundEnabled = true,
  showErrorToast,
  refreshKey = 0,
}: LeaveApplicationsBoardProps) {
  const isAdmin = currentUser.role === 'ADMIN';
  const currentISTMonth = useMemo(() => getISTMonthString(), []);
  const todayIST = useMemo(() => getISTDateString(), []);

  const [selectedMonth, setSelectedMonth] = useState<string>(currentISTMonth);
  const [selectedUserId, setSelectedUserId] = useState<string>('ALL');
  const [monthInfo, setMonthInfo] = useState<MonthWorkingDaysInfo>(() =>
    getMonthWorkingDaysInfo(currentISTMonth)
  );
  const [applications, setApplications] = useState<LeaveApplication[]>([]);
  const [lateComings, setLateComings] = useState<AttendanceRecord[]>([]);
  const [autoMarkedLeaves, setAutoMarkedLeaves] = useState<AutoMarkedLeaveEntry[]>([]);
  const [summaries, setSummaries] = useState<LeaveMonthlyEmployeeSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Apply Leave Modal state
  const [showApplyModal, setShowApplyModal] = useState(false);
  const [leaveType, setLeaveType] = useState<LeaveType>('MEDICAL');
  const [startDate, setStartDate] = useState<string>(todayIST);
  const [endDate, setEndDate] = useState<string>(todayIST);
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Admin Review note state per application id
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);

  const loadLeaveData = useCallback(async () => {
    const params = new URLSearchParams({ month: selectedMonth });
    if (isAdmin && selectedUserId !== 'ALL') {
      params.set('userId', selectedUserId);
    }

    const res = await fetch(`/api/leaves?${params.toString()}`);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to load leave applications.');
    }

    return {
      monthInfo: (data.monthInfo || getMonthWorkingDaysInfo(selectedMonth)) as MonthWorkingDaysInfo,
      applications: (data.applications || []) as LeaveApplication[],
      lateComings: (data.lateComings || []) as AttendanceRecord[],
      autoMarkedLeaves: (data.autoMarkedLeaves || []) as AutoMarkedLeaveEntry[],
      summaries: (data.summaries || []) as LeaveMonthlyEmployeeSummary[],
    };
  }, [selectedMonth, selectedUserId, isAdmin]);

  useEffect(() => {
    let cancelled = false;
    loadLeaveData()
      .then((data) => {
        if (cancelled) return;
        setMonthInfo(data.monthInfo);
        setApplications(data.applications);
        setLateComings(data.lateComings);
        setAutoMarkedLeaves(data.autoMarkedLeaves);
        setSummaries(data.summaries);
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        showErrorToast(err instanceof Error ? err.message : 'Network error loading leaves.');
        setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadLeaveData, refreshKey, reloadNonce, showErrorToast]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && showApplyModal && !isSubmitting) {
        setShowApplyModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showApplyModal, isSubmitting]);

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

  const mySummary = useMemo(() => {
    return (
      summaries.find((s) => s.user_id === currentUser.id) || {
        user_id: currentUser.id,
        user_name: currentUser.name,
        user_role: currentUser.role,
        user_designation: currentUser.designation,
        is_active: true,
        attendance_days: 0,
        elapsed_working_days: 0,
        checked_in_all_workdays: true,
        missing_checkin_dates: [],
        auto_marked_leave_days: 0,
        auto_marked_leave_dates: [],
        late_half_days: 0,
        paid_half_days_used: 0,
        paid_half_days_remaining: PAID_HALF_DAY_ALLOWANCE,
        unpaid_half_days: 0,
        medical_used: 0,
        medical_remaining: MEDICAL_LEAVE_ALLOWANCE,
        medical_excess: 0,
        personal_used: 0,
        personal_remaining: PERSONAL_LEAVE_ALLOWANCE,
        personal_excess: 0,
        pending_leave_days: 0,
        unpaid_deduction_days: 0,
      }
    );
  }, [summaries, currentUser]);

  const filterUsers = useMemo(() => {
    const map = new Map<string, { id: string; name: string; role: string }>();
    for (const u of allUsers) {
      map.set(u.id, { id: u.id, name: u.name, role: u.role });
    }
    for (const s of summaries) {
      if (!map.has(s.user_id)) {
        map.set(s.user_id, {
          id: s.user_id,
          name: s.is_active ? s.user_name : `${s.user_name} (Archived)`,
          role: s.user_role,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [allUsers, summaries]);

  const previewWorkingDays = useMemo(
    () => countLeaveWorkingDays(startDate, endDate),
    [startDate, endDate]
  );

  const pendingApplications = useMemo(
    () => applications.filter((a) => a.status === 'PENDING'),
    [applications]
  );

  const handleApplyLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!startDate || !endDate || endDate < startDate) {
      setFormError('End date must be on or after start date.');
      return;
    }
    if (previewWorkingDays <= 0) {
      setFormError('Selected dates contain 0 working days (Sundays are already off).');
      return;
    }
    if (!reason.trim()) {
      setFormError('Please enter a reason for your leave application.');
      return;
    }

    setFormError(null);
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/leaves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leave_type: leaveType,
          start_date: startDate,
          end_date: endDate,
          reason: reason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'Failed to submit leave request.');
        showErrorToast(data.error || 'Failed to submit leave request.');
        return;
      }

      playSound.pop(soundEnabled);
      setShowApplyModal(false);
      setReason('');
      setReloadNonce((n) => n + 1);
    } catch {
      const msg = 'Network error submitting leave application.';
      setFormError(msg);
      showErrorToast(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReviewLeave = async (id: string, status: 'APPROVED' | 'REJECTED') => {
    if (!isAdmin || processingId) return;
    setProcessingId(id);
    try {
      const res = await fetch(`/api/leaves/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          review_note: (reviewNotes[id] || '').trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showErrorToast(data.error || 'Failed to update leave application.');
        return;
      }
      playSound.pop(soundEnabled);
      setReloadNonce((n) => n + 1);
    } catch {
      showErrorToast('Network error reviewing leave application.');
    } finally {
      setProcessingId(null);
    }
  };

  const handleDeleteLeave = async (id: string) => {
    if (processingId) return;
    setProcessingId(id);
    try {
      const res = await fetch(`/api/leaves/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        showErrorToast(data.error || 'Failed to cancel leave application.');
        return;
      }
      playSound.pop(soundEnabled);
      setReloadNonce((n) => n + 1);
    } catch {
      showErrorToast('Network error cancelling leave application.');
    } finally {
      setProcessingId(null);
    }
  };

  const handleExportCSV = () => {
    if (!isAdmin || summaries.length === 0) return;
    const escapeCell = (val: string | number | boolean | null | undefined) => {
      let s = String(val ?? '');
      if (typeof val === 'string' && /^[=+\-@\t\r]/.test(s)) {
        s = `'${s}`;
      }
      return `"${s.replace(/"/g, '""')}"`;
    };

    const headers = [
      'Month (IST)',
      'Days in Month',
      'Sundays Excluded',
      'Working Days',
      'Employee',
      'Role',
      'Check-Ins Logged',
      'Checked In All Workdays',
      'Auto-Marked Leaves (No Check-In)',
      'Auto-Marked Leave Dates',
      'Medical Used (Max 2)',
      'Medical Excess',
      'Personal Used (Max 1)',
      'Personal Excess',
      'Late Half Days >10:30 AM (Max 4 Paid)',
      'Paid Half Days Used',
      'Unpaid Half Days',
      'Pending Leave Days',
      'Total Unpaid Deduction (Days)',
    ];

    const rows = summaries.map((s) => [
      selectedMonth,
      monthInfo.total_days,
      monthInfo.sundays_count,
      monthInfo.working_days,
      s.user_name,
      s.user_role,
      s.attendance_days,
      s.checked_in_all_workdays ? 'YES' : 'NO',
      s.auto_marked_leave_days,
      s.auto_marked_leave_dates.join('; '),
      s.medical_used,
      s.medical_excess,
      s.personal_used,
      s.personal_excess,
      s.late_half_days,
      s.paid_half_days_used,
      s.unpaid_half_days,
      s.pending_leave_days,
      s.unpaid_deduction_days,
    ]);

    const csv = [
      headers.map(escapeCell).join(','),
      ...rows.map((row) => row.map(escapeCell).join(',')),
    ].join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `leaves-and-halfdays-${selectedMonth}-IST.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', width: '100%' }}>
      {/* 1. Header Toolbar + Month Working Days Formula Strip */}
      <section className="glass-panel" style={{ padding: '1.2rem 1.35rem' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.85rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                background: 'var(--theme-chip-bg)',
                color: 'var(--accent-theme)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <CalendarOff size={19} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.08rem', fontWeight: 800, color: 'var(--text-main)' }}>
                Leave Applications &amp; Late Half-Day Tracker
              </h2>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                2 Medical &bull; 1 Personal/Casual &bull; Max 4 Paid Half Days (&gt;10:30 AM IST)
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
            {isAdmin && (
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
                aria-label="Previous month"
                title="Previous Month"
              >
                <ChevronLeft size={14} />
              </button>
              <span
                className="tabular-numbers"
                style={{ padding: '0 0.55rem', fontSize: '0.82rem', fontWeight: 750, color: 'var(--text-main)' }}
              >
                {formattedMonthTitle}
              </span>
              <button
                type="button"
                onClick={() => handleMonthStep(1)}
                style={{ width: '30px', height: '30px', minHeight: '30px', minWidth: '30px', borderRadius: '8px' }}
                aria-label="Next month"
                title="Next Month"
              >
                <ChevronRight size={14} />
              </button>
            </div>

            {isAdmin && summaries.length > 0 && (
              <button
                type="button"
                onClick={handleExportCSV}
                style={{ minHeight: '36px', padding: '0.35rem 0.85rem', borderRadius: '10px', fontSize: '0.78rem' }}
                title="Export Month-Wise Report CSV"
              >
                <Download size={14} />
                <span>CSV</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setStartDate(todayIST);
                setEndDate(todayIST);
                setLeaveType('MEDICAL');
                setReason('');
                setFormError(null);
                setShowApplyModal(true);
              }}
              className="btn-accent"
              style={{ minHeight: '36px', padding: '0.35rem 0.95rem', borderRadius: '11px', fontSize: '0.8rem' }}
            >
              <Plus size={15} />
              <span>Apply for Leave</span>
            </button>
          </div>
        </div>

        {/* Monthly Working Days Breakdown (Total Days - Sundays = Working Days) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
            gap: '0.65rem',
            marginTop: '1rem',
          }}
        >
          <div style={{ background: 'var(--support-pill)', padding: '0.75rem 0.95rem', borderRadius: '14px', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.68rem', fontWeight: 750, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
              Days in Month
            </div>
            <div className="tabular-numbers" style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-main)', marginTop: '2px' }}>
              {monthInfo.total_days} Days
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Total calendar days</div>
          </div>

          <div style={{ background: 'var(--support-pill)', padding: '0.75rem 0.95rem', borderRadius: '14px', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.68rem', fontWeight: 750, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
              Sundays Subtracted
            </div>
            <div className="tabular-numbers" style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--accent-amber)', marginTop: '2px' }}>
              &minus; {monthInfo.sundays_count} Sundays
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Weekly offs excluded</div>
          </div>

          <div style={{ background: 'var(--support-pill)', padding: '0.75rem 0.95rem', borderRadius: '14px', border: '1px solid rgba(0, 240, 255, 0.28)' }}>
            <div style={{ fontSize: '0.68rem', fontWeight: 750, color: 'var(--accent-theme)', textTransform: 'uppercase' }}>
              Total Working Days
            </div>
            <div className="tabular-numbers" style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--accent-theme)', marginTop: '2px' }}>
              {monthInfo.working_days} Days
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
              {monthInfo.total_days} &minus; {monthInfo.sundays_count} Sundays
            </div>
          </div>

          <div style={{ background: 'var(--support-pill)', padding: '0.75rem 0.95rem', borderRadius: '14px', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.68rem', fontWeight: 750, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
              Monthly Paid Quota
            </div>
            <div className="tabular-numbers" style={{ fontSize: '0.96rem', fontWeight: 800, color: 'var(--text-main)', marginTop: '5px' }}>
              2 Medical &bull; 1 Personal
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '2px' }}>
              + Max 4 Paid Half Days (&gt;10:30 AM)
            </div>
          </div>
        </div>
      </section>

      {/* 2. Logged-in User's Personal Allowance & Late Comings Strip */}
      <section className="glass-panel" style={{ padding: '1.05rem 1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.4rem' }}>
          <h3 style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-main)' }}>
            My Leave &amp; Late Half-Day Balance ({formattedMonthTitle})
          </h3>
          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            Private to you &amp; Admin only
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: '0.75rem' }}>
          <div style={{ background: 'var(--support-pill)', padding: '0.8rem 0.95rem', borderRadius: '14px', border: '1px solid var(--border-subtle)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '0.72rem', fontWeight: 750, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
                Medical Leaves
              </span>
              <Stethoscope size={14} color="var(--accent-theme)" />
            </div>
            <div className="tabular-numbers" style={{ fontSize: '1.35rem', fontWeight: 800, color: mySummary.medical_excess > 0 ? 'var(--accent-red)' : 'var(--text-main)', marginTop: '3px' }}>
              {mySummary.medical_used} / {MEDICAL_LEAVE_ALLOWANCE}
            </div>
            <div style={{ fontSize: '0.72rem', color: mySummary.medical_excess > 0 ? 'var(--accent-red)' : 'var(--text-muted)' }}>
              {mySummary.medical_excess > 0
                ? `${mySummary.medical_excess} unpaid excess day(s)`
                : `${mySummary.medical_remaining} paid remaining`}
            </div>
          </div>

          <div style={{ background: 'var(--support-pill)', padding: '0.8rem 0.95rem', borderRadius: '14px', border: '1px solid var(--border-subtle)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '0.72rem', fontWeight: 750, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
                Personal / Casual
              </span>
              <UserCheck size={14} color="var(--accent-theme)" />
            </div>
            <div className="tabular-numbers" style={{ fontSize: '1.35rem', fontWeight: 800, color: mySummary.personal_excess > 0 ? 'var(--accent-red)' : 'var(--text-main)', marginTop: '3px' }}>
              {mySummary.personal_used} / {PERSONAL_LEAVE_ALLOWANCE}
            </div>
            <div style={{ fontSize: '0.72rem', color: mySummary.personal_excess > 0 ? 'var(--accent-red)' : 'var(--text-muted)' }}>
              {mySummary.personal_excess > 0
                ? `${mySummary.personal_excess} unpaid excess day(s)`
                : `${mySummary.personal_remaining} paid remaining`}
            </div>
          </div>

          <div style={{ background: 'var(--support-pill)', padding: '0.8rem 0.95rem', borderRadius: '14px', border: '1px solid var(--border-subtle)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '0.72rem', fontWeight: 750, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
                Late Half Days (&gt;10:30 AM)
              </span>
              <Clock size={14} color={mySummary.unpaid_half_days > 0 ? 'var(--accent-red)' : 'var(--accent-amber)'} />
            </div>
            <div className="tabular-numbers" style={{ fontSize: '1.35rem', fontWeight: 800, color: mySummary.unpaid_half_days > 0 ? 'var(--accent-red)' : mySummary.late_half_days > 0 ? 'var(--accent-amber)' : 'var(--accent-green)', marginTop: '3px' }}>
              {mySummary.late_half_days} / {PAID_HALF_DAY_ALLOWANCE}
            </div>
            <div style={{ fontSize: '0.72rem', color: mySummary.unpaid_half_days > 0 ? 'var(--accent-red)' : 'var(--text-muted)' }}>
              {mySummary.unpaid_half_days > 0
                ? `${mySummary.unpaid_half_days} unpaid half day(s) beyond 4`
                : `${mySummary.paid_half_days_remaining} paid half day(s) left`}
            </div>
          </div>

          <div style={{ background: 'var(--support-pill)', padding: '0.8rem 0.95rem', borderRadius: '14px', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 750, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
              Auto-Leaves (No Check-In)
            </div>
            <div className="tabular-numbers" style={{ fontSize: '1.35rem', fontWeight: 800, color: mySummary.auto_marked_leave_days > 0 ? 'var(--accent-red)' : 'var(--accent-green)', marginTop: '3px' }}>
              {mySummary.auto_marked_leave_days > 0 ? `${mySummary.auto_marked_leave_days} Day(s)` : '0 Days'}
            </div>
            <div style={{ fontSize: '0.72rem', color: mySummary.auto_marked_leave_days > 0 ? 'var(--accent-red)' : 'var(--accent-green)' }}>
              {mySummary.checked_in_all_workdays
                ? 'Checked in all work days'
                : mySummary.auto_marked_leave_days > 0
                ? 'Auto-marked leave (missed check-in)'
                : 'Covered by approved leave'}
            </div>
          </div>

          <div style={{ background: 'var(--support-pill)', padding: '0.8rem 0.95rem', borderRadius: '14px', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 750, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
              Pending &amp; Deductions
            </div>
            <div className="tabular-numbers" style={{ fontSize: '1.35rem', fontWeight: 800, color: mySummary.unpaid_deduction_days > 0 ? 'var(--accent-red)' : 'var(--accent-green)', marginTop: '3px' }}>
              {mySummary.unpaid_deduction_days}d Unpaid
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              {mySummary.pending_leave_days} pending leave day(s)
            </div>
          </div>
        </div>
      </section>

      {/* 3. ADMIN ONLY: Pending Leave Approval Queue */}
      {isAdmin && pendingApplications.length > 0 && (
        <section
          className="glass-panel"
          style={{
            padding: '1.05rem 1.25rem',
            border: '1.5px solid rgba(255, 165, 2, 0.35)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.8rem' }}>
            <AlertTriangle size={16} color="var(--accent-amber)" />
            <h3 style={{ fontSize: '0.96rem', fontWeight: 800, color: 'var(--text-main)' }}>
              Pending Leave Approvals ({pendingApplications.length})
            </h3>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 310px), 1fr))', gap: '0.75rem' }}>
            {pendingApplications.map((app) => (
              <div
                key={app.id}
                style={{
                  background: 'var(--support-pill)',
                  borderRadius: '15px',
                  padding: '0.9rem 1rem',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.6rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '0.9rem', color: 'var(--text-main)' }}>
                      {app.user_name || 'Employee'}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {app.user_role} {app.user_designation ? `· ${app.user_designation}` : ''}
                    </div>
                  </div>
                  <span
                    className={`pill-badge ${app.leave_type === 'MEDICAL' ? 'pill-badge-warning' : ''}`}
                    style={{ fontSize: '0.68rem' }}
                  >
                    {app.leave_type === 'MEDICAL' ? 'Medical' : 'Personal'} &bull; {app.days_count}d
                  </span>
                </div>

                <div className="tabular-numbers" style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--accent-theme)' }}>
                  {formatISTWorkDate(app.start_date)}
                  {app.end_date !== app.start_date ? ` → ${formatISTWorkDate(app.end_date)}` : ''}
                </div>

                <div style={{ fontSize: '0.8rem', color: 'var(--text-main)', lineHeight: 1.4 }}>
                  &ldquo;{app.reason}&rdquo;
                </div>

                <input
                  type="text"
                  placeholder="Optional admin note..."
                  value={reviewNotes[app.id] || ''}
                  onChange={(e) =>
                    setReviewNotes((prev) => ({ ...prev, [app.id]: e.target.value }))
                  }
                  style={{
                    width: '100%',
                    padding: '0.45rem 0.65rem',
                    borderRadius: '9px',
                    background: 'var(--bg-card)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-main)',
                    fontSize: '0.78rem',
                  }}
                />

                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    type="button"
                    disabled={processingId === app.id}
                    onClick={() => handleReviewLeave(app.id, 'APPROVED')}
                    style={{
                      flex: 1,
                      minHeight: '34px',
                      borderRadius: '10px',
                      background: 'rgba(46, 213, 115, 0.16)',
                      border: '1px solid rgba(46, 213, 115, 0.45)',
                      color: 'var(--accent-green)',
                      fontWeight: 750,
                      fontSize: '0.78rem',
                    }}
                  >
                    <CheckCircle2 size={14} />
                    <span>Approve</span>
                  </button>
                  <button
                    type="button"
                    disabled={processingId === app.id}
                    onClick={() => handleReviewLeave(app.id, 'REJECTED')}
                    style={{
                      flex: 1,
                      minHeight: '34px',
                      borderRadius: '10px',
                      background: 'rgba(255, 71, 87, 0.14)',
                      border: '1px solid rgba(255, 71, 87, 0.4)',
                      color: 'var(--accent-red)',
                      fontWeight: 750,
                      fontSize: '0.78rem',
                    }}
                  >
                    <XCircle size={14} />
                    <span>Reject</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 4. ADMIN ONLY: Month-Wise Report of All Employees */}
      {isAdmin && (
        <section className="glass-panel" style={{ padding: '1.1rem 1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Users size={16} color="var(--accent-theme)" />
              <h3 style={{ fontSize: '0.98rem', fontWeight: 800, color: 'var(--text-main)' }}>
                Month-Wise Report of All Employees ({formattedMonthTitle})
              </h3>
            </div>
            <span className="pill-badge tabular-numbers" style={{ fontSize: '0.72rem' }}>
              {monthInfo.working_days} Working Days ({monthInfo.total_days}d &minus; {monthInfo.sundays_count} Sun)
            </span>
          </div>

          {isLoading ? (
            <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              Loading monthly report...
            </div>
          ) : summaries.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              No employee records for {formattedMonthTitle}.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-dim)', textAlign: 'left', fontSize: '0.68rem', textTransform: 'uppercase' }}>
                    <th style={{ padding: '0.55rem' }}>Employee</th>
                    <th style={{ padding: '0.55rem' }}>Working Days</th>
                    <th style={{ padding: '0.55rem' }}>Check-Ins</th>
                    <th style={{ padding: '0.55rem' }}>Missed Workdays (Auto-Leave)</th>
                    <th style={{ padding: '0.55rem' }}>Medical (Max 2)</th>
                    <th style={{ padding: '0.55rem' }}>Personal (Max 1)</th>
                    <th style={{ padding: '0.55rem' }}>Late Half Days (&gt;10:30 AM, Max 4 Paid)</th>
                    <th style={{ padding: '0.55rem' }}>Pending</th>
                    <th style={{ padding: '0.55rem' }}>Unpaid Deductions</th>
                  </tr>
                </thead>
                <tbody>
                  {summaries.map((s) => (
                    <tr
                      key={s.user_id}
                      onClick={() => {
                        if (selectedUserId !== s.user_id) {
                          setIsLoading(true);
                          setSelectedUserId(s.user_id);
                        }
                      }}
                      style={{ borderBottom: '1px solid var(--border-subtle)', cursor: 'pointer' }}
                      title="Click to filter requests & late comings for this employee"
                    >
                      <td style={{ padding: '0.6rem 0.55rem' }}>
                        <div style={{ fontWeight: 750, color: 'var(--text-main)' }}>{s.user_name}</div>
                        <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                          {s.user_role} {s.user_designation ? `· ${s.user_designation}` : ''}
                        </div>
                      </td>
                      <td className="tabular-numbers" style={{ padding: '0.6rem 0.55rem', fontWeight: 700 }}>
                        {monthInfo.working_days}d
                      </td>
                      <td className="tabular-numbers" style={{ padding: '0.6rem 0.55rem', fontWeight: 700 }}>
                        {s.attendance_days}
                      </td>
                      <td className="tabular-numbers" style={{ padding: '0.6rem 0.55rem' }}>
                        {s.auto_marked_leave_days > 0 ? (
                          <div>
                            <span className="pill-badge pill-badge-urgent" style={{ fontSize: '0.68rem' }}>
                              {s.auto_marked_leave_days}d Auto-Leave
                            </span>
                            <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                              {s.auto_marked_leave_dates.slice(0, 3).join(', ')}
                              {s.auto_marked_leave_dates.length > 3 ? ` +${s.auto_marked_leave_dates.length - 3}` : ''}
                            </div>
                          </div>
                        ) : s.checked_in_all_workdays ? (
                          <span className="pill-badge pill-badge-success" style={{ fontSize: '0.68rem' }}>
                            All Checked In
                          </span>
                        ) : (
                          <span style={{ color: 'var(--accent-theme)', fontSize: '0.74rem', fontWeight: 650 }}>
                            0 (Approved Leave)
                          </span>
                        )}
                      </td>
                      <td className="tabular-numbers" style={{ padding: '0.6rem 0.55rem' }}>
                        <span style={{ fontWeight: 750, color: s.medical_excess > 0 ? 'var(--accent-red)' : 'var(--text-main)' }}>
                          {s.medical_used} / {MEDICAL_LEAVE_ALLOWANCE}
                        </span>
                        {s.medical_excess > 0 && (
                          <span className="pill-badge pill-badge-urgent" style={{ fontSize: '0.64rem', marginLeft: '5px' }}>
                            +{s.medical_excess} Unpaid
                          </span>
                        )}
                      </td>
                      <td className="tabular-numbers" style={{ padding: '0.6rem 0.55rem' }}>
                        <span style={{ fontWeight: 750, color: s.personal_excess > 0 ? 'var(--accent-red)' : 'var(--text-main)' }}>
                          {s.personal_used} / {PERSONAL_LEAVE_ALLOWANCE}
                        </span>
                        {s.personal_excess > 0 && (
                          <span className="pill-badge pill-badge-urgent" style={{ fontSize: '0.64rem', marginLeft: '5px' }}>
                            +{s.personal_excess} Unpaid
                          </span>
                        )}
                      </td>
                      <td className="tabular-numbers" style={{ padding: '0.6rem 0.55rem' }}>
                        <span
                          className={`pill-badge ${
                            s.unpaid_half_days > 0
                              ? 'pill-badge-urgent'
                              : s.late_half_days > 0
                              ? 'pill-badge-warning'
                              : ''
                          }`}
                          style={{ fontSize: '0.7rem' }}
                        >
                          {s.late_half_days} / {PAID_HALF_DAY_ALLOWANCE} Paid
                          {s.unpaid_half_days > 0 ? ` (+${s.unpaid_half_days} Unpaid)` : ''}
                        </span>
                      </td>
                      <td className="tabular-numbers" style={{ padding: '0.6rem 0.55rem' }}>
                        {s.pending_leave_days > 0 ? (
                          <span className="pill-badge pill-badge-warning" style={{ fontSize: '0.68rem' }}>
                            {s.pending_leave_days}d Pending
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-dim)' }}>0</span>
                        )}
                      </td>
                      <td className="tabular-numbers" style={{ padding: '0.6rem 0.55rem', fontWeight: 800, color: s.unpaid_deduction_days > 0 ? 'var(--accent-red)' : 'var(--accent-green)' }}>
                        {s.unpaid_deduction_days > 0 ? `${s.unpaid_deduction_days}d` : '0d'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* 5. Leave Applications List + Late Comings (>10:30 AM IST) Half-Day Log */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: '1rem' }}>
        {/* Leave Applications Log */}
        <section className="glass-panel" style={{ padding: '1.05rem 1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem', gap: '0.5rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <Calendar size={15} color="var(--accent-theme)" />
              <h3 style={{ fontSize: '0.94rem', fontWeight: 800, color: 'var(--text-main)' }}>
                {isAdmin ? 'Leave Applications' : 'My Leave Applications'} ({applications.length})
              </h3>
            </div>
            {isAdmin && selectedUserId !== 'ALL' && (
              <button
                type="button"
                onClick={() => {
                  setIsLoading(true);
                  setSelectedUserId('ALL');
                }}
                style={{ minHeight: '28px', padding: '0.2rem 0.6rem', fontSize: '0.72rem', borderRadius: '8px' }}
              >
                Show All
              </button>
            )}
          </div>

          {applications.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '1.5rem 0.75rem', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
              No leave applications in {formattedMonthTitle}.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {applications.map((app) => {
                const statusBadgeClass =
                  app.status === 'APPROVED'
                    ? 'pill-badge-success'
                    : app.status === 'REJECTED'
                    ? 'pill-badge-urgent'
                    : 'pill-badge-warning';

                return (
                  <div
                    key={app.id}
                    style={{
                      padding: '0.75rem 0.9rem',
                      borderRadius: '13px',
                      background: 'var(--support-pill)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.35rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        {isAdmin && (
                          <strong style={{ fontSize: '0.84rem', color: 'var(--text-main)' }}>
                            {app.user_name}
                          </strong>
                        )}
                        <span className="pill-badge" style={{ fontSize: '0.68rem' }}>
                          {app.leave_type === 'MEDICAL' ? 'Medical' : 'Personal'} &bull; {app.days_count}d
                        </span>
                        <span className={`pill-badge ${statusBadgeClass}`} style={{ fontSize: '0.68rem' }}>
                          {app.status}
                        </span>
                      </div>
                      {(app.status === 'PENDING' && app.user_id === currentUser.id) || isAdmin ? (
                        <button
                          type="button"
                          disabled={processingId === app.id}
                          onClick={() => handleDeleteLeave(app.id)}
                          title={app.status === 'PENDING' ? 'Cancel application' : 'Delete application'}
                          aria-label="Remove leave application"
                          style={{
                            minHeight: '26px',
                            minWidth: '26px',
                            padding: '0.15rem 0.35rem',
                            borderRadius: '7px',
                            color: 'var(--accent-red)',
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      ) : null}
                    </div>

                    <div className="tabular-numbers" style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--accent-theme)' }}>
                      {formatISTWorkDate(app.start_date)}
                      {app.end_date !== app.start_date ? ` → ${formatISTWorkDate(app.end_date)}` : ''}
                    </div>

                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {app.reason}
                    </div>

                    {app.review_note && (
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                        Admin note ({app.reviewer_name || 'Admin'}): {app.review_note}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Late Comings (>10:30 AM IST) Marked as Half Day */}
        <section className="glass-panel" style={{ padding: '1.05rem 1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.75rem' }}>
            <Clock size={15} color="var(--accent-amber)" />
            <h3 style={{ fontSize: '0.94rem', fontWeight: 800, color: 'var(--text-main)' }}>
              {isAdmin ? 'Late Comings — Half Days (>10:30 AM IST)' : 'My Late Comings — Half Days (>10:30 AM IST)'} ({lateComings.length})
            </h3>
          </div>

          {lateComings.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '1.5rem 0.75rem', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
              No late check-ins after 10:30 AM IST in {formattedMonthTitle}.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {lateComings.map((rec) => (
                <div
                  key={rec.id}
                  style={{
                    padding: '0.7rem 0.9rem',
                    borderRadius: '13px',
                    background: 'var(--support-pill)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      {isAdmin && (
                        <strong style={{ fontSize: '0.84rem', color: 'var(--text-main)' }}>
                          {rec.user_name}
                        </strong>
                      )}
                      <span className="tabular-numbers" style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-main)' }}>
                        {formatISTWorkDate(rec.work_date)}
                      </span>
                    </div>
                    <div className="tabular-numbers" style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      Checked in at <strong style={{ color: 'var(--accent-amber)' }}>{formatISTTime(rec.check_in_at)} IST</strong> &bull; {rec.checkin_work_mode}
                    </div>
                  </div>
                  <span className="pill-badge pill-badge-warning" style={{ fontSize: '0.68rem' }}>
                    Half Day (Late)
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* 5B. Auto-Marked Leaves (Working Days Without Check-In, Excluding Sundays) */}
      <section className="glass-panel" style={{ padding: '1.05rem 1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <AlertTriangle size={15} color={autoMarkedLeaves.length > 0 ? 'var(--accent-red)' : 'var(--accent-green)'} />
            <h3 style={{ fontSize: '0.94rem', fontWeight: 800, color: 'var(--text-main)' }}>
              {isAdmin ? 'Auto-Marked Leaves — Missed Workday Check-Ins' : 'My Auto-Marked Leaves — Missed Check-Ins'} ({autoMarkedLeaves.length})
            </h3>
          </div>
          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            Elapsed working days (excluding Sundays) with no check-in &amp; no approved leave
          </span>
        </div>

        {autoMarkedLeaves.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '1.15rem 0.75rem', color: 'var(--accent-green)', fontSize: '0.82rem', fontWeight: 650 }}>
            All elapsed working days in {formattedMonthTitle} (excluding Sundays) have a check-in or approved leave.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 290px), 1fr))', gap: '0.6rem' }}>
            {autoMarkedLeaves.map((item) => (
              <div
                key={`${item.user_id}-${item.work_date}`}
                style={{
                  padding: '0.75rem 0.9rem',
                  borderRadius: '13px',
                  background: 'var(--support-pill)',
                  border: '1px solid rgba(255, 71, 87, 0.35)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.6rem',
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                    {isAdmin && (
                      <strong style={{ fontSize: '0.84rem', color: 'var(--text-main)' }}>
                        {item.user_name}
                      </strong>
                    )}
                    <span className="tabular-numbers" style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-main)' }}>
                      {formatISTWorkDate(item.work_date)}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {item.reason}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <span className="pill-badge pill-badge-urgent" style={{ fontSize: '0.68rem' }}>
                    Auto-Marked Leave
                  </span>
                  {item.user_id === currentUser.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setStartDate(item.work_date);
                        setEndDate(item.work_date);
                        setLeaveType('MEDICAL');
                        setReason('');
                        setFormError(null);
                        setShowApplyModal(true);
                      }}
                      style={{ minHeight: '26px', padding: '0.15rem 0.55rem', fontSize: '0.7rem', borderRadius: '8px' }}
                      title="Apply for Medical/Personal leave for this date"
                    >
                      Apply Leave
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 6. Apply for Leave Modal */}
      {typeof document !== 'undefined' &&
        showApplyModal &&
        createPortal(
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget && !isSubmitting) setShowApplyModal(false);
            }}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(10, 12, 18, 0.68)',
              backdropFilter: 'blur(8px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 99999,
              padding: '1rem',
            }}
          >
            <div
              className="glass-panel modal-responsive"
              style={{
                width: '100%',
                maxWidth: '470px',
                padding: '1.6rem',
                background: 'var(--bg-card)',
                borderRadius: '24px',
                border: '1.5px solid var(--border-subtle)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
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
                    <CalendarOff size={18} />
                  </div>
                  <div>
                    <h3 style={{ fontSize: '1.02rem', fontWeight: 800, color: 'var(--text-main)' }}>
                      Apply for Leave
                    </h3>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      Sundays are automatically excluded from leave days
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setShowApplyModal(false)}
                  aria-label="Close leave modal"
                  style={{ minHeight: '32px', minWidth: '32px', padding: 0, borderRadius: '10px', color: 'var(--text-muted)' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleApplyLeave} style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.4rem', display: 'block' }}>
                    Leave Type *
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.55rem' }}>
                    <button
                      type="button"
                      onClick={() => setLeaveType('MEDICAL')}
                      style={{
                        minHeight: '42px',
                        borderRadius: '12px',
                        fontWeight: 700,
                        fontSize: '0.82rem',
                        background: leaveType === 'MEDICAL' ? 'var(--theme-chip-bg)' : 'var(--support-pill)',
                        border: leaveType === 'MEDICAL' ? '2px solid var(--accent-theme)' : '1px solid var(--border-subtle)',
                        color: leaveType === 'MEDICAL' ? 'var(--accent-theme)' : 'var(--text-muted)',
                      }}
                    >
                      <Stethoscope size={15} />
                      <span>Medical (2/mo)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLeaveType('PERSONAL')}
                      style={{
                        minHeight: '42px',
                        borderRadius: '12px',
                        fontWeight: 700,
                        fontSize: '0.82rem',
                        background: leaveType === 'PERSONAL' ? 'var(--theme-chip-bg)' : 'var(--support-pill)',
                        border: leaveType === 'PERSONAL' ? '2px solid var(--accent-theme)' : '1px solid var(--border-subtle)',
                        color: leaveType === 'PERSONAL' ? 'var(--accent-theme)' : 'var(--text-muted)',
                      }}
                    >
                      <UserCheck size={15} />
                      <span>Personal / Casual (1/mo)</span>
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
                  <div>
                    <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.3rem', display: 'block' }}>
                      Start Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={startDate}
                      onChange={(e) => {
                        setStartDate(e.target.value);
                        if (e.target.value > endDate) setEndDate(e.target.value);
                      }}
                      className="tabular-numbers"
                      style={{
                        width: '100%',
                        padding: '0.55rem 0.75rem',
                        borderRadius: '11px',
                        background: 'var(--support-pill)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--text-main)',
                        fontSize: '0.84rem',
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.3rem', display: 'block' }}>
                      End Date *
                    </label>
                    <input
                      type="date"
                      required
                      min={startDate}
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="tabular-numbers"
                      style={{
                        width: '100%',
                        padding: '0.55rem 0.75rem',
                        borderRadius: '11px',
                        background: 'var(--support-pill)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--text-main)',
                        fontSize: '0.84rem',
                      }}
                    />
                  </div>
                </div>

                <div
                  className="tabular-numbers"
                  style={{
                    padding: '0.55rem 0.8rem',
                    borderRadius: '11px',
                    background: 'var(--support-pill)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: '0.76rem',
                    color: previewWorkingDays === 0 ? 'var(--accent-red)' : 'var(--text-muted)',
                  }}
                >
                  Working days counted (excluding Sundays):{' '}
                  <strong style={{ color: 'var(--text-main)' }}>{previewWorkingDays} day(s)</strong>
                  {leaveType === 'MEDICAL' &&
                    mySummary.medical_used + previewWorkingDays > MEDICAL_LEAVE_ALLOWANCE && (
                      <div style={{ color: 'var(--accent-amber)', marginTop: '2px', fontWeight: 650 }}>
                        Note: Exceeds 2/month Medical paid limit — extra day(s) will count as Unpaid.
                      </div>
                    )}
                  {leaveType === 'PERSONAL' &&
                    mySummary.personal_used + previewWorkingDays > PERSONAL_LEAVE_ALLOWANCE && (
                      <div style={{ color: 'var(--accent-amber)', marginTop: '2px', fontWeight: 650 }}>
                        Note: Exceeds 1/month Personal paid limit — extra day(s) will count as Unpaid.
                      </div>
                    )}
                </div>

                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.3rem', display: 'block' }}>
                    Reason *
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Enter reason for leave request..."
                    style={{
                      width: '100%',
                      padding: '0.6rem 0.8rem',
                      borderRadius: '12px',
                      background: 'var(--support-pill)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-main)',
                      fontSize: '0.84rem',
                      resize: 'vertical',
                    }}
                  />
                </div>

                {formError && (
                  <div style={{ fontSize: '0.78rem', color: 'var(--accent-red)', fontWeight: 650 }}>
                    {formError}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setShowApplyModal(false)}
                    style={{ padding: '0.5rem 1rem', borderRadius: '12px' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || previewWorkingDays === 0}
                    className="btn-accent"
                    style={{ padding: '0.5rem 1.2rem', borderRadius: '12px' }}
                  >
                    {isSubmitting ? 'Submitting...' : 'Submit Leave Request'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
