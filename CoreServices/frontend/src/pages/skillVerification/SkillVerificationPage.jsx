import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import Navbar from '../../components/Navbar.jsx';
import AiConsentCard from '../../components/ai/AiConsentCard.jsx';
import { aiService } from '../../services/aiService.js';
import MySkillsTab from './MySkillsTab.jsx';
import RolesTab from './RolesTab.jsx';

// Module 7: Skill Verification — "My Skills" (verify profile skills with a timed quiz) and "Role Assessment" (Part 5b).
// Every quiz uses the one AI consent: without it the page shows the consent card instead of its content.
// Links: ?skill=<name> opens My Skills with that skill highlighted; ?tab=roles&role=<professionId> opens Role
// Assessment with that role highlighted.

const TABS = [
  { id: 'skills', label: 'My Skills' },
  { id: 'roles', label: 'Role Assessment' },
];

export default function SkillVerificationPage() {
  const [params] = useSearchParams();
  const [consent, setConsent] = useState({ kind: 'loading' });
  const [tab, setTab] = useState(params.get('tab') === 'roles' ? 'roles' : 'skills');
  const highlightSkill = params.get('skill') || undefined;
  const highlightRole = params.get('role') || undefined;
  const tabRefs = useRef({});

  useEffect(() => {
    aiService.getConsent()
      .then((c) => setConsent({ kind: c?.granted ? 'granted' : 'missing' }))
      .catch(() => setConsent({ kind: 'error' }));
  }, []);

  const consentChanged = useCallback((c) => setConsent({ kind: c?.granted ? 'granted' : 'missing' }), []);
  const needConsent = useCallback(() => setConsent({ kind: 'missing' }), []);

  // Arrow keys move between tabs (WAI-ARIA tabs pattern).
  const onTabKey = (event, index) => {
    if (!['ArrowRight', 'ArrowLeft'].includes(event.key)) return;
    event.preventDefault();
    const next = TABS[(index + (event.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
    setTab(next.id);
    tabRefs.current[next.id]?.focus();
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />
      <main className="max-w-4xl mx-auto px-4 py-8 space-y-5">
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-indigo-600" aria-hidden="true" /> Skill Verification
        </h1>
        <p className="text-sm text-slate-600">
          Prove your skills with a short timed quiz. A score at or above the pass mark verifies a skill on your profile.
        </p>

        {consent.kind === 'loading' && <p className="text-sm text-slate-500" role="status">Loading…</p>}
        {consent.kind === 'error' && (
          <div className="card p-6" role="alert">Could not load your AI settings. Please reload the page.</div>
        )}
        {consent.kind === 'missing' && (
          <div className="space-y-3" data-testid="consent-gate">
            <p className="text-sm text-slate-700">
              Skill quizzes are written and graded with AI. Please read and accept the AI notice to continue.
            </p>
            <AiConsentCard onChange={consentChanged} />
          </div>
        )}

        {consent.kind === 'granted' && (
          <>
            <div role="tablist" aria-label="Skill verification" className="flex gap-2 border-b border-slate-200">
              {TABS.map((t, i) => (
                <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id}
                  aria-controls={`panel-${t.id}`} tabIndex={tab === t.id ? 0 : -1}
                  ref={(el) => { tabRefs.current[t.id] = el; }}
                  onClick={() => setTab(t.id)} onKeyDown={(e) => onTabKey(e, i)}
                  className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px ${tab === t.id
                    ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>
                  {t.label}
                </button>
              ))}
            </div>
            <section role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
              {tab === 'skills' && <MySkillsTab onConsentRequired={needConsent} highlight={highlightSkill} />}
              {tab === 'roles' && <RolesTab onConsentRequired={needConsent} highlight={highlightRole} />}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
