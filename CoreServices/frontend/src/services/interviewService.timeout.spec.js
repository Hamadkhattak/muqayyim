import { afterEach, expect, test, vi } from 'vitest';

// Module 8: every interview request is cut off in the browser after 60 s (code CLIENT_TIMEOUT) — never an endless spinner.
const { interviewService, REQUEST_TIMEOUT_MS } = await import('./interviewService.js');

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

test('a request that hangs is aborted after 60 s with CLIENT_TIMEOUT', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn((_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  })));
  const pending = interviewService.answerTurn('s1', 0, 0, { text: 'x', source: 'text', skipped: false }).catch((e) => e);
  await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
  expect(REQUEST_TIMEOUT_MS).toBe(60000);
  await vi.advanceTimersByTimeAsync(1);
  const error = await pending;
  expect([error.code, error.status]).toEqual(['CLIENT_TIMEOUT', 0]);
});

test('a busy answer carries the retry delay from the body', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: false, code: 'INTERVIEWER_BUSY',
    message: 'busy', retryAfterSec: 7 }), { status: 503, headers: { 'Retry-After': '7' } })));
  const error = await interviewService.answerTurn('s1', 0, 0, {}).catch((e) => e);
  expect([error.code, error.status, error.retryAfterSeconds]).toEqual(['INTERVIEWER_BUSY', 503, 7]);
});
