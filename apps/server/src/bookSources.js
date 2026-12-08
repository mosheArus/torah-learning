import { get } from './db.js';
import { sefariaUrl, summarizeBook } from './sefariaStructure.js';

export function cachedBook(title) {
  const row = get('SELECT data_json FROM sefaria_book WHERE title=?', title);
  return row ? JSON.parse(row.data_json) : null;
}
export function nodeBook(nodeId) {
  const row = get('SELECT * FROM knowledge_book WHERE node_id=?', nodeId);
  const book = row && cachedBook(row.title);
  return book ? { ...summarizeBook(book), optionKey: row.option_key } : null;
}
export function planSource(planId) {
  const row = get('SELECT * FROM text_plan_source WHERE plan_id=?', planId);
  return row ? { title: row.title, optionKey: row.option_key, units: JSON.parse(row.units_json), fetchedAt: row.fetched_at } : null;
}
export function sourceAssignment(assignment, source, firstUnit) {
  if (!assignment || !source) return assignment;
  const first = source.units[assignment.from - firstUnit], last = source.units[assignment.to - firstUnit];
  if (!first || !last) throw new Error('מבנה המסלול אינו תואם למקור');
  return { ...assignment, label: first.ref === last.ref ? first.label : `${first.label} — ${last.label}`,
    fromRef: first.ref, toRef: last.ref, sourceUrl: sefariaUrl(first.ref) };
}
