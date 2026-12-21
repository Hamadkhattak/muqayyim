// Module 8: hesitation from timing. Speech-to-text hides pauses, so the room measures them from the moments speech
// recognition reported results (it reports every few hundred milliseconds while someone speaks). Pure functions,
// unit-tested with `node --test`.

export const LONG_PAUSE_MS = 2000;

/**
 * Per answer, from the result timestamps (ms) and the recording window [startedAt, endedAt]:
 * - longPauseCount: silences longer than LONG_PAUSE_MS between recognised speech (after the first word; the silence
 *   before the first word and after the last one are not pauses);
 * - longPausesPerMin: longPauseCount per minute of answer time;
 * - silenceRatio: non-speaking time ÷ answer time (speaking = stretches of results less than LONG_PAUSE_MS apart);
 * - answerSec: the answer time (recording window).
 */
export const pauseMetrics = (resultTimes, startedAt, endedAt, longPauseMs = LONG_PAUSE_MS) => {
  const answerMs = Math.max(0, (endedAt ?? 0) - (startedAt ?? 0));
  const times = [...(resultTimes || [])].filter((t) => t >= startedAt && t <= endedAt).sort((a, b) => a - b);
  let longPauses = 0;
  let speakingMs = 0;
  for (let i = 1; i < times.length; i += 1) {
    const gap = times[i] - times[i - 1];
    if (gap > longPauseMs) longPauses += 1;
    else speakingMs += gap;
  }
  const minutes = answerMs / 60000;
  return {
    longPauseCount: longPauses,
    longPausesPerMin: minutes > 0 ? Math.round((longPauses / minutes) * 10) / 10 : 0,
    silenceRatio: answerMs > 0 ? Math.round(Math.max(0, Math.min(1, 1 - speakingMs / answerMs)) * 100) / 100 : 0,
    answerSec: Math.round(answerMs / 100) / 10,
  };
};
