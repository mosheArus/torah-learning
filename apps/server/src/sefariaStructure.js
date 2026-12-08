// Convert Sefaria's schema + Shape data to explicit, ordered references. Counts
// are never inferred from printed editions or from an index's padded length.
export const SEFARIA_ORIGIN = 'https://www.sefaria.org';
export const sefariaUrl = ref => `${SEFARIA_ORIGIN}/${encodeURIComponent(ref.replaceAll(' ', '_'))}?lang=he`;
const MAX_UNITS = 50000;
const NAMES = {
  Chapter: ['פרק', 'פרקים'], Verse: ['פסוק', 'פסוקים'], Mishnah: ['משנה', 'משניות'],
  Halakhah: ['הלכה', 'הלכות'], Paragraph: ['פסקה', 'פסקאות'], Comment: ['קטע פירוש', 'קטעי פירוש'],
  Siman: ['סימן', 'סימנים'], Seif: ['סעיף', 'סעיפים'], Gate: ['שער', 'שערים'],
  Volume: ['כרך', 'כרכים'], Section: ['סעיף', 'סעיפים'], Line: ['קטע', 'קטעים'],
};
const INTEGER_TYPES = new Set(['Integer', 'Perek', 'Pasuk', 'Mishnah', 'Halakhah', 'Siman', 'Seif', 'Volume', 'Aliyah']);
const titleOf = (node, lang) => node.titles?.find(t => t.lang === lang && t.primary)?.text;
const present = value => Array.isArray(value) ? value.some(present) : Number.isSafeInteger(value) && value > 0;

function schemaLeaves(node, ref, heRef, out = []) {
  if (node.nodes) for (const child of node.nodes) {
    const en = titleOf(child, 'en') || child.key;
    const he = titleOf(child, 'he') || en;
    schemaLeaves(child, child.default ? ref : `${ref}, ${en}`, child.default ? heRef : `${heRef}, ${he}`, out);
  } else out.push({ node, ref, heRef });
  return out;
}
function shapeLeaves(shape, out = []) {
  if (Array.isArray(shape)) shape.forEach(s => shapeLeaves(s, out));
  else if (shape?.isComplex) shapeLeaves(shape.chapters, out);
  else if (shape?.title && shape.chapters !== undefined) out.push(shape);
  return out;
}
function offsetAt(node, depth, path) {
  let offset = node.index_offsets_by_depth?.[String(depth + 1)] ?? 0;
  for (const index of path) offset = Array.isArray(offset) ? offset[index] ?? 0 : offset;
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('חלוקה עם היסט לא נתמך');
  return offset;
}
function address(node, depth, index, path) {
  const n = index + 1 + offsetAt(node, depth, path);
  if (node.addressTypes?.[depth] === 'Talmud') {
    return { ref: `${Math.ceil(n / 2)}${n % 2 ? 'a' : 'b'}`, label: `${Math.ceil(n / 2)} ע״${n % 2 ? 'א' : 'ב'}` };
  }
  if (!INTEGER_TYPES.has(node.addressTypes?.[depth] || 'Integer')) throw new Error('צורת מספור לא נתמכת');
  return { ref: String(n), label: String(n) };
}

function unitsAt(leaf, shape, level) {
  const units = [];
  function walk(value, depth, path, refs, labels) {
    if (depth > level) return;
    const length = Array.isArray(value) ? value.length : value;
    if (!Number.isSafeInteger(length) || length < 0 || length > MAX_UNITS) throw new Error('היקף גדול או מבנה לא נתמך');
    for (let i = 0; i < length; i++) {
      const child = Array.isArray(value) ? value[i] : 1;
      if (!present(child)) continue; // e.g. Bavli 1a/1b are empty padding, not units.
      const a = address(leaf.node, depth, i, path);
      const nextRefs = [...refs, a.ref], nextLabels = [...labels, a.label];
      if (depth === level) {
        units.push({ ref: `${shape.title} ${nextRefs.join(':')}`, label: `${shape.heTitle || leaf.heRef} ${nextLabels.join(':')}` });
        if (units.length > MAX_UNITS) throw new Error('החלוקה גדולה מדי');
      } else if (Array.isArray(value)) walk(child, depth + 1, [...path, i], nextRefs, nextLabels);
    }
  }
  walk(shape.chapters, 0, [], [], []);
  return units;
}

