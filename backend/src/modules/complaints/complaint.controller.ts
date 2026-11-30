import type { Request, RequestHandler } from 'express';
import type { ActionInput, ComplaintAction, CreateComplaintInput, ListComplaintsQuery } from '@grievance/shared';
import type { ComplaintService } from './complaint.service.js';

/** Already validated by validateParams(referenceIdParamsSchema). */
const ref = (params: Request['params']) => String(params.referenceId);

/** RFC 5987 value: encodeURIComponent leaves ' ( ) * unescaped, and ' delimits the charset in filename*. */
const rfc5987 = (name: string) => encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Thin HTTP mapping only (add-api-module step 3): request -> service -> response. */
export function complaintController(service: ComplaintService) {
  const noStore = (res: Parameters<RequestHandler>[1]) => res.setHeader('Cache-Control', 'private, no-store');

  const act = <A extends Exclude<ComplaintAction, 'assign' | 'reassign'>>(action: A): RequestHandler =>
    async (req, res) => {
      noStore(res);
      res.json(await service.act(req.auth!, ref(req.params), action, req.body as ActionInput<A>));
    };

  return {
    create: (async (req, res) => {
      const file = req.file ? { buffer: req.file.buffer, originalname: req.file.originalname } : undefined;
      res.status(201).json(await service.create(req.auth!, req.body as CreateComplaintInput, file));
    }) satisfies RequestHandler,

    list: (async (req, res) => {
      noStore(res);
      res.json(await service.list(req.auth!, req.query as unknown as ListComplaintsQuery));
    }) satisfies RequestHandler,

    get: (async (req, res) => {
      noStore(res);
      res.json(await service.get(req.auth!, ref(req.params)));
    }) satisfies RequestHandler,

    events: (async (req, res) => {
      noStore(res);
      res.json({ items: await service.events(req.auth!, ref(req.params)) });
    }) satisfies RequestHandler,

    start: act('start'),
    resolve: act('resolve'),
    reject: act('reject'),
    withdraw: act('withdraw'),
    confirm: act('confirm'),
    pushback: act('pushback'),

    reassign: (async (req, res) => {
      noStore(res);
      res.json(await service.reassign(req.auth!, ref(req.params), req.body as ActionInput<'reassign'>));
    }) satisfies RequestHandler,

    /** F4 / H6: download-only, sandboxed, never cached; the storage key never leaves the server. */
    download: (async (req, res, next) => {
      const { attachment, open } = await service.download(req.auth!, ref(req.params), String(req.params.attachmentId));
      const headers: Record<string, string> = {
        'Content-Type': attachment.detectedMime,
        'Content-Length': String(attachment.size),
        'Content-Disposition': `attachment; filename*=UTF-8''${rfc5987(attachment.originalName)}`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
        'Content-Security-Policy': 'sandbox',
      };
      for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
      const stream = open();
      stream.on('error', (err) => {
        if (res.headersSent) return void res.destroy(err as Error);
        // Nothing sent yet: drop the download headers and let the error handler answer generically (S9).
        for (const k of Object.keys(headers)) if (k !== 'X-Content-Type-Options' && k !== 'Cache-Control') res.removeHeader(k);
        next(err);
      });
      stream.pipe(res);
    }) satisfies RequestHandler,

    assign: (async (req, res) => {
      noStore(res);
      res.json(await service.assign(req.auth!, ref(req.params), req.body as ActionInput<'assign'>));
    }) satisfies RequestHandler,
  };
}
