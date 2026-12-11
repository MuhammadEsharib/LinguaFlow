import { ReactNode } from 'react';
import { AppRoute, UserProfile } from '../types';
import { BrandMark } from './BrandMark';
import { Icon } from './Icon';
import { LearnerAvatar } from './Illustrations';
import { OfflineIndicator } from './OfflineIndicator';
import { PWAInstallButton } from './PWAInstallButton';

interface ShellProps {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onOpenPreferencesInProfile: () => void;
  user: UserProfile;
  dueReviewCount?: number;
  unreadNotifications: number;
  isOnline: boolean;
  pendingOfflineCount: number;
  isSyncingOffline: boolean;
  onSyncOfflineNow: () => void;
  onOpenStreak: () => void;
  onOpenNotifications: () => void;
  onOpenMistakeReview?: () => void;
  children: ReactNode;
}

const MOBILE_NAV_ITEMS: Array<{
  id: AppRoute;
  label: string;
  icon: string;
  matchRoutes: AppRoute[];
}> = [
  { id: 'learn', label: 'Learn', icon: 'school', matchRoutes: ['learn', 'lesson'] },
  { id: 'stats', label: 'Stats', icon: 'analytics', matchRoutes: ['stats'] },
  { id: 'tutor', label: 'Tutor', icon: 'forum', matchRoutes: ['tutor'] },
  { id: 'profile', label: 'Profile', icon: 'person', matchRoutes: ['profile'] },
];

function getRouteSectionTitle(route: AppRoute, tutorName: string): string {
  switch (route) {
    case 'learn':
      return 'Curriculum & Daily Study';
    case 'lesson':
      return 'Lesson Studio';
    case 'stats':
      return 'Analytics & Spaced Repetition';
    case 'tutor':
      return `AI Coach · ${tutorName}`;
    case 'profile':
      return 'Profile & Offline Workspace';
    default:
      return 'Workspace';
  }
}

