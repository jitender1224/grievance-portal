import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { COMPLAINT_STATUSES, type ComplaintStatus } from '@grievance/shared';
import { ComplaintEventModel } from '../src/modules/complaint-events/complaint-event.model.js';
import { ComplaintNoteModel } from '../src/modules/complaint-events/complaint-note.model.js';
import { ComplaintModel } from '../src/modules/complaints/complaint.model.js';
import { DAY, NOTE, buildApp, fileComplaint, forceState, loginAs, seedTestCatalog, useTestDb, type TestClient } from './helpers.js';

useTestDb();

type Action = 'start' | 'resolve' | 'reject' | 'withdraw' | 'confirm' | 'pushback' | 'assign';

/** DESIGN.md section 1: the only (action, from) pairs that may succeed. Everything else must fail. */
const ALLOWED: Record<Action, { role: 'CITIZEN' | 'OFFICER' | 'ADMIN'; from: ComplaintStatus[]; to: ComplaintStatus }> = {
  start: { role: 'OFFICER', from: ['ASSIGNED', 'REOPENED'], to: 'IN_PROGRESS' },
  resolve: { role: 'OFFICER', from: ['IN_PROGRESS'], to: 'RESOLVED' },
  reject: { role: 'OFFICER', from: ['ASSIGNED', 'IN_PROGRESS'], to: 'REJECTED' },
  withdraw: { role: 'CITIZEN', from: ['SUBMITTED', 'ASSIGNED'], to: 'WITHDRAWN' },
  confirm: { role: 'CITIZEN', from: ['RESOLVED'], to: 'CLOSED' },
  pushback: { role: 'CITIZEN', from: ['RESOLVED'], to: 'REOPENED' },
  assign: { role: 'ADMIN', from: ['SUBMITTED'], to: 'ASSIGNED' },
};

async function setup() {
  const catalog = await seedTestCatalog();
  const ctx = buildApp();
  const citizen = await loginAs(ctx.app, 'CITIZEN');
  const officer = await loginAs(ctx.app, 'OFFICER', { departmentId: catalog.water });
  const admin = await loginAs(ctx.app, 'ADMIN');
  const clients = { CITIZEN: citizen.client, OFFICER: officer.client, ADMIN: admin.client };
  return { ...catalog, ctx, citizen, officer, admin, clients };
}

type Setup = Awaited<ReturnType<typeof setup>>;

function bodyFor(action: Action, s: Setup): Record<string, unknown> {
  switch (action) {
    case 'start':
    case 'resolve':
    case 'pushback':
      return { note: NOTE };
    case 'reject':
      return { note: NOTE, reasonCode: 'DUPLICATE' };
    case 'assign':
      return { departmentId: s.water.toString() };
    default:
      return {};
  }
}

/** Puts a fresh Water complaint into `status` with every field that state needs. */
async function complaintIn(s: Setup, status: ComplaintStatus): Promise<string> {
  const { referenceId } = await fileComplaint(s.citizen.client);
  const now = s.ctx.clock.now();
  await forceState(referenceId, {
    status,
    assignedOfficerId: ['IN_PROGRESS', 'RESOLVED', 'REOPENED'].includes(status) ? new mongoose.Types.ObjectId(s.officer.user.id) : null,
    resolvedAt: status === 'RESOLVED' ? now : null,
    autoCloseAt: status === 'RESOLVED' ? new Date(now.getTime() + 7 * DAY) : null,
  });
  return referenceId;
}

const act = (client: TestClient, ref: string, action: Action, body: Record<string, unknown>) =>
  client.post(`/api/complaints/${ref}/${action}`, body);

