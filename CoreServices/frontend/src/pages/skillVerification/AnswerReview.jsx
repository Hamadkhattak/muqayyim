import React from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { answersFromApi } from './quizRules.js';

// Module 7: the per-question review after grading (skill quizzes and role assessments): your answer, the correct
// answer, the explanation; short answers with the key points covered and the feedback.
export default function AnswerReview({ attempt }) {
  const answers = answersFromApi(attempt.answers);
  return (
    <section className="space-y-3" aria-labelledby="review-title">
      <h2 id="review-title" className="font-semibold text-slate-900">Review</h2>
      {attempt.questions.map((q, i) => {
        const a = answers[q.id] || {};
        const res = q.result || {};
        return (
          <article key={q.id} className="card p-4 space-y-2" data-testid="review-item">
            <div className="flex items-start gap-2">
              {(q.type === 'mcq' ? res.correct : res.score >= 0.5)
                ? <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" aria-label="Correct" />
                : <XCircle className="w-5 h-5 text-rose-600 flex-shrink-0" aria-label="Not correct" />}
              <p className="font-medium text-slate-900">{i + 1}. {q.stem}</p>
            </div>
            {q.type === 'mcq' ? (
              <div className="text-sm space-y-1 pl-7">
                <p><span className="text-slate-500">Your answer: </span>
                  {Number.isInteger(a.choice) ? q.options[a.choice] : <em>not answered</em>}</p>
                <p><span className="text-slate-500">Correct answer: </span>{q.options[q.correctIndex]}</p>
              </div>
            ) : (
              <div className="text-sm space-y-1 pl-7">
                <p><span className="text-slate-500">Your answer: </span>{a.text?.trim() ? a.text : <em>not answered</em>}</p>
                <p className="text-slate-500">Key points ({res.covered ?? 0} of {res.total ?? q.keyPoints?.length ?? 0} covered):</p>
                <ul className="list-disc pl-5" data-testid="key-points">
                  {(q.keyPoints || []).map((point, k) => (
                    <li key={k} className={(res.coveredKeyPoints || []).includes(k) ? 'text-emerald-700' : 'text-slate-600'}>
                      {point}{(res.coveredKeyPoints || []).includes(k) ? ' (covered)' : ''}
                    </li>
                  ))}
                </ul>
                {res.feedback && <p><span className="text-slate-500">Feedback: </span>{res.feedback}</p>}
              </div>
            )}
            {q.explanation && <p className="text-sm text-slate-600 pl-7"><span className="text-slate-500">Why: </span>{q.explanation}</p>}
            <p className="text-xs text-slate-400 pl-7">{res.earned ?? 0} of {res.max ?? q.weight} points</p>
          </article>
        );
      })}
    </section>
  );
}
