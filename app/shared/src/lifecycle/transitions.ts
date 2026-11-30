import type { ActorRole, ComplaintAction, ComplaintStatus } from '../schemas/complaint.js';

export type LifecycleAction = ComplaintAction | 'route' | 'autoClose';

export interface Transition {
  action: LifecycleAction;
  from: ComplaintStatus;
  to: ComplaintStatus;
  actor: ActorRole;
}

/**
 * The single transition table (DESIGN.md section 1). Anything not listed is rejected (deny by default).
 * Pure data, so the UI can show only the actions that can succeed. Extra guards (pushback limit/window,
 * officer ownership) live in the API service.
 */
export const TRANSITIONS: readonly Transition[] = [
  { action: 'route', from: 'SUBMITTED', to: 'ASSIGNED', actor: 'SYSTEM' },
  { action: 'autoClose', from: 'RESOLVED', to: 'CLOSED', actor: 'SYSTEM' },
  { action: 'withdraw', from: 'SUBMITTED', to: 'WITHDRAWN', actor: 'CITIZEN' },
  { action: 'withdraw', from: 'ASSIGNED', to: 'WITHDRAWN', actor: 'CITIZEN' },
  { action: 'confirm', from: 'RESOLVED', to: 'CLOSED', actor: 'CITIZEN' },
  { action: 'pushback', from: 'RESOLVED', to: 'REOPENED', actor: 'CITIZEN' },
  { action: 'start', from: 'ASSIGNED', to: 'IN_PROGRESS', actor: 'OFFICER' },
  { action: 'start', from: 'REOPENED', to: 'IN_PROGRESS', actor: 'OFFICER' },
  { action: 'resolve', from: 'IN_PROGRESS', to: 'RESOLVED', actor: 'OFFICER' },
  { action: 'reject', from: 'ASSIGNED', to: 'REJECTED', actor: 'OFFICER' },
  { action: 'reject', from: 'IN_PROGRESS', to: 'REJECTED', actor: 'OFFICER' },
  { action: 'assign', from: 'SUBMITTED', to: 'ASSIGNED', actor: 'ADMIN' },
  // Admin reassignment from any non-terminal stage (DESIGN.md section 6, plan 03 H10).
  ...(['SUBMITTED', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'REOPENED'] as const).map(
    (from): Transition => ({ action: 'reassign', from, to: 'ASSIGNED', actor: 'ADMIN' }),
  ),
];

export function findTransition(action: LifecycleAction, from: ComplaintStatus, actor: ActorRole): Transition | undefined {
  return TRANSITIONS.find((t) => t.action === action && t.from === from && t.actor === actor);
}

/** Actions a role may attempt from a status (for UI buttons). */
export function availableActions(from: ComplaintStatus, actor: ActorRole): LifecycleAction[] {
  return TRANSITIONS.filter((t) => t.from === from && t.actor === actor).map((t) => t.action);
}
