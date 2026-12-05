import { useEffect, useState } from 'react';

/** A value that only updates after it has stopped changing for `ms`. */
export const useDebounced = <T,>(value: T, ms: number) => {
  const [v, setV] = useState(value);
  useEffect(() => { const id = window.setTimeout(() => setV(value), ms); return () => window.clearTimeout(id); }, [value, ms]);
  return v;
};
