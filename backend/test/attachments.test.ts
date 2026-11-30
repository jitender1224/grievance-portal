import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { AttachmentModel } from '../src/modules/attachments/attachment.model.js';
import { sanitizeFilename } from '../src/modules/attachments/file-inspect.js';
import { ComplaintEventModel } from '../src/modules/complaint-events/complaint-event.model.js';
import { ComplaintModel } from '../src/modules/complaints/complaint.model.js';
import { EXE, HTML, JS, PDF, PDF_HTML_POLYGLOT, SVG, ZIP, hasExif, imageWithGps } from './fixtures.js';
import { COMPLAINT_INPUT, TestClient, buildApp, listFiles, loginAs, seedTestCatalog, useTestDb } from './helpers.js';

useTestDb();

const FIELDS = { categoryCode: 'WATER_SUPPLY', ...COMPLAINT_INPUT };
const MB = 1024 * 1024;

async function setup() {
  const catalog = await seedTestCatalog();
  const ctx = buildApp();
  const citizen = await loginAs(ctx.app, 'CITIZEN');
  return { ...catalog, ctx, citizen };
}

type Setup = Awaited<ReturnType<typeof setup>>;

async function fileWith(s: Setup, content: Buffer, filename = 'receipt.pdf', contentType = 'application/pdf') {
  const res = await s.citizen.client.upload('/api/complaints', FIELDS, [{ content, filename, contentType }]);
  return res;
}

async function nothingStored(s: Setup) {
  expect(await ComplaintModel.countDocuments()).toBe(0);
  expect(await AttachmentModel.countDocuments()).toBe(0);
  expect(listFiles(s.ctx.uploadDir)).toEqual([]);
}

