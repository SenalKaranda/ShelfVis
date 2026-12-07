import { useEffect, useState } from 'react';
import { DARK, LIGHT, type DrawTheme } from '../render/theme';

export type ThemeMode = 'system' | 'light' | 'dark';
const KEY = 'shelfvis.theme';

function readMode(): ThemeMode {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function useTheme() {
  const [mode, setMode] = useState<ThemeMode>(readMode);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const on = () => setSystemDark(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  const dark = mode === 'dark' || (mode === 'system' && systemDark);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  }, [dark]);

  const set = (m: ThemeMode) => {
    setMode(m);
    try {
      localStorage.setItem(KEY, m);
    } catch {
      /* ignore */
    }
  };
  const cycle = () => set(mode === 'system' ? (systemDark ? 'light' : 'dark') : mode === 'light' ? 'dark' : 'light');
  const draw: DrawTheme = dark ? DARK : LIGHT;
  return { mode, dark, draw, set, cycle };
}
