import React from 'react';

// Shared badge (Module 7): skill levels now, role readiness and career matches later. Variants map to colours only;
// the text is always given, so the meaning never depends on colour alone.
export const BADGE_VARIANTS = {
  advanced: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  intermediate: 'bg-sky-100 text-sky-800 border-sky-200',
  developing: 'bg-amber-100 text-amber-800 border-amber-200',
  not_yet: 'bg-rose-100 text-rose-800 border-rose-200',
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
};

/** Level text from the API ("Advanced", "Intermediate", "Developing", "Not yet") → a variant. */
export const levelVariant = (level) => ({
  Advanced: 'advanced', Intermediate: 'intermediate', Developing: 'developing', 'Not yet': 'not_yet',
}[level] || 'neutral');

export default function Badge({ variant = 'neutral', children, className = '', ...rest }) {
  const colours = BADGE_VARIANTS[variant] || BADGE_VARIANTS.neutral;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${colours} ${className}`}
      data-variant={variant} {...rest}>
      {children}
    </span>
  );
}