export function Shell({
  route,
  onNavigate,
  onOpenPreferencesInProfile,
  user,
  dueReviewCount = 0,
  unreadNotifications,
  isOnline,
  pendingOfflineCount,
  isSyncingOffline,
  onSyncOfflineNow,
  onOpenStreak,
  onOpenNotifications,
  onOpenMistakeReview,
  children,
}: ShellProps) {
  const tutorName = user.targetLanguage === 'English' ? 'Clara' : 'Mateo';
  const sectionTitle = getRouteSectionTitle(route, tutorName);

  const primaryGroup: Array<{
    id: AppRoute;
    label: string;
    icon: string;
    matchRoutes: AppRoute[];
  }> = [
    { id: 'learn', label: 'Learn', icon: 'school', matchRoutes: ['learn'] },
    { id: 'lesson', label: 'Lesson Studio', icon: 'menu_book', matchRoutes: ['lesson'] },
    { id: 'tutor', label: `Tutor (${tutorName})`, icon: 'forum', matchRoutes: ['tutor'] },
    { id: 'stats', label: 'Analytics & Deck', icon: 'analytics', matchRoutes: ['stats'] },
  ];

  return (
    <div
      className={`w-full bg-surface text-on-surface flex flex-col lg:flex-row ${
        route === 'tutor' ? 'h-dvh overflow-hidden' : 'min-h-screen'
      }`}
    >
      <a href="#workspace-main-content" className="skip-link">
        Skip to workspace content
      </a>

      {/* Desktop Left Navigation Rail */}
      <aside
        aria-label="Primary Desktop Navigation"
        className="hidden lg:flex lg:flex-col lg:w-60 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-surface-container-low border-r border-outline-variant px-3 py-4 justify-between z-30"
      >
        <div className="flex flex-col gap-6">
          <button
            type="button"
            onClick={() => onNavigate('learn')}
            className="px-2.5 py-2 text-left rounded-xl hover:bg-surface-container transition-colors flex items-center gap-2.5"
          >
            <BrandMark className="w-7 h-7" />
            <div className="min-w-0">
              <span className="block font-display text-base font-bold tracking-tight text-on-surface leading-tight whitespace-nowrap">
                LinguaFlow
              </span>
              <span className="block text-[11px] font-medium text-on-surface-variant leading-tight whitespace-nowrap">
                {user.targetLanguage} &middot; CEFR {user.cefrLevel}
              </span>
            </div>
          </button>

          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-1">
              <span className="px-3 text-xs font-medium text-on-surface-variant">
                Study
              </span>
              <nav aria-label="Study Views" className="flex flex-col gap-0.5">
                {primaryGroup.map((item) => {
                  const active = item.matchRoutes.includes(route);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onNavigate(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`w-full flex items-center justify-between gap-2 px-3 min-h-[40px] rounded-xl text-[13.5px] font-medium transition-colors whitespace-nowrap border ${
                        active
                          ? 'bg-surface-elevated border-outline-variant text-on-surface font-semibold shadow-sheet'
                          : 'border-transparent text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          name={item.icon}
                          filled={active}
                          className={`w-[18px] h-[18px] ${active ? 'text-primary' : ''}`}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.id === 'stats' && dueReviewCount > 0 && (
                        <span className="font-mono text-xs font-semibold text-primary tabular-nums">
                          {dueReviewCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="flex flex-col gap-1">
              <span className="px-3 text-xs font-medium text-on-surface-variant">
                Workspace
              </span>
              <nav aria-label="Workspace Settings" className="flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() => onNavigate('profile')}
                  aria-current={route === 'profile' ? 'page' : undefined}
                  className={`w-full flex items-center gap-2.5 px-3 min-h-[40px] rounded-xl text-[13.5px] font-medium transition-colors whitespace-nowrap border ${
                    route === 'profile'
                      ? 'bg-surface-elevated border-outline-variant text-on-surface font-semibold shadow-sheet'
                      : 'border-transparent text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                  }`}
                >
                  <Icon
                    name="person"
                    filled={route === 'profile'}
                    className={`w-[18px] h-[18px] ${route === 'profile' ? 'text-primary' : ''}`}
                  />
                  <span>Profile &amp; Offline</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenPreferencesInProfile}
                  className="w-full flex items-center gap-2.5 px-3 min-h-[40px] rounded-xl text-[13.5px] font-medium transition-colors whitespace-nowrap text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
                >
                  <Icon name="tune" className="w-[18px] h-[18px]" />
                  <span>Audio &amp; Settings</span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('home')}
                  className="w-full flex items-center gap-2.5 px-3 min-h-[40px] rounded-xl text-[13.5px] font-medium transition-colors whitespace-nowrap text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
                >
                  <Icon name="public" className="w-[18px] h-[18px]" />
                  <span>Public Overview</span>
                </button>
              </nav>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 pt-3 border-t border-outline-variant">
          <PWAInstallButton compact />

          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="w-full rounded-xl bg-surface-elevated border border-outline-variant p-2.5 flex items-center gap-2.5 text-left hover:border-primary/45 transition-colors shadow-sheet"
          >
            <LearnerAvatar name={user.name} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-on-surface truncate">{user.name}</p>
              <p className="text-[11px] text-on-surface-variant truncate tabular-nums">
                {user.unitsCompleted}/{user.totalUnits} units &middot; {user.wordsLearned} words
              </p>
            </div>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        <OfflineIndicator
          isOnline={isOnline}
          pendingCount={pendingOfflineCount}
          isSyncing={isSyncingOffline}
          onSyncNow={onSyncOfflineNow}
        />

        {/* Workspace Context Header */}
        <header className="sticky top-0 z-20 shrink-0 h-14 bg-surface/95 backdrop-blur-sm border-b border-outline-variant px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate('learn')}
              aria-label="Go to LinguaFlow Learn"
              className="lg:hidden inline-flex items-center shrink-0 min-h-[44px]"
            >
              <BrandMark className="w-6 h-6" />
            </button>
            <div className="flex items-center gap-1.5 text-xs min-w-0">
              <span className="hidden sm:inline font-medium text-on-surface-variant">
                {user.targetLanguage} {user.cefrLevel}
              </span>
              <span className="hidden sm:inline text-outline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-on-surface truncate">{sectionTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {dueReviewCount > 0 && onOpenMistakeReview && route !== 'lesson' && (
              <button
                type="button"
                onClick={onOpenMistakeReview}
                className="hidden sm:inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-primary-container text-on-primary-container hover:bg-secondary-container text-xs font-semibold transition-colors whitespace-nowrap tabular-nums"
              >
                <Icon name="bolt" filled className="w-3.5 h-3.5" />
                <span>{dueReviewCount} due</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenStreak}
              aria-label={`Streak: ${user.streakDays} days`}
              className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-2.5 rounded-lg bg-surface-elevated border border-outline-variant text-on-surface hover:border-primary/45 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums"
            >
              <Icon name="local_fire_department" filled className="w-4 h-4 text-primary" />
              <span>{user.streakDays}d</span>
            </button>

            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label={`Notifications${unreadNotifications > 0 ? `, ${unreadNotifications} unread` : ''}`}
              className="relative inline-flex items-center justify-center gap-1 min-w-[38px] min-h-[36px] px-2 rounded-lg bg-surface-elevated border border-outline-variant text-on-surface-variant hover:text-on-surface hover:border-primary/45 transition-colors"
            >
              <Icon name="notifications" className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="text-[11px] font-semibold text-primary tabular-nums">
                  {unreadNotifications}
                </span>
              )}
            </button>
          </div>
        </header>

        <div
          id="workspace-main-content"
          className={`w-full max-w-6xl mx-auto flex-1 min-h-0 flex flex-col ${
            route === 'tutor' ? 'pb-16 lg:pb-0' : ''
          }`}
        >
          {children}
        </div>
      </div>

      {/* Mobile & Tablet Bottom Tab Bar */}
      <nav
        aria-label="Primary Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 h-16 bg-surface-elevated/95 backdrop-blur-sm border-t border-outline-variant px-2 z-30"
      >
        <div className="w-full max-w-xl mx-auto h-full grid grid-cols-4 items-center">
          {MOBILE_NAV_ITEMS.map((item) => {
            const active = item.matchRoutes.includes(route);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] py-1 transition-colors ${
                  active ? 'text-primary' : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <span
                  className={`w-12 h-6 rounded-lg flex items-center justify-center transition-colors ${
                    active ? 'bg-primary-container text-on-primary-container' : ''
                  }`}
                >
                  <Icon name={item.icon} filled={active} className="w-5 h-5" />
                </span>
                <span className={`text-[11px] leading-none whitespace-nowrap ${active ? 'font-semibold' : 'font-medium'}`}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
