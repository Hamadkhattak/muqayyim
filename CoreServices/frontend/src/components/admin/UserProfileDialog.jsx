import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { adminService } from '../../services/adminService.js';

// FR12.3: a READ-ONLY view of a user's profile for admins — skills (by source, with quiz-verified levels), education,
// experience and selected careers. No edit features here (name / email stay on the Users page).

const SOURCES = [['manual', 'Profile'], ['cv', 'CV'], ['extracted', 'GitHub'], ['learning', 'Learning path']];
const period = (a, b) => [a, b || (a ? 'now' : '')].filter(Boolean).join(' – ');

function Section({ title, empty, children, testId }) {
  return (
    <section className="space-y-2" data-testid={testId}>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      {children || <p className="text-sm text-slate-400">{empty}</p>}
    </section>
  );
}

export default function UserProfileDialog({ userId, onClose }) {
  const [state, setState] = useState({ kind: 'loading' });

  useEffect(() => {
    let alive = true;
    adminService.getUserById(userId)
      .then((res) => alive && setState({ kind: 'ready', user: res.data.user, profile: res.data.profile }))
      .catch((err) => alive && setState({ kind: 'error', message: err?.response?.data?.message || 'Could not load this profile.' }));
    return () => { alive = false; };
  }, [userId]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const p = state.profile;
  const verified = new Map((p?.verifiedSkills || []).map((v) => [v.skillKey, v.level]));
  const skills = SOURCES.flatMap(([key, label]) => (p?.skills?.[key] || []).map((name) => ({ name, label })));

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" role="dialog" aria-modal="true"
      aria-label="User profile" data-testid="user-profile-dialog">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[85vh] overflow-y-auto p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{state.user?.name || 'User profile'}</h2>
            {state.user?.email && <p className="text-sm text-slate-500">{state.user.email}</p>}
            <p className="text-xs text-slate-400 mt-1">Read-only view</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100">
            <X className="w-5 h-5 text-slate-500" />
          </button>
        </div>

        {state.kind === 'loading' && <p className="text-sm text-slate-500" role="status">Loading…</p>}
        {state.kind === 'error' && <p className="text-sm text-red-700" role="alert">{state.message}</p>}
        {state.kind === 'ready' && !p && <p className="text-sm text-slate-500" data-testid="no-profile">This user has not created a profile yet.</p>}
        {state.kind === 'ready' && p && (
          <>
            <Section title="Skills" empty="No skills." testId="profile-skills">
              {skills.length > 0 && (
                <ul className="flex flex-wrap gap-1.5">
                  {skills.map((s) => {
                    const level = verified.get(s.name.trim().replace(/\s+/g, ' ').toLowerCase());
                    return (
                      <li key={`${s.label}-${s.name}`} className="text-xs rounded-full border border-slate-200 px-2 py-0.5 text-slate-700">
                        {s.name} <span className="text-slate-400">· {s.label}</span>
                        {level && <span className="ml-1 text-emerald-700 font-medium">· Verified {level}</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>
            <Section title="Selected careers" empty="None selected." testId="profile-careers">
              {(p.targetRoles || []).length > 0 && (
                <ul className="text-sm text-slate-700 list-disc ml-5">{p.targetRoles.map((t) => <li key={t.professionId}>{t.title || t.professionId}</li>)}</ul>
              )}
            </Section>
            <Section title="Education" empty="No education." testId="profile-education">
              {(p.education || []).length > 0 && (
                <ul className="text-sm text-slate-700 space-y-1">
                  {p.education.map((e, i) => (
                    <li key={i}>{[e.degree, e.field].filter(Boolean).join(', ')} — {e.institution}
                      {period(e.startDate, e.endDate) && <span className="text-slate-400"> ({period(e.startDate, e.endDate)})</span>}</li>
                  ))}
                </ul>
              )}
            </Section>
            <Section title="Experience" empty="No experience." testId="profile-experience">
              {(p.experience || []).length > 0 && (
                <ul className="text-sm text-slate-700 space-y-1">
                  {p.experience.map((e, i) => (
                    <li key={i}>{e.title} — {e.company}
                      {period(e.startDate, e.endDate) && <span className="text-slate-400"> ({period(e.startDate, e.endDate)})</span>}</li>
                  ))}
                </ul>
              )}
            </Section>
          </>
        )}
      </div>
    </div>
  );
}
