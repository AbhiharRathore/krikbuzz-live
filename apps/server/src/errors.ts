import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { z } from 'zod';

/** Throw this anywhere in a route to send `{ error, message }` with that status. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** More fields for the answer, such as `retryAfterMs`. */
    readonly details: object = {},
  ) {
    super(message);
  }
}

export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body ?? {});
  if (result.success) return result.data;
  const message = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  throw new HttpError(400, 'invalid_request', message);
}

/** What Postgres refuses because of the request, and not because of a mistake of ours. */
const REFUSED: Record<string, HttpError> = {
  // A zero byte.
  '22021': new HttpError(400, 'invalid_request', 'A character in it cannot be stored'),
  // A foreign key: the token is valid, but its user is not in the database any more.
  '23503': new HttpError(401, 'unauthorized', 'This account no longer exists'),
};

export const notFound: RequestHandler = () => {
  throw new HttpError(404, 'not_found', 'There is nothing at this address');
};

// Express recognises an error handler by its four parameters.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const err = REFUSED[error?.code] ?? error;
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.code, message: err.message, ...err.details });
  } else if (err?.status >= 400 && err?.status < 500) {
    // From express.json(): broken JSON (400) or a body that is too large (413).
    res.status(err.status).json({ error: 'invalid_request', message: 'The body is not valid' });
  } else {
    console.error('Unexpected error:', err);
    res.status(500).json({ error: 'internal_error', message: 'Something went wrong' });
  }
};
