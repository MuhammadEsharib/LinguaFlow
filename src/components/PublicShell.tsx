import { ReactNode, useEffect, useState } from 'react';
import { AppRoute, PublicRoute } from '../types';
import { BrandMark } from './BrandMark';
import { Icon } from './Icon';

interface PublicShellProps {
  route: PublicRoute;
  onNavigate: (route: AppRoute) => void;
  children: ReactNode;
}

const PUBLIC_NAV_LINKS: Array<{ route: PublicRoute; label: string }> = [
  { route: 'home', label: 'Overview' },
  { route: 'curriculum', label: 'Curriculum' },
  { route: 'demo', label: 'Live Demo' },
  { route: 'faq', label: 'FAQ' },
];

export function PublicShell({ route, onNavigate, children }: PublicShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const go = (target: AppRoute) => {
    setMobileMenuOpen(false);
    onNavigate(target);
  };

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  return (
    <div className="min-h-screen w-full bg-surface text-on-surface flex flex-col">
      <a href="#public-main" className="skip-link">
        Skip to content
      </a>

      {/* Sticky 3-Zone Editorial Top Bar */}
      <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur-sm border-b border-outline-variant">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              go('home');
            }}
            className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 group min-h-[44px]"
          >
            <BrandMark className="w-7 h-7" />
            <span className="font-display text-lg font-bold tracking-tight text-on-surface group-hover:text-primary transition-colors">
              LinguaFlow
            </span>
          </a>

          <nav
            aria-label="Public Navigation"
            className="hidden md:flex items-center gap-8 text-sm font-medium"
          >
            {PUBLIC_NAV_LINKS.map((item) => {
              const active = route === item.route;
              return (
                <a
                  key={item.route}
                  href={item.route === 'home' ? '/' : `/${item.route}`}
                  onClick={(e) => {
                    e.preventDefault();
                    go(item.route);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`relative whitespace-nowrap shrink-0 py-2 transition-colors ${
                    active
                      ? 'text-primary font-semibold'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 right-0 -bottom-[1px] h-[2px] bg-primary"
                    />
                  )}
                </a>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => go('learn')}
              className="hidden sm:inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-primary text-on-primary text-sm font-semibold whitespace-nowrap shrink-0 hover:bg-primary-hover transition-colors"
            >
              <span>Open Workspace</span>
              <Icon name="arrow_forward" className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-public-nav"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-xl text-on-surface hover:bg-surface-container-low transition-colors"
            >
              <Icon name={mobileMenuOpen ? 'close' : 'menu'} className="w-6 h-6" />
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <nav
            id="mobile-public-nav"
            aria-label="Mobile Navigation"
            className="md:hidden border-t border-outline-variant bg-surface-elevated px-4 py-4 flex flex-col gap-1 lf-view-enter"
          >
            {PUBLIC_NAV_LINKS.map((item) => {
              const active = route === item.route;
              return (
                <a
                  key={item.route}
                  href={item.route === 'home' ? '/' : `/${item.route}`}
                  onClick={(e) => {
                    e.preventDefault();
                    go(item.route);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`min-h-[44px] px-3.5 rounded-xl flex items-center text-sm font-medium transition-colors ${
                    active
                      ? 'bg-primary-container text-on-primary-container font-semibold'
                      : 'text-on-surface hover:bg-surface-container-low'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
            <div className="pt-3 mt-1 border-t border-outline-variant">
              <button
                type="button"
                onClick={() => go('learn')}
                className="w-full min-h-[44px] px-5 rounded-xl bg-primary text-on-primary text-sm font-semibold hover:bg-primary-hover transition-colors"
              >
                Open Workspace
              </button>
            </div>
          </nav>
        )}
      </header>

      <main id="public-main" className="flex-1 w-full">
        {children}
      </main>

      {/* Warm Sand Editorial Footer */}
      <footer className="border-t border-outline-variant bg-surface-container-low">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex flex-col gap-2">
            <div className="inline-flex items-center gap-2">
              <BrandMark className="w-5 h-5" />
              <span className="font-display text-base font-bold text-on-surface">LinguaFlow</span>
            </div>
            <p className="text-xs text-on-surface-variant max-w-md leading-relaxed">
              Open CEFR A1–C2 Spanish &amp; English studio with SM-2 spaced repetition, offline IndexedDB packs, and live AI voice tutors Mateo &amp; Clara.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-on-surface-variant">
            {PUBLIC_NAV_LINKS.map((item) => (
              <a
                key={item.route}
                href={item.route === 'home' ? '/' : `/${item.route}`}
                onClick={(e) => {
                  e.preventDefault();
                  go(item.route);
                }}
                className="hover:text-primary hover:underline underline-offset-4 transition-colors whitespace-nowrap min-h-[40px] inline-flex items-center"
              >
                {item.label}
              </a>
            ))}
            <a
              href="/app/learn"
              onClick={(e) => {
                e.preventDefault();
                go('learn');
              }}
              className="text-primary font-semibold hover:underline underline-offset-4 whitespace-nowrap min-h-[40px] inline-flex items-center"
            >
              Open Workspace
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
