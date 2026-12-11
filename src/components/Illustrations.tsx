import React from 'react';
import { Icon } from './Icon';

/**
 * Clean typographic monogram badge for Mateo & Clara (avoids generic stock character illustrations).
 */
export function TutorPortrait({
  tutor,
  size = 'md',
  className = '',
}: {
  tutor: 'mateo' | 'clara';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const sizeClass =
    size === 'xs'
      ? 'w-7 h-7 text-xs'
      : size === 'sm'
      ? 'w-9 h-9 text-sm'
      : size === 'lg'
      ? 'w-14 h-14 text-xl'
      : 'w-11 h-11 text-base';

  const isClara = tutor === 'clara';

  return (
    <div
      className={`${sizeClass} rounded-xl shrink-0 border flex items-center justify-center font-display font-bold select-none ${
        isClara
          ? 'bg-secondary-container border-outline-variant text-on-primary-container'
          : 'bg-primary border-primary-hover text-on-primary'
      } ${className}`}
      aria-hidden="true"
    >
      {isClara ? 'C' : 'M'}
    </div>
  );
}

export function LearnerAvatar({
  name,
  size = 'md',
  className = '',
}: {
  name: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
      : (parts[0]?.slice(0, 2) || 'LF').toUpperCase();

  const sizeClass =
    size === 'sm'
      ? 'w-9 h-9 text-xs'
      : size === 'lg'
      ? 'w-16 h-16 text-lg'
      : 'w-11 h-11 text-sm';

  return (
    <div
      className={`${sizeClass} rounded-xl bg-primary-container border border-outline-variant text-on-primary-container font-display font-bold flex items-center justify-center shrink-0 select-none ${className}`}
      aria-hidden="true"
    >
      {initials}
    </div>
  );
}

export function LessonArtwork({
  iconName,
  cefrLevel,
  unitNumber,
  language,
  className = '',
}: {
  iconName: string;
  cefrLevel: string;
  unitNumber: number;
  language: string;
  className?: string;
}) {
  return (
    <div
      className={`rounded-xl bg-surface-container-low border border-outline-variant px-4 py-3.5 flex items-center justify-between gap-3 ${className}`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-10 h-10 rounded-lg bg-surface-elevated border border-outline-variant text-primary flex items-center justify-center shrink-0">
          <Icon name={iconName} className="w-5 h-5" />
        </div>
        <div className="flex flex-col min-w-0">
          <span className="font-mono text-[11px] font-semibold text-primary tabular-nums">
            {language} &middot; {cefrLevel}
          </span>
          <span className="text-xs font-medium text-on-surface-variant tabular-nums">
            Unit {unitNumber} Studio Module
          </span>
        </div>
      </div>

      <span className="font-mono text-[11px] text-on-surface-variant tabular-nums shrink-0">
        Audio &amp; Drills
      </span>
    </div>
  );
}

export function HeroStudioSpecimen({
  onPlaySample,
  samplePlaying,
}: {
  onPlaySample: () => void;
  samplePlaying: boolean;
}) {
  return (
    <div className="rounded-2xl bg-surface-elevated border border-outline-variant shadow-sheet overflow-hidden">
      {/* Studio Specimen Header Bar */}
      <div className="px-6 py-3.5 bg-surface-container-low border-b border-outline-variant flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-on-surface-variant truncate">
          Studio Preview &middot; Spanish B1
        </span>
        <span className="font-mono text-xs font-semibold text-primary tabular-nums shrink-0">
          Unit 01
        </span>
      </div>

      {/* Interactive Bilingual Exchange */}
      <div className="p-6 sm:p-7 flex flex-col gap-6">
        <div className="flex items-start gap-4">
          <TutorPortrait tutor="mateo" size="sm" />
          <div className="flex-1 min-w-0 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col">
                <span className="text-sm font-semibold text-on-surface">Mateo</span>
                <span className="text-xs text-on-surface-variant">Madrid &middot; Castilian Spanish</span>
              </div>
              <button
                type="button"
                onClick={onPlaySample}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-primary-container text-on-primary-container text-xs font-semibold hover:bg-secondary-container transition-colors shrink-0"
                aria-label="Listen to Mateo greeting"
              >
                <Icon name={samplePlaying ? 'pause' : 'volume_up'} className="w-4 h-4" />
                <span>{samplePlaying ? 'Playing' : 'Listen'}</span>
              </button>
            </div>

            <blockquote className="font-display text-lg sm:text-[19px] leading-snug text-on-surface pt-1">
              &ldquo;¿Buscas un hotel que tenga vista al mar, o prefieres quedarte cerca del centro?&rdquo;
            </blockquote>
            <p className="text-xs sm:text-sm text-on-surface-variant leading-relaxed">
              Are you looking for a hotel that has an ocean view, or do you prefer staying near downtown?
            </p>
          </div>
        </div>

        {/* Subjunctive Note & SM-2 Cadence Strip */}
        <div className="pt-5 border-t border-outline-variant grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
          <div className="sm:col-span-7 flex flex-col gap-1">
            <span className="text-xs font-semibold text-on-surface">
              Relative Subjunctive &middot; <span className="font-mono text-primary">que tenga</span>
            </span>
            <p className="text-xs text-on-surface-variant leading-relaxed">
              An unspecified hotel (&ldquo;un hotel que...&rdquo;) shifts <span className="font-mono text-on-surface">tener</span> to <strong className="text-primary font-semibold">tenga</strong>.
            </p>
          </div>

          <div className="sm:col-span-5 sm:border-l sm:border-outline-variant sm:pl-4 flex flex-col gap-1">
            <span className="text-xs font-semibold text-on-surface">
              SM-2 Recall Cadence
            </span>
            <span className="font-mono text-[11px] text-on-surface-variant tabular-nums leading-relaxed">
              Again 10m &middot; Hard 1d &middot; <strong className="text-primary font-semibold">Good 6d</strong>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