describe('state machine: every (status, action) pair (DESIGN.md section 1)', () => {
  const cases = COMPLAINT_STATUSES.flatMap((status) =>
    (Object.keys(ALLOWED) as Action[]).map((action) => [status, action] as const),
  );

  it.each(cases)('%s + %s', async (status, action) => {
    const s = await setup();
    const ref = await complaintIn(s, status);
    const spec = ALLOWED[action];
    const doc = await ComplaintModel.findOne({ referenceId: ref }).lean();
    const before = await ComplaintEventModel.countDocuments({ complaintId: doc!._id });

    const res = await act(s.clients[spec.role], ref, action, bodyFor(action, s));
    const after = await ComplaintModel.findOne({ referenceId: ref }).lean();
    const events = await ComplaintEventModel.find({ complaintId: doc!._id }).sort({ seq: 1 }).lean();

    if (spec.from.includes(status)) {
      expect(res.status).toBe(200);
      expect(res.body.status).toBe(spec.to);
      expect(after?.status).toBe(spec.to);
      expect(after?.version).toBe(doc!.version + 1);
      expect(events).toHaveLength(before + 1);
      expect(events.at(-1)).toMatchObject({ fromStatus: status, toStatus: spec.to, actorRole: spec.role });
    } else {
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('INVALID_TRANSITION');
      expect(after?.status).toBe(status);
      expect(events).toHaveLength(before);
    }
  });
});

