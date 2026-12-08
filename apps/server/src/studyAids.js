import express, { Router } from 'express';
import { mkdirSync, writeFileSync, unlinkSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { all, get, run } from './db.js';

const TYPES = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.txt': 'text/plain', '.md': 'text/plain', '.html': 'text/html', '.htm': 'text/html', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
const MAX = 20 * 1024 * 1024;
function text(value, max, required = false) {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) throw new Error('יש להזין טקסט באורך תקין');
  return value.trim();
}
function shape(row) {
  return { id: row.aid_id, title: row.title, description: row.description, tags: row.tags,
    body: row.body, originalName: row.original_name, mime: row.mime, size: row.size_bytes,
    pinned: !!row.pinned, createdAt: row.created_at, updatedAt: row.updated_at,
    fileUrl: row.filename ? `/api/study-aids/${row.aid_id}/file` : null };
}
function aid(id) {
  const row = get('SELECT * FROM study_aid WHERE aid_id=?', Number(id));
  if (!row) throw new Error('עזר הלימוד לא נמצא');
  return row;
}
function skillShape(row) {
  return { id: row.skill_id, title: row.title, category: row.category, description: row.description,
    prompt: row.prompt, createdAt: row.created_at, updatedAt: row.updated_at };
}
function skill(id) {
  const row = get('SELECT * FROM ai_skill WHERE skill_id=?', Number(id));
  if (!row) throw new Error('תבנית ה־AI לא נמצאה');
  return row;
}
function validateFile(buffer, ext) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error('הקובץ ריק');
  if (!TYPES[ext]) throw new Error('אפשר להעלות PDF, תמונה (PNG/JPG/WebP), טקסט, Markdown, HTML או DOCX');
  const valid = ext === '.pdf' ? buffer.subarray(0, 5).toString() === '%PDF-'
    : ext === '.png' ? buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    : ['.jpg', '.jpeg'].includes(ext) ? buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255
    : ext === '.webp' ? buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP'
    : ext === '.docx' ? buffer.subarray(0, 4).equals(Buffer.from([80,75,3,4])) : true;
  if (!valid) throw new Error('תוכן הקובץ אינו מתאים לסיומת שלו');
  if (['.txt', '.md', '.html', '.htm'].includes(ext)) {
    try { const content = new TextDecoder('utf-8', { fatal: true }).decode(buffer); if (content.includes('\0')) throw new Error(); return ['.html', '.htm'].includes(ext) ? '' : content; }
    catch { throw new Error('קובץ הטקסט צריך להיות בקידוד UTF-8'); }
  }
  return '';
}
export function createStudyAidsRouter(dataDir) {
  const router = Router();
  const directory = path.join(dataDir, 'study-aids');
  mkdirSync(directory, { recursive: true });
  const handle = fn => (req, res) => { try { res.json(fn(req)); } catch (e) { res.status(400).json({ error: e.message }); } };
  router.get('/', handle(() => ({ aids: all('SELECT * FROM study_aid ORDER BY pinned DESC, updated_at DESC, aid_id DESC').map(shape) })));
  router.get('/ai-skills', handle(() => ({ skills: all('SELECT * FROM ai_skill ORDER BY updated_at DESC, skill_id DESC').map(skillShape) })));
  router.post('/ai-skills', handle(req => {
    const title = text(req.body.title, 200, true);
    const category = text(req.body.category ?? '', 80);
    const description = text(req.body.description ?? '', 1000);
    const prompt = text(req.body.prompt, 50000, true);
    const now = Date.now();
    const result = run('INSERT INTO ai_skill(title,category,description,prompt,created_at,updated_at) VALUES(?,?,?,?,?,?)', title, category, description, prompt, now, now);
    return skillShape(skill(result.lastInsertRowid));
  }));
  router.patch('/ai-skills/:id', handle(req => {
    const row = skill(req.params.id);
    const title = text(req.body.title ?? row.title, 200, true);
    const category = text(req.body.category ?? row.category, 80);
    const description = text(req.body.description ?? row.description, 1000);
    const prompt = text(req.body.prompt ?? row.prompt, 50000, true);
    run('UPDATE ai_skill SET title=?,category=?,description=?,prompt=?,updated_at=? WHERE skill_id=?', title, category, description, prompt, Date.now(), row.skill_id);
    return skillShape(skill(row.skill_id));
  }));
  router.delete('/ai-skills/:id', handle(req => ({ deleted: !!run('DELETE FROM ai_skill WHERE skill_id=?', skill(req.params.id).skill_id).changes })));
  router.post('/upload', express.raw({ type: 'application/octet-stream', limit: MAX }), handle(req => {
    const original = text(req.query.name, 250, true).replaceAll('\\', '/').split('/').pop();
    const ext = path.extname(original).toLowerCase();
    const body = validateFile(req.body, ext);
    if (body.length > 100000) throw new Error('טקסט לתצוגה מהירה מוגבל ל־100,000 תווים; לקובץ ארוך השתמש ב־PDF');
    const filename = randomUUID() + ext;
    const dest = path.join(directory, filename);
    writeFileSync(dest, req.body, { flag: 'wx' });
    try {
      const now = Date.now();
      const result = run('INSERT INTO study_aid(title,body,filename,original_name,mime,size_bytes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)', original.replace(/\.[^.]+$/, '') || original, body, filename, original, TYPES[ext], req.body.length, now, now);
      return shape(aid(result.lastInsertRowid));
    } catch (e) { unlinkSync(dest); throw e; }
  }));
  router.post('/', handle(req => {
    const title = text(req.body.title, 250, true);
    const body = text(req.body.body, 100000, true);
    const description = text(req.body.description ?? '', 2000);
    const tags = text(req.body.tags ?? '', 1000);
    const now = Date.now();
    return shape(aid(run('INSERT INTO study_aid(title,body,description,tags,created_at,updated_at) VALUES(?,?,?,?,?,?)', title, body, description, tags, now, now).lastInsertRowid));
  }));
  router.patch('/:id', handle(req => {
    const row = aid(req.params.id);
    if (req.body.pinned !== undefined && typeof req.body.pinned !== 'boolean') throw new Error('מצב העזר לא תקין');
    const title = text(req.body.title ?? row.title, 250, true);
    const description = text(req.body.description ?? row.description, 2000);
    const tags = text(req.body.tags ?? row.tags, 1000);
    // Uploaded files are immutable; edit their metadata or upload a new version.
    const body = row.filename ? row.body : text(req.body.body ?? row.body, 100000, true);
    run('UPDATE study_aid SET title=?,description=?,tags=?,body=?,pinned=?,updated_at=? WHERE aid_id=?', title, description, tags, body, req.body.pinned ?? row.pinned, Date.now(), row.aid_id);
    return shape(aid(row.aid_id));
  }));
  router.delete('/:id', handle(req => {
    const row = aid(req.params.id);
    const deleted = run('DELETE FROM study_aid WHERE aid_id=?', row.aid_id).changes;
    // Stored names are generated by this module. basename also keeps a damaged
    // database row from ever making deletion reach outside the upload folder.
    if (row.filename) rmSync(path.join(directory, path.basename(row.filename)), { force: true });
    return { deleted: !!deleted };
  }));
  router.get('/:id/file', (req, res) => {
    let row;
    try { row = aid(req.params.id); } catch { return res.status(404).json({ error: 'העזר לא נמצא' }); }
    if (!row.filename || !existsSync(path.join(directory, row.filename))) return res.status(404).json({ error: 'הקובץ אינו זמין' });
    const htmlPreview = row.mime === TYPES['.html'] && req.query.preview === '1';
    const inline = req.query.download !== '1' && row.mime !== TYPES['.docx'] && (row.mime !== TYPES['.html'] || htmlPreview);
    res.set('Content-Type', row.mime + (['text/plain', 'text/html'].includes(row.mime) ? '; charset=utf-8' : ''));
    res.set('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="study-aid${path.extname(row.filename)}"; filename*=UTF-8''${encodeURIComponent(row.original_name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))}`);
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Security-Policy', row.mime === TYPES['.html']
      ? "sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' https: http: data: blob:; style-src 'unsafe-inline' https: http: data:; img-src https: http: data: blob:; font-src https: http: data:; connect-src https: http:; media-src https: http: data: blob:; frame-src https: http:; worker-src blob:; form-action https: http:; base-uri 'none'; frame-ancestors 'self'"
      : "default-src 'none'; frame-ancestors 'self'");
    res.sendFile(path.join(directory, row.filename));
  });
  router.use((error, req, res, next) => {
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'הקובץ גדול מדי — אפשר עד 20 MB' });
    next(error);
  });
  return router;
}
