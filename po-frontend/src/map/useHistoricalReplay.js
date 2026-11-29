import { useEffect, useRef, useState } from 'react';

export default function useHistoricalReplay(site) {
  const cache = useRef(new Map());
  const [request, setRequest] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!site || cache.current.has(site)) return;
    const controller = new AbortController();
    fetch(`${import.meta.env.BASE_URL}replays/${site}.json`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Historical replay could not load');
        return response.json();
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        cache.current.set(site, data);
        setRequest({ site, attempt, error: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setRequest({ site, attempt, error: true });
      });
    return () => controller.abort();
  }, [site, attempt]);

  const replay = cache.current.get(site);
  const error = request?.site === site && request.attempt === attempt && request.error;
  return { replay, error, retry: () => setAttempt((current) => current + 1) };
}
