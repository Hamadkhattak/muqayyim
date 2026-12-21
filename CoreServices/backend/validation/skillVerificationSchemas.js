import { z } from 'zod';

// Module 7: request bodies of /api/skill-verification (zod). Unknown keys are rejected.

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');

export const PROFESSION_ID = /^(onet|esco|curated|manual):[A-Za-z0-9._-]{1,100}$/;

export const createQuizSchema = z.object({
  skill: z.string().trim().min(1, 'Choose a skill').max(120).optional(),
  mode: z.enum(['full', 'practice', 'role']).default('full'),
  fromAttemptId: objectId.optional(),
  professionId: z.string().regex(PROFESSION_ID, 'Choose a career from your matches').optional(), // role
}).strict().superRefine((b, ctx) => {
  if (b.mode === 'role') {
    if (!b.professionId) ctx.addIssue({ code: 'custom', path: ['professionId'], message: 'Choose a career from your matches' });
    if (b.skill || b.fromAttemptId) ctx.addIssue({ code: 'custom', path: ['mode'], message: 'A role assessment takes only a career' });
    return;
  }
  if (!b.skill) ctx.addIssue({ code: 'custom', path: ['skill'], message: 'Choose a skill' });
  if (b.professionId) ctx.addIssue({ code: 'custom', path: ['professionId'], message: 'Only a role assessment takes a career' });
  if (b.mode === 'practice' && !b.fromAttemptId) {
    ctx.addIssue({ code: 'custom', path: ['fromAttemptId'], message: 'Practice needs the graded full quiz it practises (fromAttemptId)' });
  }
});

const answerItem = z.object({
  questionId: z.string().min(1).max(64),
  choice: z.number().int().min(0).max(3).nullable().optional(),
  text: z.string().max(1000, 'An answer can be at most 1000 characters').optional(),
}).strict();

export const answersSchema = z.object({
  answers: z.array(answerItem).max(30), // a role assessment has up to 30 questions
}).strict();

export const submitSchema = z.object({
  answers: z.array(answerItem).max(30).optional(),
}).strict();

/** { data } or { errors: [{field, message}] } */
export const parse = (schema, body) => {
  const result = schema.safeParse(body ?? {});
  if (result.success) return { data: result.data };
  return { errors: result.error.issues.map((i) => ({ field: i.path.join('.') || 'body', message: i.message })) };
};
