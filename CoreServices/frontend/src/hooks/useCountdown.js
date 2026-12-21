import { useCallback, useEffect, useState } from 'react';

// Seconds left until `start(seconds)` runs out; ticks once a second.
export default function useCountdown(initialSeconds = 0) {
  const [endsAt, setEndsAt] = useState(() => (initialSeconds > 0 ? Date.now() + initialSeconds * 1000 : 0));
  const left = () => Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
  const [secondsLeft, setSecondsLeft] = useState(left);

  useEffect(() => {
    setSecondsLeft(left());
    if (!endsAt) return undefined;
    const id = setInterval(() => {
      const s = left();
      setSecondsLeft(s);
      if (s === 0) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endsAt]);

  const start = useCallback((seconds) => setEndsAt(seconds > 0 ? Date.now() + seconds * 1000 : 0), []);
  return [secondsLeft, start];
}
