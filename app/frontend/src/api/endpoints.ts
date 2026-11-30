import type {
  AttachmentDto,
  CategoryDto,
  ComplaintDto,
  ComplaintEventDto,
  ComplaintListItemDto,
  DepartmentAdminDto,
  DurationStats,
  OfficerDto,
  UserDto,
} from '@grievance/shared';
import { api } from './client';

export type { AttachmentDto, ComplaintDto, ComplaintEventDto, ComplaintListItemDto, DepartmentAdminDto, OfficerDto, UserDto };

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

const qs = (params: Record<string, string | string[] | boolean | number | undefined>) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === '') continue;
    for (const one of Array.isArray(v) ? v : [v]) u.append(k, String(one));
  }
  const s = u.toString();
  return s ? `?${s}` : '';
};

/** Typed wrappers over the API (plans 01-03). Pages never call fetch directly. */
export const auth = {
  me: () => api<{ user: UserDto }>('GET', '/api/auth/me'),
  login: (mobile: string, password: string) => api<{ user: UserDto }>('POST', '/api/auth/login', { body: { mobile, password } }),
  logout: () => api<void>('POST', '/api/auth/logout'),
  register: (body: { name: string; mobile: string; password: string; preferredLanguage: 'en' | 'hi'; consent: { accepted: true; version: string } }) =>
    api<{ status: string }>('POST', '/api/auth/register', { body }),
  verifyOtp: (mobile: string, code: string) => api<{ status: string }>('POST', '/api/auth/otp/verify', { body: { mobile, code } }),
  forgot: (mobile: string) => api<{ status: string }>('POST', '/api/auth/password/forgot', { body: { mobile } }),
  reset: (mobile: string, code: string, newPassword: string) => api<{ status: string }>('POST', '/api/auth/password/reset', { body: { mobile, code, newPassword } }),
  changePassword: (currentPassword: string, newPassword: string) =>
    api<{ user: UserDto }>('POST', '/api/auth/password/change', { body: { currentPassword, newPassword } }),
};

export const catalog = {
  categories: () => api<{ items: CategoryDto[] }>('GET', '/api/categories'),
};

export interface ListFilters {
  status?: string[];
  overdue?: boolean;
  unrouted?: boolean;
  departmentId?: string;
  cursor?: string;
  limit?: number;
}

export const complaints = {
  list: (f: ListFilters = {}) => api<Page<ComplaintListItemDto>>('GET', `/api/complaints${qs({ ...f })}`),
  get: (ref: string) => api<ComplaintDto>('GET', `/api/complaints/${encodeURIComponent(ref)}`),
  events: (ref: string) => api<{ items: ComplaintEventDto[] }>('GET', `/api/complaints/${encodeURIComponent(ref)}/events`),
  create: (form: FormData) => api<{ referenceId: string; status: string }>('POST', '/api/complaints', { form }),
  act: (ref: string, action: string, body: Record<string, unknown>) => api<ComplaintDto>('POST', `/api/complaints/${encodeURIComponent(ref)}/${action}`, { body }),
  attachmentUrl: (ref: string, id: string) => `/api/complaints/${encodeURIComponent(ref)}/attachments/${encodeURIComponent(id)}`,
};

export interface AuditItem {
  source: 'complaint' | 'admin';
  id: string;
  seq: number;
  type?: string;
  action?: string;
  referenceId?: string | null;
  fromStatus?: string | null;
  toStatus?: string | null;
  actorRole: string;
  actorId: string | null;
  reasonCode?: string | null;
  targetType?: string;
  hasNote?: boolean;
  createdAt: string;
}

export interface DepartmentMetrics {
  departmentId: string | null;
  code: string;
  name: { en: string; hi: string } | null;
  counts: { total: number; open: number; overdue: number; byStatus: Record<string, number> };
  reopenRate: number | null;
  pickupHours: DurationStats;
  workHours: DurationStats;
  endToEndHours: DurationStats;
}

export const admin = {
  departments: () => api<{ items: DepartmentAdminDto[] }>('GET', '/api/admin/departments'),
  createDepartment: (body: { code: string; name: { en: string; hi: string } }) => api<DepartmentAdminDto>('POST', '/api/admin/departments', { body }),
  updateDepartment: (id: string, body: { name?: { en: string; hi: string }; active?: boolean }) =>
    api<DepartmentAdminDto>('PATCH', `/api/admin/departments/${id}`, { body }),
  officers: () => api<{ items: OfficerDto[] }>('GET', '/api/admin/officers'),
  createOfficer: (body: { name: string; mobile: string; departmentId: string }) =>
    api<{ officer: OfficerDto; temporaryPassword: string }>('POST', '/api/admin/officers', { body }),
  updateOfficer: (id: string, body: { departmentId?: string; active?: boolean }) => api<OfficerDto>('PATCH', `/api/admin/officers/${id}`, { body }),
  audit: (f: { source: 'complaint' | 'admin'; type?: string; referenceId?: string; cursor?: string }) => api<Page<AuditItem>>('GET', `/api/admin/audit${qs(f)}`),
  metrics: () => api<{ from: string; to: string; departments: DepartmentMetrics[] }>('GET', '/api/admin/metrics'),
};
