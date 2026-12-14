'use client';

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AttendanceRecord, OfficeLocationConfig, User, WorkMode } from '@/types';
import {
  calculateHaversineDistanceMeters,
  formatDuration,
  formatISTTime,
  formatISTWorkDate,
  GEOFENCE_THRESHOLD_METERS,
  getISTDateString,
  IST_TIMEZONE,
  parseISTDateAndTimeToISO,
} from '@/lib/attendance-utils';
import { AttendanceReportPanel } from './AttendanceReportPanel';
import { playSound } from '@/lib/sound';
import {
  MapPin,
  LogIn,
  LogOut,
  Building2,
  Home,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Lock,
  Navigation,
  X,
  Loader2,
  Calendar,
} from 'lucide-react';

interface AttendancePOSWidgetProps {
  currentUser: User;
  todayRecord: AttendanceRecord | null;
  unclosedPriorRecord: AttendanceRecord | null;
  officeConfig: OfficeLocationConfig | null;
  soundEnabled?: boolean;
  onRefresh: () => Promise<void>;
  showErrorToast: (msg: string) => void;
}

function requestCurrentGPS(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('GPS geolocation is not supported in this browser.'));
      return;
    }

    const handleFailure = (err: GeolocationPositionError, allowLowAccuracyFallback: boolean) => {
      if (err.code === err.PERMISSION_DENIED) {
        reject(
          new Error(
            'Location permission is required. Please allow browser location access and click again.'
          )
        );
        return;
      }

      if (allowLowAccuracyFallback) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            resolve({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
            });
          },
          (fallbackErr) => handleFailure(fallbackErr, false),
          {
            enableHighAccuracy: false,
            timeout: 10000,
            maximumAge: 0,
          }
        );
        return;
      }

      if (err.code === err.POSITION_UNAVAILABLE) {
        reject(
          new Error(
            'GPS location is currently unavailable. Please enable location services and retry.'
          )
        );
      } else if (err.code === err.TIMEOUT) {
        reject(
          new Error(
            'Location request timed out. Please allow location access and try again.'
          )
        );
      } else {
        reject(new Error('Unable to acquire GPS location. Please allow location access.'));
      }
    };

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      (err) => handleFailure(err, true),
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  });
}

function getDefaultPriorCheckoutTime(record: AttendanceRecord): string {
  const candidate = parseISTDateAndTimeToISO(record.work_date, '18:30');
  if (candidate) {
    const candidateMs = new Date(candidate).getTime();
    const checkInMs = new Date(record.check_in_at).getTime();
    if (candidateMs > checkInMs && candidateMs <= Date.now()) {
      return '18:30';
    }
  }
  return '23:59';
}