describe('attachment on creation (DESIGN.md section 5, plan 03 H2-H5)', () => {
  it('stores a real PDF under a UUID path outside the app, 0600, with an ATTACHMENT_ADDED event', async () => {
    const s = await setup();
    const res = await fileWith(s, PDF, 'water bill.pdf');
    expect(res.status).toBe(201);

    const complaint = await ComplaintModel.findOne({ referenceId: res.body.referenceId }).lean();
    const att = await AttachmentModel.findOne({ complaintId: complaint!._id }).lean();
    expect(att).toMatchObject({ detectedMime: 'application/pdf', size: PDF.length, originalName: 'water bill.pdf' });
    expect(att!.sha256).toBe(createHash('sha256').update(PDF).digest('hex'));
    expect(complaint!.attachmentIds.map(String)).toEqual([att!._id.toString()]);

    const files = listFiles(s.ctx.uploadDir);
    expect(files).toHaveLength(1);
    const rel = files[0]!.slice(s.ctx.uploadDir.length + 1);
    expect(rel).toMatch(/^[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f-]{36}$/);
    expect(rel).not.toContain('bill');
    expect(statSync(files[0]!).mode & 0o777).toBe(0o600);
    expect(readFileSync(files[0]!).equals(PDF)).toBe(true);

    const events = await ComplaintEventModel.find({ complaintId: complaint!._id }).sort({ seq: 1 }).lean();
    expect(events.map((e) => e.type)).toEqual(['CREATED', 'ATTACHMENT_ADDED', 'STATUS_CHANGED']);
    expect(events[1]!.metadata?.attachmentId?.toString()).toBe(att!._id.toString());
    expect(JSON.stringify(events)).not.toContain('water bill');

    const detail = await s.citizen.client.get(`/api/complaints/${res.body.referenceId}`);
    expect(detail.body.attachments).toEqual([{ id: att!._id.toString(), originalName: 'water bill.pdf', mime: 'application/pdf', size: PDF.length }]);
    expect(JSON.stringify(detail.body)).not.toContain(att!.storageKey);
  });

  it('accepts multipart without a file, and JSON creation still works', async () => {
    const s = await setup();
    expect((await s.citizen.client.upload('/api/complaints', FIELDS)).status).toBe(201);
    expect((await s.citizen.client.post('/api/complaints', FIELDS)).status).toBe(201);
    expect(await AttachmentModel.countDocuments()).toBe(0);
  });

  it.each([
    ['HTML renamed .pdf with a PDF content type', HTML, 'invoice.pdf', 'application/pdf'],
    ['SVG with script renamed .png', SVG, 'photo.png', 'image/png'],
    ['JavaScript renamed .jpg', JS, 'photo.jpg', 'image/jpeg'],
    ['Windows executable renamed .pdf', EXE, 'scan.pdf', 'application/pdf'],
    ['ZIP archive renamed .jpg', ZIP, 'photo.jpg', 'image/jpeg'],
    ['empty file', Buffer.alloc(0), 'empty.pdf', 'application/pdf'],
  ])('rejects a disguised file: %s -> 400 UNSUPPORTED_FILE_TYPE, nothing stored (F1)', async (_label, content, filename, type) => {
    const s = await setup();
    const res = await fileWith(s, content, filename, type);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
    await nothingStored(s);
  });

  it('rejects a PNG whose bytes are fine but whose decode fails (truncated image)', async () => {
    const s = await setup();
    const png = await imageWithGps('png');
    const res = await fileWith(s, png.subarray(0, 60), 'cut.png', 'image/png');
    expect(res.status).toBe(400);
    await nothingStored(s);
  });

  it('enforces 5 MB at the parser: 5 MB + 1 byte -> 413, nothing stored (F2)', async () => {
    const s = await setup();
    const big = Buffer.concat([PDF, Buffer.alloc(5 * MB + 1 - PDF.length, 0x20)]);
    const res = await fileWith(s, big, 'big.pdf');
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    await nothingStored(s);
  });

  it('allows exactly 5 MB, and handles it quickly (no per-request work that scales with the body, e.g. log masking)', async () => {
    const s = await setup();
    const max = Buffer.concat([PDF, Buffer.alloc(5 * MB - PDF.length, 0x20)]);
    const t = performance.now();
    expect((await fileWith(s, max, 'max.pdf')).status).toBe(201);
    expect(performance.now() - t).toBeLessThan(5000); // was ~13 s when the log formatter deep-walked req.file.buffer
  });

  it('allows one file only, under the field name "attachment"', async () => {
    const s = await setup();
    const two = await s.citizen.client.upload('/api/complaints', FIELDS, [
      { content: PDF, filename: 'a.pdf' },
      { content: PDF, filename: 'b.pdf' },
    ]);
    expect(two.status).toBe(400);
    const wrongField = await s.citizen.client.upload('/api/complaints', FIELDS, [{ field: 'file', content: PDF, filename: 'a.pdf' }]);
    expect(wrongField.status).toBe(400);
    await nothingStored(s);
  });

  it('re-encodes JPEG and PNG so EXIF GPS is gone (DPDP)', async () => {
    const s = await setup();
    for (const format of ['jpeg', 'png'] as const) {
      const original = await imageWithGps(format);
      expect(await hasExif(original)).toBe(true);
      const res = await fileWith(s, original, `photo.${format}`, `image/${format}`);
      expect(res.status).toBe(201);
      const att = await AttachmentModel.findOne({ detectedMime: `image/${format}` }).lean();
      const stored = listFiles(s.ctx.uploadDir).map((f) => readFileSync(f)).find((b) => createHash('sha256').update(b).digest('hex') === att!.sha256);
      expect(stored).toBeDefined();
      expect(await hasExif(stored!)).toBe(false);
    }
  });

  it('keeps only a sanitised display name: no path segments', async () => {
    const s = await setup();
    const res = await fileWith(s, PDF, '..\\..//etc/passwd.pdf');
    expect(res.status).toBe(201);
    expect((await AttachmentModel.findOne().lean())?.originalName).toBe('passwd.pdf');
  });

  it('rejects a filename with a NUL byte at the parser (400), nothing stored', async () => {
    const s = await setup();
    expect((await fileWith(s, PDF, 'scan\u0000.pdf')).status).toBe(400);
    await nothingStored(s);
  });

  it('sanitizeFilename strips control characters, path segments and dot names', () => {
    expect(sanitizeFilename('a\u0007b\u001f\u007fc.pdf')).toBe('abc.pdf');
    expect(sanitizeFilename('C:\\Users\\me\\scan.pdf')).toBe('scan.pdf');
    expect(sanitizeFilename('..')).toBe('attachment');
    expect(sanitizeFilename('   ')).toBe('attachment');
    expect(sanitizeFilename('x'.repeat(300) + '.pdf')).toHaveLength(120);
  });

  it('multipart still needs CSRF (S6), a citizen (403) and strict fields (S1, S2)', async () => {
    const s = await setup();
    const noCsrf = await s.citizen.client.upload('/api/complaints', FIELDS, [{ content: PDF, filename: 'a.pdf' }], { csrf: false });
    expect(noCsrf.status).toBe(403);
    const officer = await loginAs(s.ctx.app, 'OFFICER', { departmentId: s.water });
    expect((await officer.client.upload('/api/complaints', FIELDS, [{ content: PDF, filename: 'a.pdf' }])).status).toBe(403);
    expect((await s.citizen.client.upload('/api/complaints', { ...FIELDS, status: 'RESOLVED' })).status).toBe(400);
    expect((await s.citizen.client.upload('/api/complaints', { ...FIELDS, 'title[$ne]': 'x' })).status).toBe(400);
    await nothingStored(s);
  });

  it('needs a session (401)', async () => {
    const s = await setup();
    // A pre-session CSRF token passes the CSRF check, so the auth check is what answers.
    const res = await new TestClient(s.ctx.app).upload('/api/complaints', FIELDS, [{ content: PDF, filename: 'a.pdf' }]);
    expect(res.status).toBe(401);
    await nothingStored(s);
  });
});

