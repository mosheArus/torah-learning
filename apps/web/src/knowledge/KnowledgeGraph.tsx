import { useEffect, useRef, useState } from 'react';
import cytoscape, { type Core, type ElementDefinition } from 'cytoscape';
import { Expand, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { COLORS, RELATION, type KnowledgeNode, type KnowledgeEdge } from './types';

const STORAGE = 'torah.knowledge.layout.v1';
type Positions = Record<string, { x: number; y: number }>;
export default function KnowledgeGraph({ nodes, edges, selected, select, selectEdge }: {
  nodes: KnowledgeNode[]; edges: KnowledgeEdge[]; selected: number | null;
  select: (id: number) => void; selectEdge: (id: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const cy = useRef<Core | null>(null);
  const onSelect = useRef(select); onSelect.current = select;
  const onEdge = useRef(selectEdge); onEdge.current = selectEdge;
  const [error, setError] = useState(false);
  const [layoutVersion, setLayoutVersion] = useState(0);

  useEffect(() => {
    if (!container.current || !nodes.length) return;
    let saved: Positions = {};
    try { saved = JSON.parse(localStorage.getItem(STORAGE) || '{}'); } catch { /* Layout is optional. */ }
    const domains = [...new Set(nodes.map(n => n.domain))];
    const elements: ElementDefinition[] = [];
    domains.forEach((domain, i) => {
      const hub = `d:${domain}`;
      // A landscape arrangement leaves room for readable Hebrew labels when
      // the whole library is fitted to the viewport. Domain lines are purely
      // organizational; only explicit user edges assert content relationships.
      const columns = Math.min(4, domains.length);
      const center = { x: 220 + (i % columns) * 400, y: 200 + Math.floor(i / columns) * 420 };
      elements.push({ data: { id: hub, label: domain, color: COLORS[domain] || '#789', kind: 'domain' }, position: saved[hub] || center });
      const members = nodes.filter(n => n.domain === domain);
      members.forEach((n, j) => {
        const id = `n:${n.id}`;
        const a = j * Math.PI * 2 / members.length;
        const position = { x: center.x + 155 * Math.cos(a), y: center.y + 145 * Math.sin(a) };
        elements.push({ data: { id, nodeId: n.id, label: n.title, kind: n.kind, color: COLORS[domain] || '#789', understood: ['explain', 'recalled'].includes(n.understanding) ? 1 : 0 }, position: saved[id] || position });
        elements.push({ data: { id: `h:${n.id}`, source: hub, target: id }, classes: 'hierarchy' });
      });
    });
    const ids = new Set(nodes.map(n => n.id));
    for (const edge of edges) {
      if (ids.has(edge.fromId) && ids.has(edge.toId)) elements.push({ data: {
        id: `e:${edge.id}`, edgeId: edge.id, source: `n:${edge.fromId}`, target: `n:${edge.toId}`,
        label: RELATION[edge.relation], provenance: edge.provenance,
      }, classes: 'knowledge-link' });
    }
    try {
      setError(false);
      const instance = cytoscape({
        container: container.current, elements, minZoom: 0.2, maxZoom: 2.5, wheelSensitivity: 0.2,
        layout: Object.keys(saved).length ? { name: 'preset', padding: 45 }
          : { name: 'cose', animate: false, randomize: false, nodeDimensionsIncludeLabels: true,
            padding: 45, componentSpacing: 80, nodeRepulsion: () => 12000, idealEdgeLength: () => 100 },
        style: [
          { selector: 'node', style: { 'background-color': 'data(color)', label: 'data(label)', width: 34, height: 34,
            'font-family': 'Heebo, Arial, sans-serif', 'font-size': 23, 'text-valign': 'bottom', 'text-margin-y': 9,
            'text-wrap': 'wrap', 'text-max-width': '155px', 'border-width': 2, 'border-color': 'data(color)', 'background-opacity': 0.9 } },
          { selector: 'node[kind="domain"]', style: { width: 150, height: 90, shape: 'round-rectangle', 'font-size': 27, 'font-weight': 'bold', 'text-valign': 'center', 'text-margin-y': 0, 'background-opacity': 0.12, 'border-width': 1 } },
          { selector: 'node[kind="question"]', style: { shape: 'diamond', width: 35, height: 35 } },
          { selector: 'node[kind="concept"]', style: { shape: 'round-rectangle', width: 34, height: 28 } },
          { selector: 'node[understood=1]', style: { 'border-width': 4, 'border-color': '#4f7a4a' } },
          { selector: 'edge', style: { width: 3, 'line-color': '#8292a5', 'curve-style': 'bezier', opacity: 0.7 } },
          { selector: '.knowledge-link', style: { width: 4, opacity: 1, 'target-arrow-shape': 'triangle', 'target-arrow-color': '#8399ad', 'line-color': '#8399ad', label: 'data(label)', 'font-size': 20, 'text-rotation': 'autorotate', 'text-background-opacity': 1, 'text-background-padding': '3px' } },
          { selector: 'edge[provenance="suggestion"]', style: { 'line-style': 'dashed', 'line-color': '#c39346', 'target-arrow-color': '#c39346' } },
          { selector: 'edge[provenance="personal"]', style: { 'line-color': '#9382b0', 'target-arrow-color': '#9382b0' } },
          { selector: '.faded', style: { opacity: 0.24 } },
          { selector: '.chosen', style: { 'border-width': 5, 'border-color': '#e0b45c', 'background-opacity': 1 } },
        ],
      });
      cy.current = instance;
      // Fitting the whole library can make Hebrew labels too small. Adjust
      // their font after layout so increasing the font does not itself expand
      // the layout and shrink the viewport again.
      const zoom = instance.zoom();
      if (zoom < 0.5) {
        instance.style().selector('node[kind!="domain"]').style('font-size', Math.min(40, 11 / zoom))
          .selector('node[kind="domain"]').style('font-size', Math.min(44, 12 / zoom)).update();
      }
      const theme = () => {
        const root = getComputedStyle(document.documentElement);
        const fg = root.getPropertyValue('--foreground').trim() || '#18253b';
        const bg = root.getPropertyValue('--surface').trim() || '#fffdf9';
        instance.style().selector('node, edge').style('color', fg)
          .selector('.knowledge-link').style('text-background-color', bg).update();
      };
      theme();
      const themeObserver = new MutationObserver(theme);
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
      instance.on('tap', 'node', e => { const id = e.target.data('nodeId'); if (id) onSelect.current(id); });
      instance.on('tap', '.knowledge-link', e => onEdge.current(e.target.data('edgeId')));
      instance.on('dragfree', 'node', () => {
        try {
          const positions: Positions = JSON.parse(localStorage.getItem(STORAGE) || '{}');
          instance.nodes().forEach(n => { positions[n.id()] = n.position(); });
          localStorage.setItem(STORAGE, JSON.stringify(positions));
        } catch { /* No graph content relies on browser storage. */ }
      });
      const resize = () => { instance.resize(); instance.fit(undefined, 45); };
      const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
      resizeObserver?.observe(container.current);
      window.addEventListener('resize', resize);
      return () => { themeObserver.disconnect(); resizeObserver?.disconnect(); window.removeEventListener('resize', resize); instance.destroy(); cy.current = null; };
    } catch { setError(true); }
  }, [nodes, edges, layoutVersion]);

  useEffect(() => {
    const instance = cy.current;
    if (!instance) return;
    instance.elements().removeClass('faded chosen');
    if (selected) {
      const node = instance.getElementById(`n:${selected}`);
      if (node.length) {
        instance.elements().addClass('faded');
        node.closedNeighborhood().removeClass('faded');
        node.addClass('chosen');
      }
    }
  }, [selected, nodes, edges, layoutVersion]);

  return <div className="knowledge-graph-shell">
    <div className="knowledge-map-tools" aria-label="כלי תצוגת המפה">
      <button className="k-icon" aria-label="הגדל מפה" onClick={() => cy.current?.zoom(cy.current.zoom() * 1.2)}><ZoomIn size={17} /></button>
      <button className="k-icon" aria-label="הקטן מפה" onClick={() => cy.current?.zoom(cy.current.zoom() / 1.2)}><ZoomOut size={17} /></button>
      <button className="k-icon" aria-label="הצג את כל המפה" onClick={() => cy.current?.fit(undefined, 65)}><Expand size={17} /></button>
      <button className="k-icon" aria-label="אפס סידור מפה" onClick={() => { try { localStorage.removeItem(STORAGE); } catch {} setLayoutVersion(v => v + 1); }}><RotateCcw size={16} /></button>
    </div>
    <div ref={container} className="knowledge-graph" role="img" aria-label={`מפת ידע של ${nodes.length} פריטים. לבחירה באמצעות מקלדת השתמש ברשימת הפריטים שלצד המפה.`} />
    {error && <p className="k-graph-empty">המפה אינה זמינה בדפדפן הזה. כל הפריטים והקשרים זמינים ברשימה ובפרטי הפריט.</p>}
    {!nodes.length && <p className="k-graph-empty">אין פריטים שמתאימים לסינון. אפשר לנקות את המסננים או להוסיף פריט.</p>}
    <p className="knowledge-map-caption">גרור כדי לסדר · לחץ על פריט או קשר · קווים ללא חץ מציינים שיוך לתחום</p>
  </div>;
}
