import { ChangeEvent, useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { LearnerAvatar } from '../components/Illustrations';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { Switch } from '../components/ui';
import {
  AccentOption,
  ActivityItem,
  AppPreferences,
  BadgeItem,
  LearningAnalyticsDTO,
  TargetLanguage,
  UserProfile,
} from '../types';
import { speakPhrase } from '../utils/speech';

interface ProfileViewProps {
  user: UserProfile;
  preferences: AppPreferences;
  badges: BadgeItem[];
  activities: ActivityItem[];
  analytics: LearningAnalyticsDTO;
  dueReviewCount: number;
  preferencesOpenRequest: number;
  isOnline: boolean;
  offlineMetrics: { packCount: number; queuedCount: number; estimatedKb: number };
  isSyncingOffline: boolean;
  onSyncOfflineNow: () => void;
  onImportBackup: (
    backup: unknown
  ) => Promise<{ importedLessons: number; importedVocab: number; importedEvents: number }>;
  onEditProfile: () => void;
  onUpdatePreferences: (updates: Partial<AppPreferences>) => void;
  onSwitchLanguage: (lang: TargetLanguage) => void;
  onOpenOfflinePacks: () => void;
  onOpenMistakeReview: () => void;
  onOpenCalibration: () => void;
  onOpenCertificate: () => void;
  onOpenStreak: () => void;
  onOpenNotifications: () => void;
}

function getSpeedLabel(speed: number): string {
  if (speed < 0.9) return 'Slow';
  if (speed > 1.1) return 'Fast';
  return 'Normal';
}

export function ProfileView({
  user,
  preferences,
  badges,
  activities,
  analytics,
  dueReviewCount,
  preferencesOpenRequest,
  isOnline,
  offlineMetrics,
  isSyncingOffline,
  onSyncOfflineNow,
  onImportBackup,
  onEditProfile,
  onUpdatePreferences,
  onSwitchLanguage,
  onOpenOfflinePacks,
  onOpenMistakeReview,
  onOpenCalibration,
  onOpenCertificate,
}: ProfileViewProps) {
  const [prefsOpen, setPrefsOpen] = useState(preferencesOpenRequest > 0);
  const [expandedControl, setExpandedControl] = useState<
    'language' | 'accent' | 'reminder' | null
  >('accent');
  const [exportingBackup, setExportingBackup] = useState(false);
  const [importingBackup, setImportingBackup] = useState(false);
  const [backupNotice, setBackupNotice] = useState('');
  const [backupError, setBackupError] = useState('');

  const prefsDrawerRef = useRef<HTMLElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const earnedBadgesCount = badges.filter((b) => b.earned).length;

  useEffect(() => {
    if (preferencesOpenRequest > 0) {
      setPrefsOpen(true);
      window.setTimeout(() => {
        prefsDrawerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }, [preferencesOpenRequest]);

  const tutorName = user.targetLanguage === 'English' ? 'Clara' : 'Mateo';
  const accents: AccentOption[] =
    user.targetLanguage === 'English'
      ? ['North American English', 'British English']
      : ['Latin American Spanish', 'Castilian Spanish'];
  const reminderOptions = ['8:00 AM', '12:30 PM', '7:00 PM', '9:00 PM'];

  const speedText = `${getSpeedLabel(preferences.playbackSpeed)} (${preferences.playbackSpeed.toFixed(1)}x)`;

  const ringCircumference = 314;
  const ringOffset = Math.max(
    0,
    Math.round(ringCircumference * (1 - Math.min(21, user.streakDays) / 21))
  );

  const handleExportBackup = async () => {
    if (!isOnline || exportingBackup) return;
    setExportingBackup(true);
    setBackupError('');
    setBackupNotice('');
    try {
      const response = await fetch('/api/profile/export', {
        method: 'GET',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'LinguaFlow',
        },
      });
      if (!response.ok) {
        let serverError = 'Unable to export workspace backup.';
        try {
          const errPayload = (await response.json()) as { error?: string };
          if (errPayload?.error) serverError = errPayload.error;
        } catch {
          // Ignore non-JSON error body
        }
        throw new Error(serverError);
      }
      const data = await response.json();
      const jsonString = JSON.stringify(data, null, 2);
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const dateStr = new Date().toISOString().slice(0, 10);
      const link = document.createElement('a');
      link.href = url;
      link.download = `linguaflow-backup-${dateStr}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setBackupNotice(`Exported portable backup (linguaflow-backup-${dateStr}.json).`);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Unable to export backup right now.');
    } finally {
      setExportingBackup(false);
    }
  };

  const handleBackupFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!isOnline) {
      setBackupError('Reconnect to restore a workspace backup.');
      return;
    }

    setImportingBackup(true);
    setBackupError('');
    setBackupNotice('');

    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('Selected file is not valid JSON.');
      }
      const summary = await onImportBackup(parsed);
      setBackupNotice(
        `Restored ${summary.importedLessons ?? 0} lessons, ${summary.importedVocab ?? 0} vocabulary items, and ${summary.importedEvents ?? 0} study events.`
      );
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Unable to restore backup file.');
    } finally {
      setImportingBackup(false);
    }
  };

  return (
    <div className="flex flex-col flex-1 px-4 sm:px-6 lg:px-8 pt-6 pb-24 lg:pb-14 gap-7 lf-view-enter">
      {/* Clean Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium text-on-surface-variant">
            Learner Workspace &middot; Portable &amp; Offline Ready
          </p>
          <h1 className="font-display text-2xl sm:text-[30px] leading-tight font-bold text-on-surface">
            Profile &amp; Preferences
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setPrefsOpen((v) => !v)}
          aria-expanded={prefsOpen}
          className={`self-start sm:self-auto inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap border ${
            prefsOpen
              ? 'bg-primary border-primary text-on-primary'
              : 'bg-surface-elevated border-outline-variant text-on-surface hover:border-primary/45 shadow-sheet'
          }`}
        >
          <Icon name="tune" className="w-4 h-4" />
          <span>Audio &amp; Settings</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Identity Card + Consistency Ring + Retention Tools */}
        <div className="lg:col-span-5 flex flex-col gap-6 min-w-0">
          {/* Learner Identity Sheet */}
          <section className="rounded-2xl bg-surface-elevated border border-outline-variant p-6 shadow-sheet flex flex-col items-center text-center gap-4">
            <LearnerAvatar name={user.name} size="lg" />
            <div className="flex flex-col gap-0.5">
              <h2 className="font-display text-2xl font-bold text-on-surface">{user.name}</h2>
              <p className="text-sm text-on-surface-variant">
                {user.level} &middot; CEFR {user.cefrLevel} &middot; {user.learningGoal}
              </p>
            </div>

            <div className="w-full grid grid-cols-3 gap-2 py-2.5 border-y border-outline-variant">
              <div className="flex flex-col items-center">
                <span className="font-display text-lg sm:text-xl font-bold text-on-surface tabular-nums whitespace-nowrap">
                  {user.streakDays}d
                </span>
                <span className="text-xs font-medium text-on-surface-variant">Streak</span>
              </div>
              <div className="flex flex-col items-center border-x border-outline-variant">
                <span className="font-display text-lg sm:text-xl font-bold text-on-surface tabular-nums whitespace-nowrap">
                  {user.wordsLearned}
                </span>
                <span className="text-xs font-medium text-on-surface-variant">Words</span>
              </div>
              <div className="flex flex-col items-center">
                <span className="font-display text-lg sm:text-xl font-bold text-on-surface tabular-nums whitespace-nowrap">
                  {user.unitsCompleted}/{user.totalUnits}
                </span>
                <span className="text-xs font-medium text-on-surface-variant">Units</span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap justify-center pt-1 w-full">
              <button
                type="button"
                onClick={onEditProfile}
                className="flex-1 min-h-[44px] px-5 rounded-xl bg-primary text-on-primary text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
              >
                Edit Profile
              </button>
              <button
                type="button"
                onClick={onOpenCalibration}
                className="min-h-[44px] px-4 rounded-xl bg-surface-container-low border border-outline-variant text-on-surface text-xs sm:text-sm font-semibold hover:bg-surface-container transition-colors whitespace-nowrap"
              >
                60s Placement
              </button>
            </div>
          </section>

          {/* Streak Ring Card */}
          <section className="rounded-2xl bg-surface-elevated border border-outline-variant p-5 shadow-sheet flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-on-surface">
                Consistency &amp; Daily Goal
              </h2>
              <span className="font-mono text-xs font-semibold text-primary tabular-nums whitespace-nowrap">
                {user.todayStudyMinutes}/{user.dailyStudyGoalMinutes}m today
              </span>
            </div>

            <div className="flex items-center justify-around gap-4 py-1">
              <div className="relative w-28 h-28 flex items-center justify-center shrink-0">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120" aria-hidden="true">
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    fill="none"
                    stroke="#E2D7C7"
                    strokeWidth="11"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    fill="none"
                    stroke="#A2442D"
                    strokeWidth="11"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="font-display text-2xl font-bold leading-8 text-on-surface tabular-nums">
                    {user.streakDays}
                  </span>
                  <span className="text-[11px] font-medium text-on-surface-variant">
                    Active days
                  </span>
                </div>
              </div>

              <div className="flex-1 min-w-0 divide-y divide-outline-variant text-xs sm:text-sm">
                <div className="pb-2 flex items-center justify-between gap-2">
                  <span className="text-on-surface-variant">Current / Best</span>
                  <span className="font-mono font-semibold text-on-surface tabular-nums">
                    {user.streakDays}d / {user.longestStreakDays}d
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="text-on-surface-variant">Today</span>
                  <span className="font-medium text-primary">
                    {analytics.streak.todayQualified ? 'Qualified' : 'In progress'}
                  </span>
                </div>
                <div className="pt-2 flex items-center justify-between gap-2">
                  <span className="text-on-surface-variant">Accuracy</span>
                  <span className="font-mono font-semibold text-on-surface tabular-nums">
                    {user.accuracy !== null ? `${user.accuracy}%` : 'Not evaluated'}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Retention & Placement Tools */}
          <div className="rounded-2xl bg-surface-elevated border border-outline-variant shadow-sheet divide-y divide-outline-variant overflow-hidden">
            <div className="px-5 py-3.5 bg-surface-container-low">
              <h2 className="font-display text-xs font-semibold text-on-surface-variant">
                Retention &amp; Placement Tools
              </h2>
            </div>

            <button
              type="button"
              onClick={onOpenMistakeReview}
              className="w-full min-h-[56px] px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-surface-container-low transition-colors"
            >
              <div className="flex flex-col">
                <span className="text-sm font-semibold text-on-surface">Mistake Review Queue</span>
                <span className="text-xs text-on-surface-variant">
                  2-minute spaced repetition sprint
                </span>
              </div>
              <span className="font-mono text-xs font-semibold text-primary tabular-nums whitespace-nowrap">
                {dueReviewCount} due
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenCertificate}
              className="w-full min-h-[56px] px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-surface-container-low transition-colors"
            >
              <div className="flex flex-col">
                <span className="text-sm font-semibold text-on-surface">
                  CEFR Milestone Certificate
                </span>
                <span className="text-xs text-on-surface-variant">
                  Share your {user.targetLanguage} {user.cefrLevel} progress
                </span>
              </div>
              <Icon name="workspace_premium" className="w-5 h-5 text-primary shrink-0" />
            </button>

            <button
              type="button"
              onClick={onOpenCalibration}
              className="w-full min-h-[56px] px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-surface-container-low transition-colors"
            >
              <div className="flex flex-col">
                <span className="text-sm font-semibold text-on-surface">Recalibrate CEFR (60s)</span>
                <span className="text-xs text-on-surface-variant">
                  Switch language or adjust difficulty
                </span>
              </div>
              <Icon name="tune" className="w-5 h-5 text-primary shrink-0" />
            </button>
          </div>
        </div>

        {/* Right Column: Offline Storage, Portable Backup, Preferences & Accordions */}
        <div className="lg:col-span-7 flex flex-col gap-6 min-w-0">
          {/* Real Offline Storage & Sync Card */}
          <section className="rounded-2xl bg-surface-elevated border border-outline-variant p-5 sm:p-6 shadow-sheet flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="flex flex-col gap-0.5">
                <h2 className="font-display text-base font-semibold text-on-surface">
                  Offline Storage &amp; Sync
                </h2>
                <p className="font-mono text-xs text-on-surface-variant tabular-nums">
                  {isOnline ? 'Connected' : 'Offline mode active'} &middot;{' '}
                  {offlineMetrics.packCount} pack{offlineMetrics.packCount === 1 ? '' : 's'} saved in IndexedDB ({offlineMetrics.estimatedKb} KB) &middot;{' '}
                  {offlineMetrics.queuedCount} queued
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenOfflinePacks}
                className="min-h-[40px] px-4 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
              >
                Manage Offline Packs
              </button>
            </div>

            {offlineMetrics.queuedCount > 0 && (
              <div className="rounded-xl bg-primary-container border border-primary/20 text-on-primary-container px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-xs font-medium tabular-nums">
                  {offlineMetrics.queuedCount} offline study action
                  {offlineMetrics.queuedCount === 1 ? '' : 's'} waiting to sync.
                </span>
                <button
                  type="button"
                  disabled={!isOnline || isSyncingOffline}
                  onClick={onSyncOfflineNow}
                  className="min-h-[36px] px-3.5 rounded-lg bg-primary text-on-primary text-xs font-semibold disabled:opacity-50"
                >
                  {isSyncingOffline ? 'Syncing...' : 'Sync Now'}
                </button>
              </div>
            )}

            <PWAInstallButton />
          </section>

          {/* Portable Progress Backup */}
          <section className="rounded-2xl bg-surface-elevated border border-outline-variant p-5 sm:p-6 shadow-sheet flex flex-col gap-4">
            <div className="flex flex-col gap-0.5">
              <h2 className="font-display text-base font-semibold text-on-surface">
                Portable Progress Backup
              </h2>
              <p className="text-xs text-on-surface-variant leading-relaxed">
                Export your profile, completed units, vocabulary mastery, SM-2 review history, and learning events as portable JSON—no secrets included.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={!isOnline || exportingBackup}
                onClick={handleExportBackup}
                className="min-h-[42px] px-5 rounded-xl bg-primary text-on-primary text-xs font-semibold inline-flex items-center gap-2 hover:bg-primary-hover disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Icon name="download" className="w-4 h-4" />
                <span>{exportingBackup ? 'Exporting...' : 'Export JSON Backup'}</span>
              </button>

              <button
                type="button"
                disabled={!isOnline || importingBackup}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[42px] px-5 rounded-xl bg-surface-container-low border border-outline-variant text-on-surface text-xs font-semibold inline-flex items-center gap-2 hover:border-primary/45 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Icon name="upload_file" className="w-4 h-4 text-primary" />
                <span>{importingBackup ? 'Restoring...' : 'Restore JSON Backup'}</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleBackupFileSelected}
                className="hidden"
                aria-label="Restore workspace JSON backup file"
              />
            </div>

            {backupNotice && (
              <p role="status" className="text-xs font-medium text-primary">
                {backupNotice}
              </p>
            )}
            {backupError && (
              <p role="alert" className="text-xs font-medium text-error">
                {backupError}
              </p>
            )}
          </section>

          {/* Expandable Audio & App Preferences */}
          <section
            ref={prefsDrawerRef}
            className="rounded-2xl bg-surface-elevated border border-outline-variant shadow-sheet overflow-hidden"
          >
            <button
              type="button"
              onClick={() => setPrefsOpen((v) => !v)}
              aria-expanded={prefsOpen}
              className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-surface-container-low transition-colors"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                  <Icon name="tune" className="w-5 h-5" />
                </div>
                <div className="flex flex-col min-w-0">
                  <h2 className="font-display text-base font-semibold text-on-surface">
                    Audio &amp; App Preferences
                  </h2>
                  <p className="text-xs text-on-surface-variant truncate">
                    {preferences.accent} &middot; {speedText} &middot; Pitch{' '}
                    {preferences.voicePitch.toFixed(1)}x &middot; Reminder{' '}
                    {preferences.dailyReminderTime}
                  </p>
                </div>
              </div>
              <Icon
                name="expand_more"
                className={`w-5 h-5 text-on-surface-variant transition-transform shrink-0 ${
                  prefsOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {prefsOpen && (
              <div className="border-t border-outline-variant bg-surface-elevated">
                <div className="p-5 border-b border-outline-variant flex flex-col gap-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="profile-playback-speed"
                          className="font-display text-sm font-semibold text-on-surface"
                        >
                          Playback Speed
                        </label>
                        <span className="font-mono text-xs font-semibold text-primary tabular-nums whitespace-nowrap">
                          {speedText}
                        </span>
                      </div>
                      <input
                        id="profile-playback-speed"
                        type="range"
                        min="0.5"
                        max="1.5"
                        step="0.1"
                        value={preferences.playbackSpeed}
                        onChange={(e) =>
                          onUpdatePreferences({ playbackSpeed: Number(e.target.value) })
                        }
                        className="w-full lf-slider cursor-pointer"
                      />
                      <div className="flex items-center justify-between font-mono text-[11px] text-on-surface-variant tabular-nums">
                        <span>0.5x</span>
                        <span>1.5x</span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="profile-voice-pitch"
                          className="font-display text-sm font-semibold text-on-surface"
                        >
                          {tutorName} Voice Pitch
                        </label>
                        <span className="font-mono text-xs font-semibold text-primary tabular-nums whitespace-nowrap">
                          {preferences.voicePitch.toFixed(1)}x
                        </span>
                      </div>
                      <input
                        id="profile-voice-pitch"
                        type="range"
                        min="0.8"
                        max="1.2"
                        step="0.1"
                        value={preferences.voicePitch}
                        onChange={(e) =>
                          onUpdatePreferences({ voicePitch: Number(e.target.value) })
                        }
                        className="w-full lf-slider cursor-pointer"
                      />
                      <div className="flex items-center justify-between font-mono text-[11px] text-on-surface-variant tabular-nums">
                        <span>0.8x</span>
                        <span>1.2x</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      speakPhrase(
                        user.targetLanguage === 'English'
                          ? `Hi ${user.name}! This is how my voice sounds with your current speed and pitch.`
                          : `¡Hola ${user.name}! Así suena mi voz con tu configuración actual.`,
                        {
                          rate: preferences.playbackSpeed,
                          pitch: preferences.voicePitch,
                          accent: preferences.accent,
                        }
                      )
                    }
                    className="min-h-[40px] px-4 rounded-xl bg-surface-container-low border border-outline-variant text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-2 hover:border-primary/45 transition-colors self-start"
                  >
                    <Icon name="volume_up" className="w-4 h-4 text-primary" />
                    <span>Preview {tutorName} Voice</span>
                  </button>
                </div>

                {/* Language, Accent & Reminder Controls */}
                <div className="divide-y divide-outline-variant">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedControl(expandedControl === 'language' ? null : 'language')
                    }
                    className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-surface-container-low transition-colors"
                  >
                    <div className="flex flex-col gap-0.5">
                      <span className="font-display text-sm font-semibold text-on-surface">
                        Target Language &amp; AI Tutor
                      </span>
                      <span className="text-xs text-on-surface-variant">
                        Switch between Spanish (Mateo) and English (Clara)
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-primary whitespace-nowrap">
                      {user.targetLanguage} ({tutorName})
                    </span>
                  </button>

                  {expandedControl === 'language' && (
                    <div className="px-5 py-3.5 bg-surface-container-low flex flex-wrap gap-2">
                      {(['Spanish', 'English'] as TargetLanguage[]).map((lang) => (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => onSwitchLanguage(lang)}
                          className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold transition-colors border ${
                            user.targetLanguage === lang
                              ? 'bg-primary border-primary text-on-primary'
                              : 'bg-surface-elevated border-outline-variant text-on-surface'
                          }`}
                        >
                          {lang} ({lang === 'Spanish' ? 'Mateo' : 'Clara'})
                        </button>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedControl(expandedControl === 'accent' ? null : 'accent')
                    }
                    className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-surface-container-low transition-colors"
                  >
                    <div className="flex flex-col gap-0.5">
                      <span className="font-display text-sm font-semibold text-on-surface">
                        Regional Accent
                      </span>
                      <span className="text-xs text-on-surface-variant">
                        Choose regional pronunciation model
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-primary whitespace-nowrap">
                      {preferences.accent}
                    </span>
                  </button>

                  {expandedControl === 'accent' && (
                    <div className="px-5 py-3.5 bg-surface-container-low flex flex-wrap gap-2">
                      {accents.map((acc) => (
                        <button
                          key={acc}
                          type="button"
                          onClick={() => onUpdatePreferences({ accent: acc })}
                          className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold transition-colors border ${
                            preferences.accent === acc
                              ? 'bg-primary border-primary text-on-primary'
                              : 'bg-surface-elevated border-outline-variant text-on-surface'
                          }`}
                        >
                          {acc}
                        </button>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedControl(expandedControl === 'reminder' ? null : 'reminder')
                    }
                    className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-surface-container-low transition-colors"
                  >
                    <div className="flex flex-col gap-0.5">
                      <span className="font-display text-sm font-semibold text-on-surface">
                        Daily Reminder
                      </span>
                      <span className="text-xs text-on-surface-variant">
                        Notification for daily practice
                      </span>
                    </div>
                    <span className="font-mono text-xs font-semibold text-primary tabular-nums whitespace-nowrap">
                      {preferences.dailyReminderTime}
                    </span>
                  </button>

                  {expandedControl === 'reminder' && (
                    <div className="px-5 py-3.5 bg-surface-container-low flex flex-wrap gap-2">
                      {reminderOptions.map((time) => (
                        <button
                          key={time}
                          type="button"
                          onClick={() => onUpdatePreferences({ dailyReminderTime: time })}
                          className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold tabular-nums transition-colors border ${
                            preferences.dailyReminderTime === time
                              ? 'bg-primary border-primary text-on-primary'
                              : 'bg-surface-elevated border-outline-variant text-on-surface'
                          }`}
                        >
                          {time}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Shared Accessible Switches */}
                  <div className="px-5 py-4 flex items-center justify-between gap-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-display text-sm font-semibold text-on-surface">
                        Background Noise Reduction
                      </span>
                      <span className="text-xs text-on-surface-variant">
                        Filter ambient noise during speaking drills
                      </span>
                    </div>
                    <Switch
                      checked={preferences.noiseReduction}
                      onChange={(next) => onUpdatePreferences({ noiseReduction: next })}
                      ariaLabel="Toggle Background Noise Reduction"
                    />
                  </div>

                  <div className="px-5 py-4 flex items-center justify-between gap-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-display text-sm font-semibold text-on-surface">
                        Streak Freeze Protection
                      </span>
                      <span className="text-xs text-on-surface-variant">
                        Preserve your streak on busy days
                      </span>
                    </div>
                    <Switch
                      checked={preferences.streakFreezeProtection}
                      onChange={(next) => onUpdatePreferences({ streakFreezeProtection: next })}
                      ariaLabel="Toggle Streak Freeze Protection"
                    />
                  </div>

                  <div className="px-5 py-4 flex items-center justify-between gap-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-display text-sm font-semibold text-on-surface">
                        Auto-Download Over Wi-Fi Only
                      </span>
                      <span className="text-xs text-on-surface-variant">
                        Prevent cellular data usage for packs
                      </span>
                    </div>
                    <Switch
                      checked={preferences.wifiOnlyDownloads}
                      onChange={(next) => onUpdatePreferences({ wifiOnlyDownloads: next })}
                      ariaLabel="Toggle Auto-Download Over Wi-Fi Only"
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Hairline-Divided Accordions */}
          <details
            open
            className="rounded-2xl bg-surface-elevated border border-outline-variant p-5 shadow-sheet group"
          >
            <summary className="flex items-center justify-between cursor-pointer list-none min-h-[36px]">
              <span className="font-display text-base font-semibold text-on-surface">
                Badges ({earnedBadgesCount} earned)
              </span>
              <Icon
                name="expand_more"
                className="w-5 h-5 text-on-surface-variant group-open:rotate-180 transition-transform"
              />
            </summary>
            <div className="pt-3 divide-y divide-outline-variant">
              {badges.length === 0 ? (
                <p className="py-3 text-sm text-on-surface-variant">
                  Complete lessons or master vocabulary to unlock badges.
                </p>
              ) : (
                badges.map((b) => (
                  <div
                    key={b.id}
                    className={`py-3 flex items-center justify-between gap-3 ${
                      b.earned ? '' : 'opacity-65'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          b.earned
                            ? 'bg-primary-container text-on-primary-container'
                            : 'bg-surface-container-low text-on-surface-variant'
                        }`}
                      >
                        <Icon name={b.icon} className="w-4 h-4" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-sm font-semibold text-on-surface truncate">
                          {b.title}
                        </span>
                        <span className="text-xs text-on-surface-variant truncate">
                          {b.description} &middot; {b.earnedDate}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`font-mono text-xs font-semibold whitespace-nowrap shrink-0 tabular-nums ${
                        b.earned ? 'text-primary' : 'text-on-surface-variant'
                      }`}
                    >
                      {b.tier}
                    </span>
                  </div>
                ))
              )}
            </div>
          </details>

          <details className="rounded-2xl bg-surface-elevated border border-outline-variant p-5 shadow-sheet group">
            <summary className="flex items-center justify-between cursor-pointer list-none min-h-[36px]">
              <span className="font-display text-base font-semibold text-on-surface">
                Streak History &amp; Study Log ({analytics.dailyStudyLog.length})
              </span>
              <Icon
                name="expand_more"
                className="w-5 h-5 text-on-surface-variant group-open:rotate-180 transition-transform"
              />
            </summary>
            <div className="pt-3 divide-y divide-outline-variant">
              {analytics.dailyStudyLog.length === 0 ? (
                <p className="py-3 text-sm text-on-surface-variant">
                  No study sessions logged yet.
                </p>
              ) : (
                analytics.dailyStudyLog.map((entry) => (
                  <div key={entry.dateKey} className="py-3 flex items-center justify-between gap-2">
                    <div className="flex flex-col">
                      <span className="text-sm font-semibold text-on-surface">
                        {entry.dateLabel} {entry.qualified ? '· Streak Qualified' : ''}
                      </span>
                      <span className="text-xs text-on-surface-variant tabular-nums">
                        {entry.lessonsCompleted} units &middot; {entry.wordsMastered} mastered &middot;{' '}
                        {entry.exercisesEvaluated} drills
                      </span>
                    </div>
                    <span className="font-mono text-xs font-semibold text-primary tabular-nums whitespace-nowrap">
                      {entry.studyMinutes} min
                    </span>
                  </div>
                ))
              )}
            </div>
          </details>

          <details className="rounded-2xl bg-surface-elevated border border-outline-variant p-5 shadow-sheet group">
            <summary className="flex items-center justify-between cursor-pointer list-none min-h-[36px]">
              <span className="font-display text-base font-semibold text-on-surface">
                Recent Activity ({activities.length})
              </span>
              <Icon
                name="expand_more"
                className="w-5 h-5 text-on-surface-variant group-open:rotate-180 transition-transform"
              />
            </summary>
            <div className="pt-3 divide-y divide-outline-variant">
              {activities.length === 0 ? (
                <p className="py-3 text-sm text-on-surface-variant">
                  No recent learning activity yet.
                </p>
              ) : (
                activities.map((act) => (
                  <div key={act.id} className="py-3 flex items-start justify-between gap-2">
                    <span className="text-sm text-on-surface">{act.text}</span>
                    <span className="text-xs font-medium text-on-surface-variant shrink-0 whitespace-nowrap">
                      {act.timeAgo}
                    </span>
                  </div>
                ))
              )}
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