export function AttendancePOSWidget({
  currentUser,
  todayRecord,
  unclosedPriorRecord,
  officeConfig,
  soundEnabled = true,
  onRefresh,
  showErrorToast,
}: AttendancePOSWidgetProps) {
  const [workMode, setWorkMode] = useState<WorkMode>('OFFICE');
  const [isLocating, setIsLocating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  // My Monthly Attendance History modal
  const [showMyHistoryModal, setShowMyHistoryModal] = useState(false);

  // Close unclosed prior shift modal state
  const [closePriorModalRecord, setClosePriorModalRecord] = useState<AttendanceRecord | null>(null);
  const [priorCheckoutTime, setPriorCheckoutTime] = useState('18:30');
  const [priorNote, setPriorNote] = useState('');
  const [priorError, setPriorError] = useState<string | null>(null);

  // Outside Office Geofence check-in modal state (>500m from office when mode=OFFICE)
  const [outsideGeofenceModal, setOutsideGeofenceModal] = useState<{
    lat: number;
    lng: number;
    distanceMeters: number;
    officeLabel: string;
    thresholdMeters: number;
  } | null>(null);
  const [outsideGeofenceReason, setOutsideGeofenceReason] = useState('');
  const [outsideGeofenceError, setOutsideGeofenceError] = useState<string | null>(null);

  // Location mismatch check-out modal state (>500m from check-in)
  const [mismatchModal, setMismatchModal] = useState<{
    lat: number;
    lng: number;
    distanceMeters: number;
  } | null>(null);
  const [mismatchWorkMode, setMismatchWorkMode] = useState<WorkMode | null>(null);
  const [mismatchReason, setMismatchReason] = useState('');
  const [mismatchError, setMismatchError] = useState<string | null>(null);

  useEffect(() => {
    const interval = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isSubmitting) return;
      if (mismatchModal) setMismatchModal(null);
      else if (outsideGeofenceModal) setOutsideGeofenceModal(null);
      else if (closePriorModalRecord) setClosePriorModalRecord(null);
      else if (showMyHistoryModal) setShowMyHistoryModal(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mismatchModal, outsideGeofenceModal, closePriorModalRecord, showMyHistoryModal, isSubmitting]);

  const nowDate = new Date(nowTick);
  const istTodayLabel = formatISTWorkDate(getISTDateString(nowDate));
  const istClockLabel = nowDate.toLocaleTimeString('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  const openClosePriorModal = (record: AttendanceRecord) => {
    setPriorCheckoutTime(getDefaultPriorCheckoutTime(record));
    setPriorNote('');
    setPriorError(null);
    setClosePriorModalRecord(record);
  };

  const submitCheckIn = async (payload: {
    lat: number;
    lng: number;
    work_mode: WorkMode;
    outside_geofence_reason?: string;
  }) => {
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/attendance/check-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.unclosedRecord) {
          setOutsideGeofenceModal(null);
          openClosePriorModal(data.unclosedRecord as AttendanceRecord);
          await onRefresh();
          return;
        }
        if (data.requiresOutsideGeofenceModal) {
          setOutsideGeofenceReason('');
          setOutsideGeofenceError(null);
          setOutsideGeofenceModal({
            lat: payload.lat,
            lng: payload.lng,
            distanceMeters: data.distanceFromOffice || 501,
            officeLabel: data.officeLabel || officeConfig?.label || 'Main Office',
            thresholdMeters: data.threshold || GEOFENCE_THRESHOLD_METERS,
          });
          return;
        }
        setOutsideGeofenceModal(null);
        setGpsError(data.error || 'Failed to check in.');
        showErrorToast(data.error || 'Failed to check in.');
        await onRefresh();
        return;
      }

      setOutsideGeofenceModal(null);
      setHistoryRefreshKey((k) => k + 1);
      playSound.pop(soundEnabled);
      await onRefresh();
    } catch {
      const msg = 'Network error while checking in. Please try again.';
      setGpsError(msg);
      setOutsideGeofenceError(msg);
      showErrorToast(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCheckInClick = async () => {
    if (isLocating || isSubmitting) return;
    setGpsError(null);

    // Missed previous checkout rule: force closing unclosed prior shift first
    if (unclosedPriorRecord) {
      openClosePriorModal(unclosedPriorRecord);
      return;
    }

    setIsLocating(true);
    try {
      const coords = await requestCurrentGPS();
      setIsLocating(false);

      if (workMode === 'OFFICE' && officeConfig) {
        const threshold = officeConfig.radius_m || GEOFENCE_THRESHOLD_METERS;
        const distance = calculateHaversineDistanceMeters(
          coords.lat,
          coords.lng,
          officeConfig.lat,
          officeConfig.lng
        );
        if (distance > threshold) {
          setOutsideGeofenceReason('');
          setOutsideGeofenceError(null);
          setOutsideGeofenceModal({
            lat: coords.lat,
            lng: coords.lng,
            distanceMeters: distance,
            officeLabel: officeConfig.label || 'Main Office',
            thresholdMeters: threshold,
          });
          return;
        }
      }

      await submitCheckIn({
        lat: coords.lat,
        lng: coords.lng,
        work_mode: workMode,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Location permission is required.';
      setGpsError(msg);
      showErrorToast(msg);
    } finally {
      setIsLocating(false);
    }
  };

  const handleConfirmOutsideGeofenceCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!outsideGeofenceModal || isSubmitting) return;

    if (!outsideGeofenceReason.trim()) {
      setOutsideGeofenceError('Please enter why you are outside the office geofence.');
      return;
    }

    setOutsideGeofenceError(null);
    await submitCheckIn({
      lat: outsideGeofenceModal.lat,
      lng: outsideGeofenceModal.lng,
      work_mode: 'OFFICE',
      outside_geofence_reason: outsideGeofenceReason.trim(),
    });
  };

  const handleCheckOutClick = async () => {
    if (!todayRecord || isLocating || isSubmitting) return;
    setGpsError(null);
    setIsLocating(true);

    try {
      const coords = await requestCurrentGPS();
      setIsLocating(false);

      const distanceFromCheckin = calculateHaversineDistanceMeters(
        todayRecord.checkin_lat,
        todayRecord.checkin_lng,
        coords.lat,
        coords.lng
      );

      if (distanceFromCheckin > GEOFENCE_THRESHOLD_METERS) {
        setMismatchWorkMode(null);
        setMismatchReason('');
        setMismatchError(null);
        setMismatchModal({
          lat: coords.lat,
          lng: coords.lng,
          distanceMeters: distanceFromCheckin,
        });
        return;
      }

      await submitCheckOut({
        lat: coords.lat,
        lng: coords.lng,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Location permission is required.';
      setGpsError(msg);
      showErrorToast(msg);
    } finally {
      setIsLocating(false);
    }
  };

  const submitCheckOut = async (payload: {
    lat: number;
    lng: number;
    checkout_work_mode?: WorkMode;
    location_mismatch_reason?: string;
  }) => {
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/attendance/check-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.requiresMismatchModal) {
          setMismatchWorkMode(null);
          setMismatchReason('');
          setMismatchError(data.error || 'Location mismatch details required.');
          setMismatchModal({
            lat: payload.lat,
            lng: payload.lng,
            distanceMeters: data.distanceFromCheckin || 501,
          });
          return;
        }
        setMismatchModal(null);
        setGpsError(data.error || 'Failed to check out.');
        showErrorToast(data.error || 'Failed to check out.');
        await onRefresh();
        return;
      }

      setMismatchModal(null);
      setHistoryRefreshKey((k) => k + 1);
      playSound.unblock(soundEnabled);
      await onRefresh();
    } catch {
      const msg = 'Network error while checking out. Please try again.';
      setGpsError(msg);
      setMismatchError(msg);
      showErrorToast(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmMismatchCheckOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mismatchModal || isSubmitting) return;

    if (!mismatchWorkMode) {
      setMismatchError('Please select whether you are working from Office or WFH.');
      return;
    }
    if (!mismatchReason.trim()) {
      setMismatchError('Please enter the reason for checking out from a different location.');
      return;
    }

    setMismatchError(null);
    await submitCheckOut({
      lat: mismatchModal.lat,
      lng: mismatchModal.lng,
      checkout_work_mode: mismatchWorkMode,
      location_mismatch_reason: mismatchReason.trim(),
    });
  };

  const handleClosePriorShift = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetRecord = closePriorModalRecord || unclosedPriorRecord;
    if (!targetRecord || isSubmitting) return;

    if (!priorCheckoutTime) {
      setPriorError('Please enter your check-out time from that shift.');
      return;
    }
    if (!priorNote.trim()) {
      setPriorError('Please enter a mandatory note/reason for missing check-out.');
      return;
    }

    setPriorError(null);
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/attendance/close-previous', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          record_id: targetRecord.id,
          checkout_time: priorCheckoutTime,
          note: priorNote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPriorError(data.error || 'Unable to close previous shift.');
        showErrorToast(data.error || 'Unable to close previous shift.');
        return;
      }

      setPriorNote('');
      setClosePriorModalRecord(null);
      setHistoryRefreshKey((k) => k + 1);
      playSound.pop(soundEnabled);
      await onRefresh();
    } catch {
      const msg = 'Network error while closing previous shift.';
      setPriorError(msg);
      showErrorToast(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const liveElapsedMinutes =
    todayRecord && !todayRecord.check_out_at
      ? Math.max(0, Math.round((nowTick - new Date(todayRecord.check_in_at).getTime()) / 60000))
      : null;

  const myHistoryButton = (
    <button
      type="button"
      onClick={() => setShowMyHistoryModal(true)}
      style={{
        minHeight: '38px',
        padding: '0.35rem 0.85rem',
        borderRadius: '11px',
        fontSize: '0.78rem',
        fontWeight: 700,
        background: 'var(--support-pill)',
        color: 'var(--text-main)',
      }}
      title="View my monthly attendance history"
    >
      <Calendar size={14} color="var(--accent-theme)" />
      <span>My History</span>
    </button>
  );

  return (
    <>
      <section
        className="glass-panel"
        style={{
          padding: '0.85rem 1.35rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.65rem',
          border: unclosedPriorRecord
            ? '1.5px solid rgba(255, 165, 2, 0.55)'
            : '1.5px solid var(--border-subtle)',
          background: unclosedPriorRecord
            ? 'linear-gradient(135deg, rgba(255, 165, 2, 0.08) 0%, var(--bg-card) 100%)'
            : 'var(--bg-card)',
        }}
      >
        {!todayRecord ? (
          /* READY TO CHECK IN (OR LOCKED BY UNCLOSED PRIOR SHIFT) */
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
              <div
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '12px',
                  background: unclosedPriorRecord ? 'rgba(255, 165, 2, 0.16)' : 'var(--theme-chip-bg)',
                  color: unclosedPriorRecord ? 'var(--accent-amber)' : 'var(--accent-theme)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {unclosedPriorRecord ? <Lock size={18} /> : <MapPin size={18} />}
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--text-main)' }}>
                    Attendance POS
                  </span>
                  <span className="pill-badge tabular-numbers" style={{ fontSize: '0.7rem', padding: '0.15rem 0.55rem' }}>
                    <Clock size={11} />
                    {istTodayLabel} &bull; {istClockLabel} IST
                  </span>
                  {unclosedPriorRecord && (
                    <button
                      type="button"
                      onClick={() => openClosePriorModal(unclosedPriorRecord)}
                      className="pill-badge pill-badge-warning"
                      style={{
                        fontSize: '0.7rem',
                        padding: '0.15rem 0.6rem',
                        minHeight: '24px',
                        boxShadow: 'none',
                      }}
                    >
                      <AlertTriangle size={11} />
                      <span>Missed Check-Out ({formatISTWorkDate(unclosedPriorRecord.work_date)})</span>
                    </button>
                  )}
                </div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                  {unclosedPriorRecord
                    ? `You forgot to check out on ${formatISTWorkDate(unclosedPriorRecord.work_date)}. Click Check In to close that shift first.`
                    : officeConfig
                    ? `Office geofence active (${officeConfig.label} · ${officeConfig.radius_m || 500}m). GPS permission required.`
                    : 'Select Office or WFH and check in with your current GPS location.'}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
              {/* Office / WFH Toggle */}
              <div
                style={{
                  display: 'flex',
                  background: 'var(--support-pill)',
                  padding: '3px',
                  borderRadius: '12px',
                  border: '1px solid var(--border-subtle)',
                  gap: '2px',
                }}
              >
                <button
                  type="button"
                  onClick={() => setWorkMode('OFFICE')}
                  style={{
                    minHeight: '34px',
                    padding: '0.25rem 0.75rem',
                    borderRadius: '9px',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    background: workMode === 'OFFICE' ? 'var(--bg-card)' : 'transparent',
                    color: workMode === 'OFFICE' ? 'var(--accent-theme)' : 'var(--text-muted)',
                    border: workMode === 'OFFICE' ? '1px solid var(--border-active)' : '1px solid transparent',
                    boxShadow: workMode === 'OFFICE' ? '0 2px 6px var(--clay-drop-shadow-soft)' : 'none',
                  }}
                >
                  <Building2 size={14} />
                  <span>Office</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWorkMode('WFH')}
                  style={{
                    minHeight: '34px',
                    padding: '0.25rem 0.75rem',
                    borderRadius: '9px',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    background: workMode === 'WFH' ? 'var(--bg-card)' : 'transparent',
                    color: workMode === 'WFH' ? 'var(--accent-theme)' : 'var(--text-muted)',
                    border: workMode === 'WFH' ? '1px solid var(--border-active)' : '1px solid transparent',
                    boxShadow: workMode === 'WFH' ? '0 2px 6px var(--clay-drop-shadow-soft)' : 'none',
                  }}
                >
                  <Home size={14} />
                  <span>WFH</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleCheckInClick}
                disabled={isLocating || isSubmitting}
                className="btn-accent"
                style={{ padding: '0.45rem 1.05rem', borderRadius: '12px', fontSize: '0.82rem', minHeight: '38px' }}
              >
                {isLocating ? (
                  <>
                    <Navigation size={15} />
                    <span>Requesting GPS...</span>
                  </>
                ) : isSubmitting ? (
                  <>
                    <Loader2 size={15} />
                    <span>Checking In...</span>
                  </>
                ) : (
                  <>
                    <LogIn size={15} />
                    <span>Check In ({workMode === 'OFFICE' ? 'Office' : 'WFH'})</span>
                  </>
                )}
              </button>

              {myHistoryButton}
            </div>
          </div>
        ) : !todayRecord.check_out_at ? (
          /* ACTIVE SHIFT (CHECKED IN, NOT YET CHECKED OUT) */
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
              <div
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '12px',
                  background: 'rgba(46, 213, 115, 0.14)',
                  color: 'var(--accent-green)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <CheckCircle2 size={18} />
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--accent-green)', boxShadow: '0 0 8px var(--accent-green)' }} />
                  <span style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--text-main)' }}>
                    Active Shift
                  </span>
                  <span className="pill-badge pill-badge-success tabular-numbers" style={{ fontSize: '0.72rem', padding: '0.15rem 0.55rem' }}>
                    In: {formatISTTime(todayRecord.check_in_at)} IST
                  </span>
                  <span className="pill-badge" style={{ fontSize: '0.72rem', padding: '0.15rem 0.55rem' }}>
                    {todayRecord.checkin_work_mode === 'OFFICE' ? <Building2 size={11} /> : <Home size={11} />}
                    {todayRecord.checkin_work_mode}
                  </span>
                  {liveElapsedMinutes !== null && (
                    <span className="pill-badge tabular-numbers" style={{ fontSize: '0.72rem', padding: '0.15rem 0.55rem' }}>
                      Elapsed: {formatDuration(liveElapsedMinutes)}
                    </span>
                  )}
                  {todayRecord.checkin_outside_office_geofence && (
                    <span className="pill-badge pill-badge-warning" style={{ fontSize: '0.72rem', padding: '0.15rem 0.55rem' }}>
                      <AlertTriangle size={11} />
                      Outside Office Geofence
                    </span>
                  )}
                  {todayRecord.is_half_day && (
                    <span className="pill-badge pill-badge-warning" style={{ fontSize: '0.72rem', padding: '0.15rem 0.55rem' }}>
                      <Clock size={11} />
                      Half Day (&gt;10:30 AM)
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                  {istTodayLabel} &bull; Check-out requires GPS verification (&gt;500m difference prompts for reason &amp; mode).
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleCheckOutClick}
                disabled={isLocating || isSubmitting}
                style={{
                  padding: '0.45rem 1.05rem',
                  borderRadius: '12px',
                  fontSize: '0.82rem',
                  minHeight: '38px',
                  background: 'rgba(255, 71, 87, 0.14)',
                  border: '1.5px solid rgba(255, 71, 87, 0.45)',
                  color: 'var(--accent-red)',
                  fontWeight: 750,
                }}
              >
                {isLocating ? (
                  <>
                    <Navigation size={15} />
                    <span>Verifying GPS...</span>
                  </>
                ) : isSubmitting ? (
                  <>
                    <Loader2 size={15} />
                    <span>Checking Out...</span>
                  </>
                ) : (
                  <>
                    <LogOut size={15} />
                    <span>Check Out</span>
                  </>
                )}
              </button>

              {myHistoryButton}
            </div>
          </div>
        ) : (
          /* SHIFT COMPLETED FOR TODAY (1 SHIFT PER DAY ENFORCED) */
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
              <div
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '12px',
                  background: 'var(--support-pill)',
                  color: 'var(--accent-green)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <CheckCircle2 size={18} />
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--text-main)' }}>
                    Shift Completed for Today
                  </span>
                  <span className="pill-badge pill-badge-success tabular-numbers" style={{ fontSize: '0.72rem', padding: '0.15rem 0.55rem' }}>
                    {formatISTTime(todayRecord.check_in_at)} &ndash; {formatISTTime(todayRecord.check_out_at)} IST ({formatDuration(todayRecord.duration_minutes)})
                  </span>
                  <span className="pill-badge" style={{ fontSize: '0.72rem', padding: '0.15rem 0.55rem' }}>
                    {todayRecord.checkin_work_mode}
                    {todayRecord.checkout_work_mode && todayRecord.checkout_work_mode !== todayRecord.checkin_work_mode
                      ? ` → ${todayRecord.checkout_work_mode}`
                      : ''}
                  </span>
                  {todayRecord.checkin_outside_office_geofence && (
                    <span className="pill-badge pill-badge-warning" style={{ fontSize: '0.72rem', padding: '0.15rem 0.55rem' }}>
                      Outside Office Geofence
                    </span>
                  )}
                  {todayRecord.is_location_mismatch && (
                    <span className="pill-badge pill-badge-urgent" style={{ fontSize: '0.72rem', padding: '0.15rem 0.55rem' }}>
                      Location Mismatch
                    </span>
                  )}
                  {todayRecord.is_half_day && (
                    <span className="pill-badge pill-badge-warning" style={{ fontSize: '0.72rem', padding: '0.15rem 0.55rem' }}>
                      Half Day (&gt;10:30 AM)
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                  {istTodayLabel} &bull; 1 shift per day logged.
                </div>
              </div>
            </div>

            {myHistoryButton}
          </div>
        )}

        {/* GPS Blocked / Error Alert */}
        {gpsError && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.65rem',
              padding: '0.55rem 0.85rem',
              borderRadius: '12px',
              background: 'rgba(255, 71, 87, 0.12)',
              border: '1px solid rgba(255, 71, 87, 0.35)',
              color: 'var(--accent-red)',
              fontSize: '0.78rem',
              fontWeight: 650,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <AlertTriangle size={15} style={{ flexShrink: 0 }} />
              <span>{gpsError}</span>
            </div>
            <button
              type="button"
              onClick={() => setGpsError(null)}
              className="btn-unstyled"
              style={{ background: 'transparent', border: 'none', color: 'inherit', minHeight: 'auto', boxShadow: 'none' }}
            >
              <X size={14} />
            </button>
          </div>
        )}
      </section>

      {/* MODAL 1: Close Unclosed Prior Shift */}
      {typeof document !== 'undefined' &&
        closePriorModalRecord &&
        createPortal(
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget && !isSubmitting) setClosePriorModalRecord(null);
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
                padding: '1.65rem',
                background: 'var(--bg-card)',
                borderRadius: '24px',
                border: '1.5px solid rgba(255, 165, 2, 0.5)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '12px',
                      background: 'rgba(255, 165, 2, 0.16)',
                      color: 'var(--accent-amber)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Lock size={18} />
                  </div>
                  <div>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-main)' }}>
                      Close Missed Check-Out First
                    </h3>
                    <div style={{ fontSize: '0.75rem', color: 'var(--accent-amber)', fontWeight: 700 }}>
                      {formatISTWorkDate(closePriorModalRecord.work_date)} &bull; In at {formatISTTime(closePriorModalRecord.check_in_at)} IST
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setClosePriorModalRecord(null)}
                  style={{ minHeight: '32px', minWidth: '32px', padding: 0, borderRadius: '10px', color: 'var(--text-muted)' }}
                >
                  <X size={16} />
                </button>
              </div>

              <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginBottom: '1rem', lineHeight: 1.45 }}>
                You forgot to check out on <strong>{formatISTWorkDate(closePriorModalRecord.work_date)}</strong> ({closePriorModalRecord.checkin_work_mode}). Enter your check-out time and a mandatory note to unlock today&rsquo;s Check-In.
              </p>

              <form onSubmit={handleClosePriorShift} style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
                <div>
                  <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.35rem', display: 'block' }}>
                    Check-Out Time ({closePriorModalRecord.work_date} IST) *
                  </label>
                  <input
                    type="time"
                    required
                    value={priorCheckoutTime}
                    onChange={(e) => setPriorCheckoutTime(e.target.value)}
                    className="tabular-numbers"
                    style={{
                      width: '100%',
                      padding: '0.6rem 0.85rem',
                      borderRadius: '12px',
                      background: 'var(--support-pill)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-main)',
                      fontSize: '0.88rem',
                    }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.35rem', display: 'block' }}>
                    Mandatory Reason / Note *
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={priorNote}
                    onChange={(e) => setPriorNote(e.target.value)}
                    placeholder="e.g., Forgot to check out before leaving office at 6:30 PM..."
                    style={{
                      width: '100%',
                      padding: '0.65rem 0.85rem',
                      borderRadius: '12px',
                      background: 'var(--support-pill)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-main)',
                      fontSize: '0.85rem',
                      resize: 'vertical',
                    }}
                  />
                </div>

                {priorError && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--accent-red)', fontWeight: 650 }}>
                    {priorError}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setClosePriorModalRecord(null)}
                    style={{ padding: '0.5rem 1rem', borderRadius: '12px' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="btn-accent"
                    style={{ padding: '0.5rem 1.2rem', borderRadius: '12px' }}
                  >
                    {isSubmitting ? 'Closing Shift...' : 'Close Previous Shift'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL 2: Outside Office Geofence Check-In Reason (>500m from office while selecting Office) */}
      {typeof document !== 'undefined' &&
        outsideGeofenceModal &&
        createPortal(
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget && !isSubmitting) setOutsideGeofenceModal(null);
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
                padding: '1.65rem',
                background: 'var(--bg-card)',
                borderRadius: '24px',
                border: '1.5px solid rgba(255, 165, 2, 0.5)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '12px',
                      background: 'rgba(255, 165, 2, 0.16)',
                      color: 'var(--accent-amber)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <AlertTriangle size={18} />
                  </div>
                  <div>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-main)' }}>
                      Outside Office Geofence
                    </h3>
                    <div style={{ fontSize: '0.75rem', color: 'var(--accent-amber)', fontWeight: 700 }} className="tabular-numbers">
                      {outsideGeofenceModal.distanceMeters.toLocaleString()}m away from {outsideGeofenceModal.officeLabel} (&gt;{outsideGeofenceModal.thresholdMeters}m)
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setOutsideGeofenceModal(null)}
                  style={{ minHeight: '32px', minWidth: '32px', padding: 0, borderRadius: '10px', color: 'var(--text-muted)' }}
                >
                  <X size={16} />
                </button>
              </div>

              <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginBottom: '1rem', lineHeight: 1.45 }}>
                You selected <strong>Office</strong> while outside the {outsideGeofenceModal.thresholdMeters}m office geofence. Your check-in will still go through and be flagged as <strong>Outside Office Geofence</strong> in the monthly report. Please enter your reason below.
              </p>

              <form onSubmit={handleConfirmOutsideGeofenceCheckIn} style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
                <div>
                  <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.35rem', display: 'block' }}>
                    Reason for checking in as Office outside the geofence *
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={outsideGeofenceReason}
                    onChange={(e) => setOutsideGeofenceReason(e.target.value)}
                    placeholder="e.g., On-site client shoot / GPS drift near office building..."
                    style={{
                      width: '100%',
                      padding: '0.65rem 0.85rem',
                      borderRadius: '12px',
                      background: 'var(--support-pill)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-main)',
                      fontSize: '0.85rem',
                      resize: 'vertical',
                    }}
                  />
                </div>

                {outsideGeofenceError && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--accent-red)', fontWeight: 650 }}>
                    {outsideGeofenceError}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setOutsideGeofenceModal(null)}
                    style={{ padding: '0.5rem 1rem', borderRadius: '12px' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="btn-accent"
                    style={{ padding: '0.5rem 1.2rem', borderRadius: '12px' }}
                  >
                    {isSubmitting ? 'Checking In...' : 'Confirm Check-In'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL 3: Location Mismatch Check-Out (>500m from check-in) */}
      {typeof document !== 'undefined' &&
        mismatchModal &&
        createPortal(
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget && !isSubmitting) setMismatchModal(null);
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
                padding: '1.65rem',
                background: 'var(--bg-card)',
                borderRadius: '24px',
                border: '1.5px solid rgba(255, 165, 2, 0.45)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '12px',
                      background: 'rgba(255, 165, 2, 0.16)',
                      color: 'var(--accent-amber)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <MapPin size={18} />
                  </div>
                  <div>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-main)' }}>
                      Location Changed at Check-Out
                    </h3>
                    <div style={{ fontSize: '0.75rem', color: 'var(--accent-amber)', fontWeight: 700 }} className="tabular-numbers">
                      {mismatchModal.distanceMeters.toLocaleString()}m away from your check-in location (&gt;500m)
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setMismatchModal(null)}
                  style={{ minHeight: '32px', minWidth: '32px', padding: 0, borderRadius: '10px', color: 'var(--text-muted)' }}
                >
                  <X size={16} />
                </button>
              </div>

              <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginBottom: '1rem', lineHeight: 1.45 }}>
                Your check-out GPS location differs from where you checked in today. This shift will be flagged in the Monthly Attendance Report. Please confirm your current work location and reason.
              </p>

              <form onSubmit={handleConfirmMismatchCheckOut} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div>
                  <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.45rem', display: 'block' }}>
                    Where are you checking out from? *
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                    <button
                      type="button"
                      onClick={() => setMismatchWorkMode('OFFICE')}
                      style={{
                        minHeight: '44px',
                        borderRadius: '12px',
                        fontWeight: 700,
                        fontSize: '0.85rem',
                        background: mismatchWorkMode === 'OFFICE' ? 'var(--theme-chip-bg)' : 'var(--support-pill)',
                        border: mismatchWorkMode === 'OFFICE' ? '2px solid var(--accent-theme)' : '1px solid var(--border-subtle)',
                        color: mismatchWorkMode === 'OFFICE' ? 'var(--accent-theme)' : 'var(--text-muted)',
                      }}
                    >
                      <Building2 size={16} />
                      <span>Office</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMismatchWorkMode('WFH')}
                      style={{
                        minHeight: '44px',
                        borderRadius: '12px',
                        fontWeight: 700,
                        fontSize: '0.85rem',
                        background: mismatchWorkMode === 'WFH' ? 'var(--theme-chip-bg)' : 'var(--support-pill)',
                        border: mismatchWorkMode === 'WFH' ? '2px solid var(--accent-theme)' : '1px solid var(--border-subtle)',
                        color: mismatchWorkMode === 'WFH' ? 'var(--accent-theme)' : 'var(--text-muted)',
                      }}
                    >
                      <Home size={16} />
                      <span>Work From Home</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.4rem', display: 'block' }}>
                    Reason for location difference *
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={mismatchReason}
                    onChange={(e) => setMismatchReason(e.target.value)}
                    placeholder="e.g., Travelled to client shoot / Returned home for evening shift..."
                    style={{
                      width: '100%',
                      padding: '0.65rem 0.85rem',
                      borderRadius: '12px',
                      background: 'var(--support-pill)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-main)',
                      fontSize: '0.85rem',
                      resize: 'vertical',
                    }}
                  />
                </div>

                {mismatchError && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--accent-red)', fontWeight: 650 }}>
                    {mismatchError}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.25rem' }}>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setMismatchModal(null)}
                    style={{ padding: '0.5rem 1rem', borderRadius: '12px' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="btn-accent"
                    style={{ padding: '0.5rem 1.2rem', borderRadius: '12px' }}
                  >
                    {isSubmitting ? 'Checking Out...' : 'Confirm Check-Out'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL 4: My Monthly Attendance History (accessible right from POS strip) */}
      {typeof document !== 'undefined' &&
        showMyHistoryModal &&
        createPortal(
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowMyHistoryModal(false);
            }}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(10, 12, 18, 0.68)',
              backdropFilter: 'blur(8px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 99998,
              padding: '1rem',
            }}
          >
            <div
              className="glass-panel modal-responsive"
              style={{
                width: '100%',
                maxWidth: '920px',
                maxHeight: '88vh',
                overflowY: 'auto',
                padding: '1.35rem',
                background: 'var(--bg-card)',
                borderRadius: '24px',
                border: '1.5px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.85rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ fontSize: '0.85rem', fontWeight: 750, color: 'var(--text-muted)' }}>
                  {currentUser.name} &bull; Personal Attendance Record
                </div>
                <button
                  type="button"
                  onClick={() => setShowMyHistoryModal(false)}
                  style={{ minHeight: '32px', minWidth: '32px', padding: 0, borderRadius: '10px', color: 'var(--text-muted)' }}
                  aria-label="Close my attendance history"
                >
                  <X size={16} />
                </button>
              </div>

              <AttendanceReportPanel
                currentUser={currentUser}
                mode="personal"
                refreshKey={historyRefreshKey}
                showErrorToast={showErrorToast}
              />
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