describe('GET /api/complaints/:referenceId/attachments/:attachmentId (F4, H6)', () => {
  async function withAttachment(content = PDF) {
    const s = await setup();
    const res = await fileWith(s, content, 'water bill.pdf');
    const ref = res.body.referenceId as string;
    const att = (await AttachmentModel.findOne().lean())!;
    return { ...s, ref, attId: att._id.toString(), url: `/api/complaints/${ref}/attachments/${att._id.toString()}` };
  }

  it('streams the bytes to the owner with download-only, sandboxed headers', async () => {
    const s = await withAttachment();
    const res = await s.citizen.client.get(s.url);
    expect(res.status).toBe(200);
    expect(Buffer.from(res.body as Buffer).equals(PDF)).toBe(true);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe("attachment; filename*=UTF-8''water%20bill.pdf");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.headers['content-security-policy']).toBe('sandbox');
  });

  it("encodes the download name per RFC 5987, so quotes and parentheses cannot break the header", async () => {
    const s = await setup();
    const res = await fileWith(s, PDF, "it's (final) *copy*.pdf");
    const att = (await AttachmentModel.findOne().lean())!;
    const dl = await s.citizen.client.get(`/api/complaints/${res.body.referenceId}/attachments/${att._id.toString()}`);
    expect(dl.headers['content-disposition']).toBe("attachment; filename*=UTF-8''it%27s%20%28final%29%20%2Acopy%2A.pdf");
  });

  it('serves a PDF/HTML polyglot only as a sandboxed PDF download, never as HTML', async () => {
    const s = await withAttachment(PDF_HTML_POLYGLOT);
    const res = await s.citizen.client.get(s.url);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/^attachment;/);
    expect(res.headers['content-security-policy']).toBe('sandbox');
  });

  it('lets the current department and admins download', async () => {
    const s = await withAttachment();
    const officer = await loginAs(s.ctx.app, 'OFFICER', { departmentId: s.water });
    const admin = await loginAs(s.ctx.app, 'ADMIN');
    expect((await officer.client.get(s.url)).status).toBe(200);
    expect((await admin.client.get(s.url)).status).toBe(200);
  });

  it('refuses unauthorised access: another citizen, another department (404), no session (401)', async () => {
    const s = await withAttachment();
    const other = await loginAs(s.ctx.app, 'CITIZEN');
    const electricity = await loginAs(s.ctx.app, 'OFFICER', { departmentId: s.electricity });
    for (const client of [other.client, electricity.client]) {
      const res = await client.get(s.url);
      expect(res.status).toBe(404);
      expect(res.headers['content-disposition']).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain('%PDF');
    }
    expect((await new TestClient(s.ctx.app).get(s.url)).status).toBe(401);
  });

  it('refuses an attachment id that belongs to another complaint (no cross-complaint reads), 400 for a malformed id', async () => {
    const s = await withAttachment();
    // The same citizen owns both complaints, so only the attachment<->complaint binding protects this.
    const second = await s.citizen.client.post('/api/complaints', FIELDS);
    expect((await s.citizen.client.get(`/api/complaints/${second.body.referenceId}/attachments/${s.attId}`)).status).toBe(404);
    expect((await s.citizen.client.get(`/api/complaints/${s.ref}/attachments/${new mongoose.Types.ObjectId().toString()}`)).status).toBe(404);
    expect((await s.citizen.client.get(`/api/complaints/${s.ref}/attachments/..%2F..%2Fetc%2Fpasswd`)).status).toBe(400);
  });

  it('rate-limits downloads per user: the 121st in 15 minutes gets 429 (S7, H6)', async () => {
    const s = await withAttachment();
    for (let i = 0; i < 120; i++) expect((await s.citizen.client.get(s.url)).status).toBe(200);
    expect((await s.citizen.client.get(s.url)).status).toBe(429);
  });

  it('a file missing from storage gives a generic 500 without download headers (S9)', async () => {
    const s = await withAttachment();
    for (const f of listFiles(s.ctx.uploadDir)) (await import('node:fs')).rmSync(f);
    const res = await s.citizen.client.get(s.url);
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(res.headers['content-disposition']).toBeUndefined();
  });

  it('never exposes the storage key and attachments cannot be changed or deleted (immutable, C4)', async () => {
    const s = await withAttachment();
    const detail = await s.citizen.client.get(`/api/complaints/${s.ref}`);
    expect(detail.body.attachments[0]).not.toHaveProperty('storageKey');
    await expect(AttachmentModel.updateOne({}, { $set: { originalName: 'x.pdf' } })).rejects.toThrow(/append-only/);
    await expect(AttachmentModel.deleteOne({})).rejects.toThrow(/append-only/);
  });
});
