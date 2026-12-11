import { AppRoute } from '../types';

export const ROUTE_TO_PATH: Record<AppRoute, string> = {
  home: '/',
  curriculum: '/curriculum',
  demo: '/demo',
  faq: '/faq',
  learn: '/app/learn',
  lesson: '/app/lesson',
  stats: '/app/stats',
  tutor: '/app/tutor',
  profile: '/app/profile',
};

export function parseLocationToRoute(pathname: string): {
  route: AppRoute;
  openPreferences?: boolean;
} {
  const clean = pathname.replace(/\/+$/, '') || '/';
  switch (clean) {
    case '/':
      return { route: 'home' };
    case '/curriculum':
      return { route: 'curriculum' };
    case '/demo':
      return { route: 'demo' };
    case '/faq':
      return { route: 'faq' };
    case '/app':
    case '/app/learn':
    case '/learn':
      return { route: 'learn' };
    case '/app/lesson':
    case '/lesson':
      return { route: 'lesson' };
    case '/app/stats':
    case '/stats':
      return { route: 'stats' };
    case '/app/tutor':
    case '/tutor':
      return { route: 'tutor' };
    case '/app/profile':
    case '/profile':
      return { route: 'profile' };
    case '/app/preferences':
    case '/preferences':
      return { route: 'profile', openPreferences: true };
    default:
      return { route: 'home' };
  }
}

export function isPublicRoute(route: AppRoute): boolean {
  return (
    route === 'home' ||
    route === 'curriculum' ||
    route === 'demo' ||
    route === 'faq'
  );
}

interface RouteSeoMeta {
  title: string;
  description: string;
  robots: string;
  jsonLd?: Record<string, unknown>;
}

const FAQ_JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: [
    {
      '@type': 'Question',
      name: 'How does Mateo eliminate speaking freeze?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Mateo adapts to your CEFR level (A1–C2) and keeps real-world dialogue flowing first, attaching collapsible grammar and pronunciation tips that automatically sync to your spaced-repetition review deck.',
      },
    },
    {
      '@type': 'Question',
      name: 'How is the CEFR curriculum structured?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'LinguaFlow organizes Spanish and English across CEFR A1 to C2 milestones—such as 50 focused units in Spanish Level 3 (B1)—pairing contextual audio dialogues, reading prose, vocabulary drills, and live speaking roleplays.',
      },
    },
    {
      '@type': 'Question',
      name: 'Is LinguaFlow free without creating an account?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Yes. Every unit, unlimited AI Tutor conversations with Mateo and Clara, voice transcription, and offline travel packs are 100% free with zero signup or payment required.',
      },
    },
  ],
};

const COURSE_JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'Course',
  name: 'LinguaFlow Spanish & English CEFR Mastery with Mateo',
  description:
    'Free, instant CEFR A1–C2 Spanish and English mastery paired with Mateo, an adaptive AI speaking partner—no login or payment required.',
  provider: {
    '@type': 'EducationalOrganization',
    name: 'LinguaFlow',
  },
  educationalLevel: 'CEFR A1–C2',
  isAccessibleForFree: true,
  inLanguage: ['es', 'en'],
};

const ROUTE_SEO: Record<AppRoute, RouteSeoMeta> = {
  home: {
    title: 'LinguaFlow — Free Real-World Spanish & English Mastery with Mateo',
    description:
      'Free, zero-signup CEFR progression paired with Mateo, an adaptive AI speaking partner that remembers your mistakes and eliminates speaking freeze.',
    robots: 'index, follow',
    jsonLd: COURSE_JSON_LD,
  },
  curriculum: {
    title: 'CEFR A1–C2 Curriculum & 50-Unit Spanish Level 3 | LinguaFlow',
    description:
      'Explore LinguaFlow’s free CEFR A1–C2 roadmap across Vocabulary, Listening, Reading, and Speaking lessons.',
    robots: 'index, follow',
    jsonLd: COURSE_JSON_LD,
  },
  demo: {
    title: 'Try a 60-Second Chat with Mateo | LinguaFlow',
    description:
      'Practice a sandboxed 3-turn Madrid market conversation in Spanish with Mateo, complete with slow audio and collapsible grammar tips.',
    robots: 'index, follow',
  },
  faq: {
    title: 'Frequently Asked Questions — Methodology, CEFR & Access | LinguaFlow',
    description:
      'Answers about Mateo’s conversational correction method, CEFR level alignment, Offline Travel Packs, and free open access.',
    robots: 'index, follow',
    jsonLd: FAQ_JSON_LD,
  },
  learn: {
    title: 'Learn Workspace | LinguaFlow',
    description: 'Daily study streak, recommended units, and AI roleplay session.',
    robots: 'noindex, nofollow',
  },
  lesson: {
    title: 'Lesson Studio | LinguaFlow',
    description: 'Audio dialogue, synced transcript, reading notes, and grammar practice.',
    robots: 'noindex, nofollow',
  },
  stats: {
    title: 'Progress & Vocabulary Trends | LinguaFlow',
    description: '7-day and 30-day vocabulary acquisition, CEFR progress, and mistake review sprint.',
    robots: 'noindex, nofollow',
  },
  tutor: {
    title: 'AI Tutor Mateo | LinguaFlow',
    description: 'Unlimited live conversational roleplay with Mateo and automatic mistake-review sync.',
    robots: 'noindex, nofollow',
  },
  profile: {
    title: 'Profile & Audio Preferences | LinguaFlow',
    description: 'Learner profile, badges, streak protection, and voice speed/pitch controls.',
    robots: 'noindex, nofollow',
  },
};

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export function applyRouteSeo(route: AppRoute): void {
  if (typeof document === 'undefined') return;
  const meta = ROUTE_SEO[route];
  const canonicalPath = ROUTE_TO_PATH[route];
  const canonicalUrl = `${window.location.origin}${canonicalPath}`;

  document.title = meta.title;
  upsertMeta('name', 'description', meta.description);
  upsertMeta('name', 'robots', meta.robots);
  upsertMeta('property', 'og:title', meta.title);
  upsertMeta('property', 'og:description', meta.description);
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('name', 'twitter:title', meta.title);
  upsertMeta('name', 'twitter:description', meta.description);

  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.setAttribute('rel', 'canonical');
    document.head.appendChild(canonical);
  }
  canonical.setAttribute('href', canonicalUrl);

  const existingJsonLd = document.getElementById('lf-jsonld');
  if (meta.jsonLd) {
    const scriptEl =
      existingJsonLd instanceof HTMLScriptElement
        ? existingJsonLd
        : document.createElement('script');
    scriptEl.id = 'lf-jsonld';
    scriptEl.type = 'application/ld+json';
    scriptEl.textContent = JSON.stringify(meta.jsonLd);
    if (!existingJsonLd) {
      document.head.appendChild(scriptEl);
    }
  } else if (existingJsonLd) {
    existingJsonLd.remove();
  }
}
