import { NextResponse, type NextRequest } from 'next/server';
import type { z } from 'zod';

import { API_ERRORS, type ApiError, type ApiErrorCode } from '@/contracts';

import { ApiProblem } from './errors';

/**
 * Plumbing shared by the JSON route handlers in src/app/api/decisions: bounded body
 * reading, contract validation, and the `{ error: { code, message } }` shape.
 */

/** Every ballot and decision fits in a few KB; anything bigger is refused unread. */
export const MAX_BODY_BYTES = 16 * 1024;

// Responses depend on the caller's cookies, so no shared cache may keep them.
const NO_STORE = { 'cache-control': 'no-store' };

export function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export function errorResponse(
  code: ApiErrorCode,
  message: string,
  issues?: { path: string; message: string }[],
): NextResponse {
  const body: ApiError = { error: { code, message, ...(issues && { issues }) } };
  return json(body, API_ERRORS[code]);
}

/**
 * Wraps a handler so every failure is typed JSON: an ApiProblem keeps its code, and
 * anything unexpected is logged and reported as `internal` without its details.
 */
export function apiRoute<Context>(
  handler: (request: NextRequest, context: Context) => Promise<Response>,
): (request: NextRequest, context: Context) => Promise<Response> {
  return async (request, context) => {
    try {
      return await handler(request, context);
    } catch (error) {
      if (error instanceof ApiProblem) {
        const response = errorResponse(error.code, error.message, error.issues);
        if (error.retryAfterSeconds !== undefined) {
          response.headers.set('retry-after', String(error.retryAfterSeconds));
        }
        return response;
      }
      console.error(`[api] ${request.method} ${new URL(request.url).pathname} failed:`, error);
      return errorResponse('internal', 'Something went wrong on our side. Please try again.');
    }
  };
}

/**
 * Reads a JSON body and validates it with a contract. Requires `Content-Type:
 * application/json`, which a plain cross-site form can't send. With `allowEmpty`, a
 * missing body is parsed as `{}` (for actions that take no input).
 */
export async function readJson<Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
  { allowEmpty = false } = {},
): Promise<z.output<Schema>> {
  const text = await readText(request);
  let data: unknown = {};
  if (text.trim() !== '' || !allowEmpty) {
    const type = request.headers.get('content-type') ?? '';
    if (!/^application\/json\s*(;|$)/i.test(type)) {
      throw new ApiProblem('unsupported_media_type', 'Send the body as application/json.');
    }
    try {
      data = JSON.parse(text);
    } catch {
      throw new ApiProblem('invalid_json', 'The request body is not valid JSON.');
    }
  }

  const parsed = schema.safeParse(data);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
  const [first] = issues as [(typeof issues)[number]];
  const where = first.path ? `${first.path}: ` : '';
  const more = issues.length > 1 ? ` (and ${issues.length - 1} more)` : '';
  throw new ApiProblem('invalid_input', `${where}${first.message}${more}`, issues);
}

async function readText(request: Request): Promise<string> {
  const tooLarge = () =>
    new ApiProblem('payload_too_large', `Keep the body under ${MAX_BODY_BYTES / 1024} KB.`);
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) throw tooLarge();
  if (!request.body) return '';

  // Counted as it streams, so a body without (or lying about) Content-Length is cut off
  // at the limit instead of being buffered whole.
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
