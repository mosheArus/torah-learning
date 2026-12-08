// One invalidation signal for learning writes. Storage carries no learning data;
// it only tells other tabs to reload the server's canonical state.
const EVENT = 'torah:learning-changed';
const KEY = 'torah.learning.changed';
export function notifyLearningChange() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(EVENT));
  try { localStorage.setItem(KEY, `${Date.now()}:${Math.random()}`); } catch { /* same-tab updates still work */ }
}
export function onLearningChange(callback) {
  if (typeof window === 'undefined') return () => {};
  const storage = event => { if (event.key === KEY) callback(); };
  window.addEventListener(EVENT, callback);
  window.addEventListener('storage', storage);
  return () => { window.removeEventListener(EVENT, callback); window.removeEventListener('storage', storage); };
}
