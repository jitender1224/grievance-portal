import { COMPLAINT_STATUSES, TERMINAL_STATUSES, type ComplaintStatus, type DurationStats, type MetricsQuery } from '@grievance/shared';
import type { AppDeps } from '../../app.js';
import { catalogRepository } from '../catalog/catalog.repository.js';
import { complaintEventRepository } from '../complaint-events/complaint-event.repository.js';
import { isOverdue } from '../complaints/complaint.dto.js';
import { complaintRepository } from '../complaints/complaint.repository.js';

const HOUR = 3_600_000;
const DEFAULT_WINDOW_MS = 30 * 24 * HOUR;

/** Nearest-rank percentile on a sorted list. */
function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

function stats(values: number[]): DurationStats {
  const sorted = [...values].sort((a, b) => a - b);
  const round = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);
  return { n: sorted.length, median: round(percentile(sorted, 50)), p90: round(percentile(sorted, 90)) };
}

interface Bucket {
  departmentId: string | null;
  code: string;
  name: { en: string; hi: string } | null;
  total: number;
  open: number;
  overdue: number;
  byStatus: Record<ComplaintStatus, number>;
  everResolved: number;
  pushedBack: number;
  pickup: number[];
  work: number[];
  endToEnd: number[];
}

/**
 * Aggregate turnaround metrics (ADR-0006): counts and durations per current department, computed from the event log.
 * Output carries no complaint text, references or user ids. Calendar hours (open question: business hours).
 * Complaints are selected by creation time inside [from, to].
 */
export function createMetricsService(deps: AppDeps) {
  return {
    async compute(q: MetricsQuery) {
      const now = deps.clock.now();
      const to = q.to ?? now;
      const from = q.from ?? new Date(to.getTime() - DEFAULT_WINDOW_MS);
      const departments = await catalogRepository.listDepartments(q.departmentId ? { id: q.departmentId } : {});
      const empty = (): Record<ComplaintStatus, number> => Object.fromEntries(COMPLAINT_STATUSES.map((s) => [s, 0])) as Record<ComplaintStatus, number>;
      const bucket = (departmentId: string | null, code: string, name: Bucket['name']): Bucket => ({
        departmentId, code, name, total: 0, open: 0, overdue: 0, byStatus: empty(), everResolved: 0, pushedBack: 0, pickup: [], work: [], endToEnd: [],
      });
      const buckets = new Map<string, Bucket>(departments.map((d) => [d._id.toHexString(), bucket(d._id.toHexString(), d.code, { en: d.name.en, hi: d.name.hi })]));
      if (!q.departmentId) buckets.set('UNROUTED', bucket(null, 'UNROUTED', null));

      const complaints = await complaintRepository.findForMetrics({ from, to, departmentId: q.departmentId });
      const events = await complaintEventRepository.findForComplaints(complaints.map((c) => c._id));
      const firsts = new Map<string, Partial<Record<'created' | 'assigned' | 'inProgress' | 'resolved' | 'closed', number>>>();
      for (const e of events) {
        const key = e.complaintId.toHexString();
        const f = firsts.get(key) ?? {};
        const t = e.createdAt.getTime();
        const mark = (k: keyof typeof f) => (f[k] ??= t);
        if (e.type === 'CREATED') mark('created');
        if (e.toStatus === 'ASSIGNED') mark('assigned');
        if (e.toStatus === 'IN_PROGRESS' && f.assigned !== undefined) mark('inProgress');
        if (e.toStatus === 'RESOLVED' && f.inProgress !== undefined) mark('resolved');
        if (e.toStatus === 'CLOSED') f.closed = t;
        firsts.set(key, f);
      }

      for (const c of complaints) {
        const b = buckets.get(c.departmentId ? c.departmentId.toHexString() : 'UNROUTED');
        if (!b) continue;
        const status = c.status as ComplaintStatus;
        b.total += 1;
        b.byStatus[status] += 1;
        if (!TERMINAL_STATUSES.includes(status)) b.open += 1;
        if (isOverdue(c, now)) b.overdue += 1;
        if (c.pushbackCount > 0) b.pushedBack += 1;
        const f = firsts.get(c._id.toHexString()) ?? {};
        if (f.resolved !== undefined) b.everResolved += 1;
        if (f.assigned !== undefined && f.inProgress !== undefined) b.pickup.push((f.inProgress - f.assigned) / HOUR);
        if (f.inProgress !== undefined && f.resolved !== undefined) b.work.push((f.resolved - f.inProgress) / HOUR);
        if (f.created !== undefined && f.closed !== undefined && status === 'CLOSED') b.endToEnd.push((f.closed - f.created) / HOUR);
      }

      return {
        from: from.toISOString(),
        to: to.toISOString(),
        generatedAt: now.toISOString(),
        departments: [...buckets.values()].map((b) => ({
          departmentId: b.departmentId,
          code: b.code,
          name: b.name,
          counts: { total: b.total, open: b.open, overdue: b.overdue, byStatus: b.byStatus },
          reopenRate: b.everResolved === 0 ? null : Math.round((b.pushedBack / b.everResolved) * 1000) / 1000,
          pickupHours: stats(b.pickup),
          workHours: stats(b.work),
          endToEndHours: stats(b.endToEnd),
        })),
      };
    },
  };
}
