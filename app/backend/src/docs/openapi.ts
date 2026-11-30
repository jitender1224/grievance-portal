import { z } from 'zod';
import { ENDPOINTS, type Endpoint } from './registry.js';
import { ErrorResponse } from './schemas.js';

type Json = Record<string, unknown>;

const jsonSchema = (schema: z.ZodType): Json => z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Json;
const outputSchema = (schema: z.ZodType): Json => z.toJSONSchema(schema, { io: 'output', unrepresentable: 'any' }) as Json;

/** Turns an object schema (path params or query) into OpenAPI parameters. */
function parameters(schema: z.ZodType | undefined, where: 'path' | 'query'): Json[] {
  if (!schema) return [];
  const js = jsonSchema(schema) as { properties?: Record<string, Json & { description?: string }>; required?: string[] };
  return Object.entries(js.properties ?? {}).map(([name, s]) => ({
    name,
    in: where,
    required: where === 'path' || (js.required ?? []).includes(name),
    schema: s,
    ...(s.description ? { description: s.description } : {}),
  }));
}

const errorRef = (description: string) => ({ description, content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } });

/** Error responses that apply to every operation of this shape (S1, S6, S7, C1-C3), plus endpoint-specific ones. */
function errors(e: Endpoint): Record<string, Json> {
  const out: Record<string, Json> = {};
  const unsafe = e.method !== 'get';
  if (e.params || e.query || e.body) out['400'] = errorRef('VALIDATION_FAILED or INVALID_INPUT (strict schema: unknown fields and `$` operators are rejected)');
  if (e.access !== 'public') out['401'] = errorRef('UNAUTHENTICATED (no valid session cookie)');
  if (e.access !== 'public' || unsafe) {
    out['403'] = errorRef(
      [e.access !== 'public' ? 'FORBIDDEN (role not allowed) or PASSWORD_CHANGE_REQUIRED' : null, unsafe ? 'CSRF_INVALID or ORIGIN_REJECTED' : null].filter(Boolean).join('; '),
    );
  }
  if (e.params) out['404'] = errorRef('NOT_FOUND (does not exist, or outside your scope - deliberately the same answer)');
  out['429'] = errorRef(`RATE_LIMITED (Retry-After header)${e.rateLimit ? `; limit: ${e.rateLimit}` : ''}`);
  for (const [status, description] of Object.entries(e.errors ?? {})) out[status] = errorRef(description!);
  return out;
}

function operation(e: Endpoint): Json {
  const roles = e.access === 'public' ? 'Public' : `Roles: ${e.access.join(', ')}`;
  const unsafe = e.method !== 'get';
  const security = e.access === 'public' ? (unsafe ? [{ csrfToken: [] }] : []) : [unsafe ? { sessionCookie: [], csrfToken: [] } : { sessionCookie: [] }];
  const content: Json = {};
  if (e.body) content['application/json'] = { schema: jsonSchema(e.body) };
  if (e.body && e.multipart) {
    const fields = jsonSchema(e.body) as { properties?: Json; required?: string[] };
    content['multipart/form-data'] = {
      schema: { type: 'object', properties: { ...fields.properties, [e.multipart.fileField]: { type: 'string', format: 'binary', description: e.multipart.note } }, required: fields.required ?? [] },
    };
  }
  const success: Json = e.success.schema
    ? { description: e.success.description, content: { 'application/json': { schema: outputSchema(e.success.schema) } } }
    : e.success.binary
      ? { description: e.success.description, content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } }, headers: { 'Content-Disposition': { schema: { type: 'string' } } } }
      : { description: e.success.description };
  return {
    tags: [e.tag],
    summary: e.summary,
    description: [roles, e.description, e.rateLimit ? `Rate limit: ${e.rateLimit}.` : null].filter(Boolean).join('\n\n'),
    operationId: `${e.method}${e.path.replace(/[{}]/g, '').replace(/\/(\w)/g, (_m, c: string) => c.toUpperCase()).replace(/[^A-Za-z0-9]/g, '')}`,
    security,
    parameters: [...parameters(e.params, 'path'), ...parameters(e.query, 'query')],
    ...(Object.keys(content).length ? { requestBody: { required: true, content } } : {}),
    responses: { [String(e.success.status)]: success, ...errors(e) },
  };
}

/**
 * OpenAPI 3.1 document for the API (plan 05). Built from the endpoint registry and the shared Zod schemas; served only in
 * development at /api/docs/openapi.json.
 */
export function buildOpenApi(): Json {
  const paths: Record<string, Record<string, Json>> = {};
  for (const e of ENDPOINTS) (paths[e.path] ??= {})[e.method] = operation(e);
  return {
    openapi: '3.1.0',
    info: {
      title: 'Citizen Grievance Redressal Portal API',
      version: '0.1.0',
      description: [
        'Development-only documentation, generated from the shared Zod schemas the API validates with.',
        '**Try it out:** open these docs through the web app origin (https://localhost:5173/api/docs) and log in there first.',
        'The session lives in HttpOnly cookies and this page adds the `X-CSRF-Token` header to POST/PATCH requests automatically.',
        'Out-of-scope records answer 404, like missing ones; error bodies are generic and localised (`Accept-Language: en | hi`).',
      ].join('\n\n'),
    },
    servers: [{ url: '/' }],
    tags: [
      { name: 'Health' },
      { name: 'Auth', description: 'Registration, login, sessions and passwords' },
      { name: 'Catalog', description: 'Categories shown on the submission form' },
      { name: 'Complaints', description: 'Filing, listing, history, attachments and lifecycle actions' },
      { name: 'Admin', description: 'Departments, officers, audit trail and metrics' },
      { name: 'Development', description: 'Helpers that exist only in development' },
    ],
    paths,
    components: {
      schemas: { ErrorResponse: outputSchema(ErrorResponse) },
      securitySchemes: {
        sessionCookie: { type: 'apiKey', in: 'cookie', name: '__Host-access', description: 'Set by POST /api/auth/login (HttpOnly; the browser sends it).' },
        csrfToken: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token', description: 'From GET /api/auth/csrf; required on every POST/PATCH.' },
      },
    },
  };
}
