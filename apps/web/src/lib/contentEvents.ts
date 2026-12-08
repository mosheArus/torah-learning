// Metadata writes invalidate only the views that use them. The storage message
// carries a topic, never personal content, and reaches sibling browser tabs.
import { useEffect, useRef } from 'react';

export type ContentTopic = 'study-aids' | 'notes' | 'series-details' | 'my-voice';
const EVENT = 'torah:content-changed';
const KEY = 'torah.content.changed';

export function notifyContentChange(topic: ContentTopic) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: topic }));
  try { localStorage.setItem(KEY, JSON.stringify({ topic, nonce: `${Date.now()}:${Math.random()}` })); } catch { /* local updates still work */ }
}

export function useContentRefresh(topic: ContentTopic, reload: () => void | Promise<unknown>) {
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    const refresh = () => { void Promise.resolve(latest.current()).catch(() => {}); };
    const changed = (event: Event) => { if ((event as CustomEvent).detail === topic) refresh(); };
    const storage = (event: StorageEvent) => {
      if (event.key !== KEY || !event.newValue) return;
      try { if (JSON.parse(event.newValue).topic === topic) refresh(); } catch { /* ignore unrelated malformed signals */ }
    };
    window.addEventListener(EVENT, changed);
    window.addEventListener('storage', storage);
    window.addEventListener('focus', refresh);
    return () => { window.removeEventListener(EVENT, changed); window.removeEventListener('storage', storage); window.removeEventListener('focus', refresh); };
  }, [topic]);
}
