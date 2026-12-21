import test from 'node:test';
import assert from 'node:assert/strict';
import { pauseMetrics } from './pauses.js';

const burst = (from, to, step = 250) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

test('long pauses are silences over 2 s between recognised speech (not before the first word or after the last)', () => {
  // recording 0-30 s: silent until 3 s, speech 3-8 s, pause 5 s, speech 13-18 s, pause 3 s, speech 21-25 s, silent to 30 s
  const times = [...burst(3000, 8000), ...burst(13000, 18000), ...burst(21000, 25000)];
  const m = pauseMetrics(times, 0, 30000);
  assert.equal(m.longPauseCount, 2);
  assert.equal(m.longPausesPerMin, 4); // 2 in half a minute
  assert.equal(m.answerSec, 30);
  assert.equal(m.silenceRatio, 0.53); // speaking 5 + 5 + 4 = 14 s of 30 s
});

test('fluent speech has no long pauses and little silence; no speech is all silence', () => {
  const fluent = pauseMetrics(burst(500, 59500), 0, 60000);
  assert.equal(fluent.longPauseCount, 0);
  assert.ok(fluent.silenceRatio <= 0.02);
  assert.deepEqual(pauseMetrics([], 0, 10000), { longPauseCount: 0, longPausesPerMin: 0, silenceRatio: 1, answerSec: 10 });
  assert.equal(pauseMetrics([1000, 1500], 0, 0).silenceRatio, 0); // no answer time
  assert.equal(pauseMetrics(burst(0, 10000, 3000), 0, 10000, 4000).longPauseCount, 0); // the threshold is configurable
});
