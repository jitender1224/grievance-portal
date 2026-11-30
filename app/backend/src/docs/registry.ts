import { z } from 'zod';
import {
  actionSchemas,
  attachmentParamsSchema,
  auditQuerySchema,
  changePasswordSchema,
  createComplaintSchema,
  createDepartmentSchema,
  createOfficerSchema,
  departmentParamsSchema,
  listComplaintsQuerySchema,
  listOfficersQuerySchema,
  loginSchema,
  metricsQuerySchema,
  mobileOnlySchema,
  mobileSchema,
  officerParamsSchema,
  referenceIdParamsSchema,
  registerSchema,
  resetPasswordSchema,
  updateDepartmentSchema,
  updateOfficerSchema,
  verifyOtpSchema,
  type Role,
} from '@grievance/shared';
import * as R from './schemas.js';

/**
 * One entry per API route (plan 05). Request schemas are the shared Zod schemas the routes validate with; a test fails when
 * a route is added without an entry here, or an entry has no route. Paths use OpenAPI `{param}` syntax.
 */
export interface Endpoint {
  method: 'get' | 'post' | 'patch';
  path: string;
  tag: 'Health' | 'Auth' | 'Catalog' | 'Complaints' | 'Admin' | 'Development';
  summary: string;
  description?: string;
  /** 'public' = no session needed; otherwise the roles allowed (the API also scopes data per C1/C2). */
  access: 'public' | Role[];
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
  /** multipart/form-data variant of the body, with one optional file field. */
  multipart?: { fileField: string; note: string };
  success: { status: number; description: string; schema?: z.ZodType; binary?: string };
  /** Endpoint-specific error statuses (400/401/403/404/429 are added automatically where they apply). */
  errors?: Partial<Record<number, string>>;
  rateLimit?: string;
}

const ALL: Role[] = ['CITIZEN', 'OFFICER', 'ADMIN'];
const accepted = { status: 202, description: 'Accepted (same answer whether or not the mobile is registered)', schema: R.StatusResponse('ACCEPTED') };
const transition = { 409: 'INVALID_TRANSITION (not allowed from the current status) or CONFLICT (changed concurrently)' };
const act = (action: keyof typeof actionSchemas, role: Role, summary: string, description: string, extra: Partial<Record<number, string>> = {}): Endpoint => ({
  method: 'post',
  path: `/api/complaints/{referenceId}/${action}`,
  tag: 'Complaints',
  summary,
  description,
  access: [role],
  params: referenceIdParamsSchema,
  body: actionSchemas[action],
  success: { status: 200, description: 'The updated grievance', schema: R.Complaint },
  errors: { ...transition, ...extra },
  rateLimit: '60 per 15 min per user',
});

