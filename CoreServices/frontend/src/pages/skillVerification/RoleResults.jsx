import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Dumbbell, GraduationCap, Info, ShieldCheck } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import VerifiedBadge, { useVerifiedSkills, verifiedFor } from '../../components/VerifiedBadge.jsx';
import { skillVerificationService } from '../../services/skillVerificationService.js';
import { careerMatchService } from '../../services/careerMatchService.js';
import { learningPathService } from '../../services/learningPathService.js';
import GeneratePathDialog from '../learning/GeneratePathDialog.jsx';
import AnswerReview from './AnswerReview.jsx';
import { ROLE_LABELS, ROLE_NOTE, errorMessage, practiceStart, skillRowAction } from './quizRules.js';
import { skillKeyOf } from '../../components/VerifiedBadge.jsx';

// Module 7 Part 5b: role assessment results — the overall readiness, one row per assessed skill (held / missing in the
// career match, strong / partial / gap / not assessed, a note when fewer questions could be prepared), and the answer
// review. Actions: a skill missing from the profile → the role's learning path (opened, or created with the existing
// dialog); a held skill that scored gap or partial → "Practice this skill" (practice mode, when a graded full quiz of that skill has weak sub-topics)
// or "Take skill quiz" (a full quiz); a held skill that
// scored strong (or was not assessed) → "Verify this skill", unless it is already verified (then its badge).
// Readiness never changes verified skills or levels.

export default function RoleResults({ attempt }) {
  const r = attempt.result;
  const navigate = useNavigate();
  const verified = useVerifiedSkills();
  const [practising, setPractising] = useState(null);
  const [lastFull, setLastFull] = useState(() => new Map()); // skillKey → the last graded full quiz (GET /skills)
  const [path, setPath] = useState({ kind: 'loading' });
  const [dialog, setDialog] = useState(null); // { member, title } for GeneratePathDialog
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    skillVerificationService.listSkills()
      .then((res) => setLastFull(new Map((res?.data || []).map((row) => [row.skillKey, row.lastFull]))))
      .catch(() => {}); // without it, the button offers a full skill quiz
  }, []);

  useEffect(() => {
    learningPathService.list()
      .then((paths) => setPath({ kind: 'ready', id: paths.find((p) => p.professionId === attempt.professionId)?.id || null }))
      .catch(() => setPath({ kind: 'ready', id: null }));
  }, [attempt.professionId]);

  // No path for this role yet: the existing "Generate learning path" dialog needs the career's match detail.
  const createPath = async () => {
    if (opening) return;
    setOpening(true);
    setError('');
    try {
      const detail = await careerMatchService.getMatch(attempt.professionId);
      const member = detail.members?.find((m) => m.profession_id === attempt.professionId) || detail.members?.[0];
      setDialog({ member, title: detail.title || attempt.roleTitle });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setOpening(false);
    }
  };

  const practise = async (skill) => {
    if (practising) return;
    setPractising(skill);
    setError('');
    try {
      const next = await skillVerificationService.start(practiceStart(skill, lastFull.get(skillKeyOf(skill))).request);
      navigate(`/skill-verification/quiz/${next.id}`);
    } catch (err) {
      setError(`${skill}: ${errorMessage(err)}`);
      setPractising(null);
    }
  };

  const learnButton = (skill) => (path.id ? (
    <Link to={`/learning-paths/${path.id}`} className="btn-secondary text-xs inline-flex items-center gap-1"
      aria-label={`Learn ${skill}: open the learning path`}>
      <GraduationCap className="w-3.5 h-3.5" aria-hidden="true" /> Open learning path
    </Link>
  ) : (
    <button type="button" className="btn-secondary text-xs inline-flex items-center gap-1" disabled={path.kind === 'loading' || opening}
      onClick={createPath} aria-label={`Learn ${skill}: create a learning path`}>
      <GraduationCap className="w-3.5 h-3.5" aria-hidden="true" /> {opening ? 'Opening…' : 'Create learning path'}
    </button>
  ));

  return (
    <div className="space-y-5" data-testid="role-results">
      <section className="card p-6 space-y-2">
        <div className="flex flex-wrap items-baseline gap-3">
          <span className="text-4xl font-bold text-slate-900" data-testid="role-readiness">{Math.round(r.readiness ?? r.percent)} %</span>
          <span className="text-sm text-slate-600">ready for {attempt.roleTitle || attempt.skill}</span>
        </div>
        <p className="text-sm text-slate-600">{r.earned} of {r.total} points over the skills that were assessed.</p>
        <p className="text-sm text-slate-600 flex items-start gap-2">
          <Info className="w-4 h-4 mt-0.5 flex-shrink-0 text-indigo-500" aria-hidden="true" /> {ROLE_NOTE}
        </p>
      </section>

      <section className="card p-6 space-y-3" aria-labelledby="role-skills-title">
        <h2 id="role-skills-title" className="font-semibold text-slate-900">By skill</h2>
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
        <ul className="divide-y divide-slate-100">
          {(r.bySkill || []).map((s) => {
            const label = ROLE_LABELS[s.label] || ROLE_LABELS.not_assessed;
            const action = skillRowAction(s);
            return (
              <li key={s.skill} className="py-3 flex flex-wrap items-center gap-3" data-testid="role-skill-row" data-label={s.label}>
                <div className="flex-1 min-w-[12rem] space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-slate-900">{s.skill}</span>
                    <span className={`text-xs rounded-full px-2 py-0.5 ${s.held ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}
                      data-testid="held-chip">
                      {s.held ? 'In your profile' : 'Missing from your profile'}
                    </span>
                    <Badge variant={label.variant} data-testid="label-badge">{label.text}</Badge>
                    <span className="text-xs text-slate-500">{s.label === 'not_assessed' ? '—' : `${Math.round(s.percent)} %`}</span>
                  </div>
                  {s.label === 'not_assessed' && (
                    <p className="text-xs text-slate-500" data-testid="not-assessed-note">
                      No question could be prepared for this skill, so it is not part of the readiness.
                    </p>
                  )}
                  {s.partialCoverage && (
                    <p className="text-xs text-amber-700" data-testid="partial-coverage-note">
                      Only {s.questions} of 3 questions could be prepared for this skill; its result is less certain.
                    </p>
                  )}
                </div>
                {action === 'learn' && learnButton(s.skill)}
                {action === 'practice' && (() => {
                  const { label } = practiceStart(s.skill, lastFull.get(skillKeyOf(s.skill)));
                  return (
                    <button type="button" className="btn-secondary text-xs inline-flex items-center gap-1"
                      disabled={Boolean(practising)} onClick={() => practise(s.skill)} aria-label={`${label}: ${s.skill}`}>
                      <Dumbbell className="w-3.5 h-3.5" aria-hidden="true" />
                      {practising === s.skill ? 'Preparing…' : label}
                    </button>
                  );
                })()}
                {action === 'verify' && (verifiedFor(verified, s.skill)
                  ? <VerifiedBadge verified={verifiedFor(verified, s.skill)} />
                  : (
                    <Link to={`/skill-verification?skill=${encodeURIComponent(s.skill)}`}
                      className="btn-secondary text-xs inline-flex items-center gap-1" aria-label={`Verify ${s.skill}`}>
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" /> Verify this skill
                    </Link>
                  ))}
              </li>
            );
          })}
        </ul>
      </section>

      <AnswerReview attempt={attempt} />

      {dialog && (
        <GeneratePathDialog professionId={attempt.professionId} title={dialog.title} member={dialog.member}
          onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
