import type { ErrorCode, SafetyErrorShape } from '@twiggy/shared';

/** Application error with a structured, safety-shaped JSON representation. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly details?: Record<string, unknown>;
  readonly allowed = false as const;

  constructor(code: ErrorCode, message: string, statusCode = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }

  toJSON(): SafetyErrorShape {
    return {
      code: this.code,
      message: this.message,
      allowed: false,
      ...(this.details ? { details: this.details } : {}),
    };
  }
}

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}

export function toSafetyError(e: unknown): SafetyErrorShape {
  if (isAppError(e)) return e.toJSON();
  return {
    code: 'INTERNAL_ERROR',
    message: 'Something went wrong on our side. Please try again.',
    allowed: false,
  };
}
