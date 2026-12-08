import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { makeLibrary, startServer } from './helpers.js';

async function fixture(fn) {
  const lib = makeLibrary(); let srv;
  try { srv = await startServer(lib.root); await fn(srv, lib); }
  finally { if (srv) await srv.stop(); lib.cleanup(); }
}
const upload = (srv, name, body) => fetch(`${srv.base}/api/study-aids/upload?${new URLSearchParams({ name })}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body });

test('uploaded Hebrew text is persisted, returned safely, searchable and pinnable', () => fixture(async (srv, lib) => {
  const response = await upload(srv, '../סיכום דרך תבונות.md', 'טענה — ראיה — פירכא\n<script>alert(1)</script>');
  assert.equal(response.status, 200);
  const a = await response.json();
  assert.equal(a.title, 'סיכום דרך תבונות'); assert.equal(a.originalName, 'סיכום דרך תבונות.md');
  assert.match(a.body, /טענה/);
  const file = await fetch(srv.base + a.fileUrl);
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
  assert.match(file.headers.get('content-type'), /text\/plain/);
  assert.match(file.headers.get('content-disposition'), /UTF-8/);
  assert.match(await file.text(), /<script>/);
  const edited = await srv.send('PATCH', `/api/study-aids/${a.id}`, { pinned: true, tags: 'גמרא, דרך תבונות', description: 'מבט מהיר', body: 'cannot replace uploaded file' });
  assert.equal(edited.body.pinned, true); assert.match(edited.body.body, /טענה/);
  const files = readdirSync(path.join(lib.root, 'data/study-aids'));
  assert.equal(files.length, 1); assert.match(files[0], /^[a-f0-9-]+\.md$/);
}));

test('quick summaries can be created and edited with literal text, and PDF download preserves bytes', () => fixture(async srv => {
  const summary = await srv.send('POST', '/api/study-aids', { title: 'כלל', body: 'מה הבנתי', tags: 'לוגיקה' });
  assert.equal(summary.status, 200); assert.equal(summary.body.fileUrl, null);
  const edited = await srv.send('PATCH', `/api/study-aids/${summary.body.id}`, { body: 'הבנה מדויקת יותר' });
  assert.equal(edited.body.body, 'הבנה מדויקת יותר');
  assert.equal((await srv.send('POST', '/api/study-aids', { title: 'ריק', body: '' })).status, 400);
  const pdf = Buffer.from('%PDF-1.4\n%%EOF');
  const uploaded = await upload(srv, 'source.pdf', pdf);
  assert.equal(uploaded.status, 200);
  const aid = await uploaded.json();
  const download = await fetch(srv.base + aid.fileUrl + '?download=1');
  assert.match(download.headers.get('content-disposition'), /^attachment;/);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), pdf);
}));

test('HTML uploads render as interactive isolated previews and otherwise download', () => fixture(async srv => {
  const response = await upload(srv, 'לוח.html', '<!doctype html><style>h1{color:navy}</style><h1>דף חזרה</h1><script>document.body.dataset.ran="yes"</script>');
  assert.equal(response.status, 200);
  const aid = await response.json();
  assert.equal(aid.mime, 'text/html'); assert.equal(aid.body, '');
  const preview = await fetch(srv.base + aid.fileUrl + '?preview=1');
  assert.match(preview.headers.get('content-type'), /^text\/html/);
  assert.match(preview.headers.get('content-disposition'), /^inline;/);
  assert.match(preview.headers.get('content-security-policy'), /sandbox allow-scripts allow-forms/);
  assert.match(preview.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(preview.headers.get('content-security-policy'), /script-src 'unsafe-inline'/);
  assert.match(preview.headers.get('content-security-policy'), /connect-src https: http:/);
  assert.match(await preview.text(), /דף חזרה/);
  const download = await fetch(srv.base + aid.fileUrl);
  assert.match(download.headers.get('content-disposition'), /^attachment;/);
}));

test('deleting an aid removes both its record and uploaded file', () => fixture(async (srv, lib) => {
  const response = await upload(srv, 'mistake.pdf', Buffer.from('%PDF-1.4\n%%EOF'));
  const aid = await response.json();
  assert.equal(readdirSync(path.join(lib.root, 'data/study-aids')).length, 1);
  const deleted = await srv.send('DELETE', `/api/study-aids/${aid.id}`);
  assert.equal(deleted.status, 200); assert.equal(deleted.body.deleted, true);
  assert.equal((await srv.get('/api/study-aids')).body.aids.length, 0);
  assert.equal(readdirSync(path.join(lib.root, 'data/study-aids')).length, 0);
  assert.equal((await fetch(srv.base + aid.fileUrl)).status, 404);
}));

test('AI skill cards support create, list, edit and delete', () => fixture(async srv => {
  const created = await srv.send('POST', '/api/study-aids/ai-skills', {
    title: 'סיכום סוגיה', category: 'גמרא', description: 'אחרי לימוד ראשוני',
    prompt: 'סכם את מהלך הסוגיה לפי טענה, ראיה, פירכא ותירוץ. אל תמציא מקורות.',
  });
  assert.equal(created.status, 200); assert.equal(created.body.category, 'גמרא');
  let listed = await srv.get('/api/study-aids/ai-skills');
  assert.equal(listed.body.skills.length, 1); assert.equal(listed.body.skills[0].title, 'סיכום סוגיה');
  const edited = await srv.send('PATCH', `/api/study-aids/ai-skills/${created.body.id}`, { title: 'סיכום וחזרה', category: 'חזרה' });
  assert.equal(edited.status, 200); assert.equal(edited.body.title, 'סיכום וחזרה'); assert.match(edited.body.prompt, /טענה/);
  assert.equal((await srv.send('POST', '/api/study-aids/ai-skills', { title: 'ללא הנחיה', prompt: '' })).status, 400);
  const deleted = await srv.send('DELETE', `/api/study-aids/ai-skills/${created.body.id}`);
  assert.equal(deleted.status, 200); assert.equal(deleted.body.deleted, true);
  listed = await srv.get('/api/study-aids/ai-skills');
  assert.equal(listed.body.skills.length, 0);
}));

test('rejects unsupported, mislabeled, empty and oversized uploads without leaving files or rows', () => fixture(async (srv, lib) => {
  for (const [name, body] of [['page.svg', '<script>1</script>'], ['bad.pdf', '<html>'], ['bad.png', 'not an image'], ['empty.txt', ''], ['bad.txt', Buffer.from([0xff, 0xfe])]]) {
    assert.equal((await upload(srv, name, body)).status, 400, name);
  }
  assert.equal((await upload(srv, 'big.pdf', Buffer.alloc(20 * 1024 * 1024 + 1))).status, 413);
  assert.equal((await srv.get('/api/study-aids')).body.aids.length, 0);
  assert.equal(readdirSync(path.join(lib.root, 'data/study-aids')).length, 0);
  assert.equal((await srv.get('/api/study-aids/999/file')).status, 404);
}));