export function normalizeBook(index, rawShape, fetchedAt = Date.now()) {
  if (!index?.title || !index.schema) throw new Error('לא נמצא ספר עם מבנה מזוהה בספריא');
  const title = index.title, heTitle = titleOf(index.schema, 'he') || index.heTitle || title;
  const leaves = schemaLeaves(index.schema, title, heTitle);
  const shapes = shapeLeaves(rawShape).filter(s => s.book === title || s.title === title || s.title.startsWith(title + ', '));
  const options = [], sections = [], notes = [];
  const add = (key, label, singular, plural, units, scope = title) => {
    if (units.length && units.length <= MAX_UNITS) options.push({ key, label, unitSingular: singular, unitPlural: plural, units, scope });
  };
  for (const shape of shapes) {
    const leaf = leaves.find(l => l.ref === shape.title);
    if (!leaf) { notes.push(`אין התאמה בטוחה למבנה של ${shape.heTitle || shape.title}`); continue; }
    const name = shape.heTitle || leaf.heRef;
    const counts = [];
    for (let level = 0; level < leaf.node.depth; level++) {
      try {
        const units = unitsAt(leaf, shape, level);
        const isAmud = leaf.node.addressTypes?.[level] === 'Talmud';
        const [singular, plural] = isAmud ? ['עמוד גמרא', 'עמודי גמרא'] : NAMES[leaf.node.sectionNames?.[level]] || ['יחידה', 'יחידות'];
        add(`${shape.title}|level:${level}`, `${name} — לפי ${plural}`, singular, plural, units, shape.title);
        counts.push({ label: plural, count: units.length });
        if (isAmud && level === 0) {
          const grouped = new Map();
          for (const unit of units) {
            const daf = unit.ref.match(/ (\d+)[ab]$/)?.[1];
            if (!daf) continue;
            const group = grouped.get(daf) || [];
            group.push(unit); grouped.set(daf, group);
          }
          const dafim = [...grouped].map(([daf, pages]) => ({
            ref: pages.length > 1 ? `${pages[0].ref}-${pages.at(-1).ref.split(' ').at(-1)}` : pages[0].ref,
            label: `${name} דף ${daf}${pages.length === 1 ? ` (${pages[0].ref.endsWith('a') ? 'ע״א' : 'ע״ב'} בלבד)` : ''}`,
          }));
          add(`${shape.title}|daf`, `${name} — לפי דפים`, 'דף', 'דפים', dafim, shape.title);
          counts.unshift({ label: 'דפים', count: dafim.length });
        }
      } catch { notes.push(`החלוקה ${leaf.node.sectionNames?.[level] || level + 1} ב־${name} אינה זמינה למעקב אוטומטי`); }
    }
    sections.push({ ref: shape.title, title: name, counts });
  }
  if (leaves.length > 1 && sections.length > 1) {
    const scopeLabel = sections.length === leaves.length ? 'כל הספר' : 'החלקים שהתקבלו';
    add('all|parts', `${scopeLabel} — לפי חלקים בספריא`, 'חלק', 'חלקים', sections.filter(s => s.counts.some(c => c.count)).map(s => ({ ref: s.ref, label: s.title })));
    const fullOptions = [...options];
    for (const plural of new Set(fullOptions.filter(o => o.key.includes('|level:')).map(o => o.unitPlural))) {
      const matches = sections.map(s => fullOptions.find(o => o.scope === s.ref && o.unitPlural === plural));
      if (matches.every(Boolean)) add(`all|${plural}`, `${scopeLabel} — לפי ${plural}`, matches[0].unitSingular, plural, matches.flatMap(o => o.units));
    }
  }
  // Alternative chapter divisions are explicit ranges supplied by Sefaria.
  const chapters = index.alt_structs?.Chapters?.nodes;
  if (Array.isArray(chapters) && chapters.length && chapters.every(c => c.wholeRef)) {
    add('alt|chapters', 'פרקי המסכת', 'פרק', 'פרקים', chapters.map((c, i) => ({ ref: c.wholeRef, label: `${heTitle} — פרק ${i + 1}: ${titleOf(c, 'he') || i + 1}` })));
    if (sections.length === 1 && !sections[0].counts.some(c => c.label === 'פרקים')) sections[0].counts.push({ label: 'פרקים', count: chapters.length });
  }
  if (sections.length < leaves.length) notes.push('המבנה שסופק מתאר חלקים זמינים מהחיבור; הקדמות או חלקים נוספים עשויים שלא להיכלל.');
  if (!options.length) notes.push('לא התקבל מבנה שאפשר לספור בבטחה. אפשר להוסיף ספר ידנית.');
  const preferred = options.find(o => o.key === 'all|parts') || options.find(o => o.key.endsWith('|daf')) || options[0];
  return { title, heTitle, categories: index.categories || [], sourceUrl: sefariaUrl(title), fetchedAt,
    options, sections, defaultOption: preferred?.key || '', notes: [...new Set(notes)],
    basis: 'המבנה והיחידות הזמינים בספריא; לא מספר העמודים במהדורה מודפסת.' };
}

export function summarizeBook(book) {
  return { ...book, options: book.options.map(({ units, ...option }) => ({ ...option, count: units.length, first: units[0], last: units.at(-1) })) };
}
