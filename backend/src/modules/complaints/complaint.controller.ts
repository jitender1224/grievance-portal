import type { Request, RequestHandler } from 'express';
import type { ActionInput, ComplaintAction, CreateComplaintInput, ListComplaintsQuery } from '@grievance/shared';
import type { ComplaintService } from './complaint.service.js';

/** Already validated by validateParams(referenceIdParamsSchema). */
const ref = (params: Request['params']) => String(params.referenceId);

/** Thin HTTP mapping only (add-api-module step 3): request -> service -> response. */
export function complaintController(service: ComplaintService) {
  const noStore = (res: Parameters<RequestHandler>[1]) => res.setHeader('Cache-Control', 'private, no-store');

  const act = <A extends Exclude<ComplaintAction, 'assign'>>(action: A): RequestHandler =>
    async (req, res) => {
      noStore(res);
      res.json(await service.act(req.auth!, ref(req.params), action, req.body as ActionInput<A>));
    };

  return {
    create: (async (req, res) => {
      res.status(201).json(await service.create(req.auth!, req.body as CreateComplaintInput));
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

    assign: (async (req, res) => {
      noStore(res);
      res.json(await service.assign(req.auth!, ref(req.params), req.body as ActionInput<'assign'>));
    }) satisfies RequestHandler,
  };
}