describe('forbidden by role (deny by default, C3)', () => {
  it.each([
    ['OFFICER', 'confirm'],
    ['OFFICER', 'pushback'],
    ['OFFICER', 'withdraw'],
    ['OFFICER', 'assign'],
    ['CITIZEN', 'start'],
    ['CITIZEN', 'resolve'],
    ['CITIZEN', 'reject'],
    ['CITIZEN', 'assign'],
    ['ADMIN', 'resolve'],
    ['ADMIN', 'confirm'],
    ['ADMIN', 'start'],
    ['ADMIN', 'reject'],
  ] as const)('%s cannot %s (403)', async (role, action) => {
    const s = await setup();
    const ref = await complaintIn(s, action === 'resolve' ? 'IN_PROGRESS' : action === 'confirm' || action === 'pushback' ? 'RESOLVED' : 'ASSIGNED');
    const res = await act(s.clients[role], ref, action, bodyFor(action, s));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('there is no route for an officer to close a complaint directly', async () => {
    const s = await setup();
    const ref = await complaintIn(s, 'RESOLVED');
    expect((await s.officer.client.post(`/api/complaints/${ref}/close`, { note: NOTE })).status).toBe(404);
    expect((await ComplaintModel.findOne({ referenceId: ref }).lean())?.status).toBe('RESOLVED');
  });
});

describe('direct API calls that skip stages or reopen terminal complaints fail', () => {
  it.each([
    ['SUBMITTED', 'resolve'],
    ['ASSIGNED', 'resolve'],
    ['SUBMITTED', 'start'],
    ['IN_PROGRESS', 'confirm'],
    ['CLOSED', 'pushback'],
    ['CLOSED', 'start'],
    ['CLOSED', 'resolve'],
    ['REJECTED', 'start'],
    ['WITHDRAWN', 'start'],
  ] as const)('%s -> %s is refused with 409 INVALID_TRANSITION', async (status, action) => {
    const s = await setup();
    const ref = await complaintIn(s, status);
    const res = await act(s.clients[ALLOWED[action].role], ref, action, bodyFor(action, s));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
    expect((await ComplaintModel.findOne({ referenceId: ref }).lean())?.status).toBe(status);
  });
});

describe('mandatory officer notes (G3)', () => {
  it.each([
    ['start', 'ASSIGNED', {}],
    ['start', 'ASSIGNED', { note: 'short' }],
    ['resolve', 'IN_PROGRESS', {}],
    ['resolve', 'IN_PROGRESS', { note: '          ' }],
    ['reject', 'ASSIGNED', { reasonCode: 'DUPLICATE' }],
    ['reject', 'ASSIGNED', { note: NOTE }],
    ['reject', 'ASSIGNED', { note: NOTE, reasonCode: 'BECAUSE' }],
    ['pushback', 'RESOLVED', {}],
    ['resolve', 'IN_PROGRESS', { note: NOTE, status: 'CLOSED' }],
  ] as const)('%s from %s with %j -> 400, nothing written', async (action, status, body) => {
    const s = await setup();
    const ref = await complaintIn(s, status);
    const doc = await ComplaintModel.findOne({ referenceId: ref }).lean();
    const events = await ComplaintEventModel.countDocuments({ complaintId: doc!._id });
    const res = await act(s.clients[ALLOWED[action].role], ref, action, body);
    expect(res.status).toBe(400);
    expect((await ComplaintModel.findOne({ referenceId: ref }).lean())?.status).toBe(status);
    expect(await ComplaintEventModel.countDocuments({ complaintId: doc!._id })).toBe(events);
    expect(await ComplaintNoteModel.countDocuments({ complaintId: doc!._id })).toBe(0);
  });

  it('stores the note in complaint_notes and only its id + sha256 in the event (ADR-0005)', async () => {
    const s = await setup();
    const ref = await complaintIn(s, 'IN_PROGRESS');
    expect((await act(s.officer.client, ref, 'resolve', { note: NOTE })).status).toBe(200);
    const doc = await ComplaintModel.findOne({ referenceId: ref }).lean();
    const event = await ComplaintEventModel.findOne({ complaintId: doc!._id, toStatus: 'RESOLVED' }).lean();
    const note = await ComplaintNoteModel.findById(event?.noteId).lean();
    expect(note?.text).toBe(NOTE);
    expect(event?.noteSha256).toBe(note?.sha256);
    expect(JSON.stringify(event)).not.toContain(NOTE);
  });
});

describe('officer ownership after pickup (G10) and resolution fields', () => {
  it('start records the officer; only that officer may resolve; resolve fixes autoCloseAt', async () => {
    const s = await setup();
    const colleague = await loginAs(s.ctx.app, 'OFFICER', { departmentId: s.water });
    const ref = await complaintIn(s, 'ASSIGNED');
    expect((await act(s.officer.client, ref, 'start', { note: NOTE })).status).toBe(200);
    expect((await ComplaintModel.findOne({ referenceId: ref }).lean())?.assignedOfficerId?.toString()).toBe(s.officer.user.id);

    const denied = await act(colleague.client, ref, 'resolve', { note: NOTE });
    expect(denied.status).toBe(403);
    expect((await act(colleague.client, ref, 'reject', { note: NOTE, reasonCode: 'DUPLICATE' })).status).toBe(403);
    expect((await colleague.client.get(`/api/complaints/${ref}`)).status).toBe(200); // can still read it

    const ok = await act(s.officer.client, ref, 'resolve', { note: NOTE });
    expect(ok.status).toBe(200);
    const now = s.ctx.clock.now().getTime();
    expect(ok.body.resolvedAt).toBe(new Date(now).toISOString());
    expect(ok.body.autoCloseAt).toBe(new Date(now + 7 * DAY).toISOString());
  });

  it('a reopened complaint returns to the department queue: any officer of the department can start it', async () => {
    const s = await setup();
    const colleague = await loginAs(s.ctx.app, 'OFFICER', { departmentId: s.water });
    const ref = await complaintIn(s, 'REOPENED');
    const res = await act(colleague.client, ref, 'start', { note: NOTE });
    expect(res.status).toBe(200);
    expect((await ComplaintModel.findOne({ referenceId: ref }).lean())?.assignedOfficerId?.toString()).toBe(colleague.user.id);
  });
});

describe('concurrency (optimistic version, G9)', () => {
  it('two simultaneous resolves: exactly one wins and exactly one event is written', async () => {
    const s = await setup();
    const ref = await complaintIn(s, 'IN_PROGRESS');
    const results = await Promise.all([1, 2].map(() => act(s.officer.client, ref, 'resolve', { note: NOTE })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const doc = await ComplaintModel.findOne({ referenceId: ref }).lean();
    expect(await ComplaintEventModel.countDocuments({ complaintId: doc!._id, toStatus: 'RESOLVED' })).toBe(1);
    expect(await ComplaintNoteModel.countDocuments({ complaintId: doc!._id })).toBe(1);
  });
});

describe('admin assign from the Unrouted queue (G6)', () => {
  it('routes an unrouted complaint to an active department and restarts the overdue clock', async () => {
    const s = await setup();
    const { referenceId } = await fileComplaint(s.citizen.client, 'OTHER');
    const queue = await s.admin.client.get('/api/complaints?unrouted=true');
    expect(queue.body.items.map((i: { referenceId: string }) => i.referenceId)).toEqual([referenceId]);

    expect((await s.officer.client.get(`/api/complaints/${referenceId}`)).status).toBe(404);
    const res = await act(s.admin.client, referenceId, 'assign', { departmentId: s.water.toString() });
    expect(res.status).toBe(200);
    const doc = await ComplaintModel.findOne({ referenceId }).lean();
    expect(doc?.departmentId?.toString()).toBe(s.water.toString());
    expect(doc?.overdueClockAt?.toISOString()).toBe(s.ctx.clock.now().toISOString());
    const event = await ComplaintEventModel.findOne({ complaintId: doc!._id }).sort({ seq: -1 }).lean();
    expect(event).toMatchObject({ type: 'STATUS_CHANGED', actorRole: 'ADMIN', toStatus: 'ASSIGNED' });
    expect(event?.metadata?.departmentId?.toString()).toBe(s.water.toString());
    expect((await s.officer.client.get(`/api/complaints/${referenceId}`)).status).toBe(200);
  });

  it('refuses an inactive or unknown department (400)', async () => {
    const s = await setup();
    const { referenceId } = await fileComplaint(s.citizen.client, 'OTHER');
    for (const departmentId of [s.parks.toString(), new mongoose.Types.ObjectId().toString(), 'not-an-id']) {
      expect((await act(s.admin.client, referenceId, 'assign', { departmentId })).status).toBe(400);
    }
  });
});

describe('GET /api/complaints/:referenceId/events (G17)', () => {
  it('shows the citizen the trail with notes but without officer ids or hashes; staff see actor ids', async () => {
    const s = await setup();
    const ref = await complaintIn(s, 'ASSIGNED');
    await act(s.officer.client, ref, 'start', { note: NOTE });

    const mine = await s.citizen.client.get(`/api/complaints/${ref}/events`);
    expect(mine.status).toBe(200);
    const items = mine.body.items as Record<string, unknown>[];
    expect(items.map((e) => e.type)).toEqual(['CREATED', 'STATUS_CHANGED', 'STATUS_CHANGED']);
    expect(items.at(-1)).toMatchObject({ fromStatus: 'ASSIGNED', toStatus: 'IN_PROGRESS', actorRole: 'OFFICER', note: NOTE });
    for (const e of items) {
      expect(e).not.toHaveProperty('actorId');
      expect(e).not.toHaveProperty('hash');
      expect(e).not.toHaveProperty('prevHash');
    }
    const staff = await s.officer.client.get(`/api/complaints/${ref}/events`);
    expect(staff.body.items.at(-1).actorId).toBe(s.officer.user.id);
    expect(staff.body.items.at(-1)).not.toHaveProperty('hash');
  });
});

describe('transition endpoints: CSRF and rate limit', () => {
  it('needs a CSRF token (S6)', async () => {
    const s = await setup();
    const ref = await complaintIn(s, 'ASSIGNED');
    const res = await s.officer.client.post(`/api/complaints/${ref}/start`, { note: NOTE }, { csrf: false });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });

  it('rate-limits actions per user: the 61st in 15 minutes gets 429 (G15)', async () => {
    const s = await setup();
    const ref = await complaintIn(s, 'CLOSED');
    for (let i = 0; i < 60; i++) expect((await act(s.officer.client, ref, 'start', { note: NOTE })).status).toBe(409);
    expect((await act(s.officer.client, ref, 'start', { note: NOTE })).status).toBe(429);
  });
});
