import { useEffect } from 'react';
import { onLearningChange } from '../lib/learningEvents';
import { refreshProgress } from '../lib/progressStore';
import { refreshLibrary } from '../api';
import { refreshPlan } from '../plan/planStore';
import { loadDailyLearning } from './dailyLearningStore';

export function useLearningSync() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let running = false, dirty = false, disposed = false;
    const refresh = async () => {
      if (running || disposed) return;
      running = true; dirty = false;
      try {
        // Progress comes first: lesson rows read its in-memory view. Never
        // replace that view while leaving the containing library unnotified.
        await refreshProgress();
        if (!disposed) await Promise.allSettled([refreshLibrary(), refreshPlan(), loadDailyLearning({ force: true })]);
      } finally { running = false; if (dirty && !disposed) schedule(); }
    };
    const schedule = () => { dirty = true; if (timer) clearTimeout(timer); timer = setTimeout(() => { timer = null; void refresh(); }, 100); };
    const unsubscribe = onLearningChange(schedule);
    window.addEventListener('focus', schedule);
    return () => { disposed = true; unsubscribe(); window.removeEventListener('focus', schedule); if (timer) clearTimeout(timer); };
  }, []);
}
