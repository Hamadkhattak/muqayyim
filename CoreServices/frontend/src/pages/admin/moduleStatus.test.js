import test from 'node:test';
import assert from 'node:assert/strict';
import { MODULES, moduleStatuses } from './moduleStatus.js';

// Admin dashboard Module Status: the ten modules, status from the health check, with a reason.
const health = (over = {}) => ({ services: { coreService: { status: 'healthy' }, mongodb: { status: 'healthy' },
  aiService: { status: 'healthy' }, interviewService: { status: 'healthy' }, ...over } });
const byName = (h) => Object.fromEntries(moduleStatuses(h).map((m) => [m.name, m]));

test('the ten modules by their current names, no Job Board', () => {
  assert.deepEqual(MODULES.map((m) => m.name), ['User Management', 'CV Parsing', 'Profile Builder', 'CV Generator',
    'Career Matching', 'Learning Paths', 'Skill Verification', 'AI Mock Interview', 'Career Readiness', 'Admin Panel']);
  assert.ok(!MODULES.some((m) => /job board/i.test(m.name)));
});

test('everything up → all Active', () => {
  assert.ok(moduleStatuses(health()).every((m) => m.status === 'active'));
});

test('AI Service down: AI modules Unavailable, CV Generator and Learning Paths Degraded, Core-only modules Active', () => {
  const m = byName(health({ aiService: { status: 'unhealthy' } }));
  for (const name of ['CV Parsing', 'Career Matching', 'Skill Verification']) {
    assert.equal(m[name].status, 'unavailable', name);
    assert.equal(m[name].reason, 'AI Service unreachable');
  }
  assert.equal(m['CV Generator'].status, 'degraded');
  assert.equal(m['CV Generator'].reason, 'AI Assist unavailable: AI Service unreachable');
  assert.equal(m['Learning Paths'].status, 'degraded');
  for (const name of ['User Management', 'Profile Builder', 'Career Readiness', 'Admin Panel', 'AI Mock Interview']) {
    assert.equal(m[name].status, 'active', name);
  }
});

test('InterviewService down → only AI Mock Interview Unavailable; a service answering with errors → Degraded', () => {
  const m = byName(health({ interviewService: { status: 'unhealthy' } }));
  assert.equal(m['AI Mock Interview'].status, 'unavailable');
  assert.equal(m['AI Mock Interview'].reason, 'Interview Service unreachable');
  assert.equal(moduleStatuses(health({ interviewService: { status: 'unhealthy' } })).filter((x) => x.status !== 'active').length, 1);
  const e = byName(health({ aiService: { status: 'degraded' } }));
  assert.equal(e['Career Matching'].status, 'degraded');
  assert.equal(e['Career Matching'].reason, 'AI Service responding with errors');
});

test('database down → every module Unavailable (Core needs it); health not loaded → Unknown', () => {
  assert.ok(moduleStatuses(health({ mongodb: { status: 'unhealthy' } })).every((m) => m.status === 'unavailable'
    && m.reason.startsWith('Core Service unreachable')));
  assert.ok(moduleStatuses(null).every((m) => m.status === 'unknown' && m.reason === 'Health check could not be loaded'));
});