export const ENDPOINTS: Endpoint[] = [
  { method: 'get', path: '/api/health', tag: 'Health', summary: 'Liveness check', access: 'public', success: { status: 200, description: 'API is up', schema: R.HealthResponse } },

  // --- Auth (plan 01) ---
  {
    method: 'get', path: '/api/auth/csrf', tag: 'Auth', summary: 'Get a CSRF token',
    description: 'Returns a token for the `X-CSRF-Token` header and sets the `__Host-csrf` cookie. Required on every POST/PATCH, also before login. Get a new one after login, logout and refresh.',
    access: 'public', success: { status: 200, description: 'Token', schema: R.CsrfResponse },
  },
  {
    method: 'post', path: '/api/auth/register', tag: 'Auth', summary: 'Register a citizen',
    description: 'Citizen accounts only; DPDP consent `{accepted: true, version}` is required. Sends an OTP to verify the mobile.',
    access: 'public', body: registerSchema, success: accepted, errors: { 503: 'OTP_DELIVERY_UNAVAILABLE (no SMS gateway in production yet)' }, rateLimit: '10 per hour per IP',
  },
  { method: 'post', path: '/api/auth/otp/verify', tag: 'Auth', summary: 'Verify the mobile with the OTP', access: 'public', body: verifyOtpSchema, success: { status: 200, description: 'Verified', schema: R.StatusResponse('VERIFIED') }, rateLimit: '20 per 15 min per IP' },
  { method: 'post', path: '/api/auth/otp/resend', tag: 'Auth', summary: 'Send a new verification OTP', access: 'public', body: mobileOnlySchema, success: accepted, rateLimit: '30 per hour per IP; 30 s cooldown' },
  {
    method: 'post', path: '/api/auth/login', tag: 'Auth', summary: 'Log in',
    description: 'Sets `__Host-access` (15-min JWT) and `__Secure-refresh` cookies: HttpOnly, Secure, SameSite=Strict. Tokens are never in the body. Five failed attempts lock the account for 15 min; every failure gives the same 401.',
    access: 'public', body: loginSchema, success: { status: 200, description: 'Logged in', schema: R.UserResponse }, errors: { 401: 'INVALID_CREDENTIALS (wrong password, unknown mobile, locked or deactivated - deliberately identical)' }, rateLimit: '20 per 15 min per IP; 10 per 15 min per mobile',
  },
  { method: 'post', path: '/api/auth/refresh', tag: 'Auth', summary: 'Rotate the session', description: 'Uses the refresh cookie; issues new cookies. Reusing an old refresh token revokes the whole session family.', access: 'public', success: { status: 200, description: 'Refreshed', schema: R.StatusResponse('REFRESHED') }, errors: { 401: 'UNAUTHENTICATED (missing, expired or reused refresh token)' }, rateLimit: '120 per 15 min per IP' },
  { method: 'post', path: '/api/auth/logout', tag: 'Auth', summary: 'Log out', description: 'Revokes the session immediately and clears the cookies.', access: 'public', success: { status: 204, description: 'Logged out' } },
  { method: 'get', path: '/api/auth/me', tag: 'Auth', summary: 'Current user', description: 'Allowed even while a password change is pending.', access: ALL, success: { status: 200, description: 'The logged-in user', schema: R.UserResponse } },
  { method: 'post', path: '/api/auth/password/forgot', tag: 'Auth', summary: 'Request a password-reset OTP', access: 'public', body: mobileOnlySchema, success: accepted, rateLimit: '30 per hour per IP' },
  { method: 'post', path: '/api/auth/password/reset', tag: 'Auth', summary: 'Reset the password with the OTP', description: 'Clears a lockout and revokes every existing session.', access: 'public', body: resetPasswordSchema, success: { status: 200, description: 'Password reset', schema: R.StatusResponse('PASSWORD_RESET') }, errors: { 400: 'OTP_INVALID or PASSWORD_POLICY' }, rateLimit: '20 per 15 min per IP' },
  { method: 'post', path: '/api/auth/password/change', tag: 'Auth', summary: 'Change the password', description: 'Required before anything else when `mustChangePassword` is true. Revokes the other sessions.', access: ALL, body: changePasswordSchema, success: { status: 200, description: 'Changed; new cookies issued', schema: R.UserResponse }, errors: { 400: 'INVALID_CURRENT_PASSWORD or PASSWORD_POLICY' }, rateLimit: '5 per 15 min per user' },

  // --- Catalog ---
  { method: 'get', path: '/api/categories', tag: 'Catalog', summary: 'Active grievance categories (EN/HI)', access: ALL, success: { status: 200, description: 'Categories', schema: R.CategoryList } },

  // --- Complaints (plans 02-03) ---
  {
    method: 'post', path: '/api/complaints', tag: 'Complaints', summary: 'File a grievance',
    description: 'JSON, or multipart/form-data with the same fields plus one optional `attachment` (PDF, JPEG or PNG, max 5 MB; the type is detected from the bytes, and photos lose EXIF/GPS). The category decides the department.',
    access: ['CITIZEN'], body: createComplaintSchema, multipart: { fileField: 'attachment', note: 'Optional single file: PDF, JPEG or PNG, max 5 MB' },
    success: { status: 201, description: 'Filed', schema: R.CreatedComplaint }, errors: { 413: 'PAYLOAD_TOO_LARGE (file over 5 MB)', 400: 'VALIDATION_FAILED or UNSUPPORTED_FILE_TYPE' }, rateLimit: '10 per hour and 30 per day per citizen',
  },
  {
    method: 'get', path: '/api/complaints', tag: 'Complaints', summary: 'List grievances (scoped)',
    description: 'Citizens see their own, officers their department, admins all. Newest first; pass `nextCursor` back as `cursor`. `departmentId` and `unrouted` are admin-only.',
    access: ALL, query: listComplaintsQuerySchema, success: { status: 200, description: 'One page', schema: R.ComplaintPage },
  },
  { method: 'get', path: '/api/complaints/{referenceId}', tag: 'Complaints', summary: 'Grievance detail', description: 'Another citizen\'s or department\'s grievance answers 404, like a missing one.', access: ALL, params: referenceIdParamsSchema, success: { status: 200, description: 'The grievance', schema: R.Complaint } },
  { method: 'get', path: '/api/complaints/{referenceId}/events', tag: 'Complaints', summary: 'Grievance history', description: 'Append-only, hash-chained events. Citizens do not see staff ids.', access: ALL, params: referenceIdParamsSchema, success: { status: 200, description: 'Events, oldest first', schema: R.ComplaintEventList } },
  {
    method: 'get', path: '/api/complaints/{referenceId}/attachments/{attachmentId}', tag: 'Complaints', summary: 'Download an attachment',
    description: 'Scoped like the grievance; the attachment must belong to it. Served as a download with `Content-Security-Policy: sandbox` and `nosniff`.',
    access: ALL, params: attachmentParamsSchema, success: { status: 200, description: 'The file', binary: 'application/pdf, image/jpeg or image/png' }, rateLimit: '120 per 15 min per user',
  },
  act('start', 'OFFICER', 'Start work', 'ASSIGNED or REOPENED -> IN_PROGRESS; records the officer. A note is required.'),
  act('resolve', 'OFFICER', 'Mark resolved', 'IN_PROGRESS -> RESOLVED; only the officer who started it. Sets autoCloseAt = now + AUTO_CLOSE_DAYS.', { 403: 'FORBIDDEN (another officer has picked it up)' }),
  act('reject', 'OFFICER', 'Reject', 'ASSIGNED or IN_PROGRESS -> REJECTED with a reason code and a note.', { 403: 'FORBIDDEN (another officer has picked it up)' }),
  act('withdraw', 'CITIZEN', 'Withdraw', 'SUBMITTED or ASSIGNED -> WITHDRAWN (own grievance).'),
  act('confirm', 'CITIZEN', 'Confirm the resolution', 'RESOLVED -> CLOSED (own grievance). Empty body.'),
  act('pushback', 'CITIZEN', 'Reopen once', 'RESOLVED -> REOPENED, at most MAX_PUSHBACKS times and before autoCloseAt. A note is required.', { 409: 'INVALID_TRANSITION, CONFLICT, PUSHBACK_LIMIT_REACHED or PUSHBACK_WINDOW_CLOSED' }),
  act('assign', 'ADMIN', 'Assign an unrouted grievance', 'SUBMITTED -> ASSIGNED to an active department.'),
  act('reassign', 'ADMIN', 'Move to another department', 'Any non-terminal status -> ASSIGNED in the target department. The same department only with RELEASE_OFFICER.'),

  // --- Admin (plan 03) ---
  { method: 'get', path: '/api/admin/departments', tag: 'Admin', summary: 'List departments', access: ['ADMIN'], success: { status: 200, description: 'All departments', schema: R.DepartmentList }, rateLimit: '60 per 15 min per user' },
  { method: 'post', path: '/api/admin/departments', tag: 'Admin', summary: 'Create a department', access: ['ADMIN'], body: createDepartmentSchema, success: { status: 201, description: 'Created', schema: R.Department }, errors: { 409: 'CONFLICT (code already exists)' }, rateLimit: '60 per 15 min per user' },
  { method: 'patch', path: '/api/admin/departments/{departmentId}', tag: 'Admin', summary: 'Rename or (de)activate a department', access: ['ADMIN'], params: departmentParamsSchema, body: updateDepartmentSchema, success: { status: 200, description: 'Updated', schema: R.Department }, rateLimit: '60 per 15 min per user' },
  { method: 'get', path: '/api/admin/officers', tag: 'Admin', summary: 'List officers', access: ['ADMIN'], query: listOfficersQuerySchema, success: { status: 200, description: 'Officers (masked mobiles)', schema: R.OfficerList }, rateLimit: '60 per 15 min per user' },
  { method: 'post', path: '/api/admin/officers', tag: 'Admin', summary: 'Create an officer', description: 'Returns a one-time temporary password; the officer must change it at first login.', access: ['ADMIN'], body: createOfficerSchema, success: { status: 201, description: 'Created', schema: R.CreatedOfficer }, errors: { 409: 'CONFLICT (mobile already registered)' }, rateLimit: '60 per 15 min per user' },
  { method: 'patch', path: '/api/admin/officers/{userId}', tag: 'Admin', summary: 'Move or (de)activate an officer', description: 'Any change ends the officer\'s sessions.', access: ['ADMIN'], params: officerParamsSchema, body: updateOfficerSchema, success: { status: 200, description: 'Updated', schema: R.Officer }, errors: { 409: 'OFFICER_HAS_OPEN_WORK (reassign their IN_PROGRESS grievances first)' }, rateLimit: '60 per 15 min per user' },
  { method: 'get', path: '/api/admin/audit', tag: 'Admin', summary: 'Audit trail', description: '`source=complaint` (grievance events, without note text) or `source=admin` (department/officer changes).', access: ['ADMIN'], query: auditQuerySchema, success: { status: 200, description: 'One page, newest first', schema: R.AuditPage }, rateLimit: '60 per 15 min per user' },
  { method: 'get', path: '/api/admin/metrics', tag: 'Admin', summary: 'Turnaround metrics (aggregates only)', description: 'Per department: counts and median / p90 hours. No personal data.', access: ['ADMIN'], query: metricsQuerySchema, success: { status: 200, description: 'Metrics', schema: R.Metrics }, rateLimit: '60 per 15 min per user' },

  // --- Development only ---
  {
    method: 'get', path: '/api/dev/otp', tag: 'Development', summary: 'Read the latest OTP (development only)',
    description: 'Only when NODE_ENV=development and DEV_OTP_ENDPOINT=true; startup fails if enabled in production.',
    access: 'public', query: z.strictObject({ mobile: mobileSchema }), success: { status: 200, description: 'Latest code', schema: R.DevOtpResponse },
    errors: { 404: 'NOT_FOUND (no code issued for this mobile, or the server restarted)' },
  },
];
