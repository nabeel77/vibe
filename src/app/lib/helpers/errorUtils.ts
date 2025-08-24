export type NormalizedHttpError = {
  code?: number | string;
  reason?: string;
  message?: string;
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

export function normalizeUnknownError(err: unknown, fallbackMessage = 'unknown error'): NormalizedHttpError {
  const out: NormalizedHttpError = {};

  // Basic Error case
  if (err instanceof Error) out.message = err.message;

  // Generic object case (Axios/Google client-like)
  if (isObject(err)) {
    // err.code
    const rawCode = (err as Record<string, unknown>).code;
    if (typeof rawCode === 'number' || typeof rawCode === 'string') out.code = rawCode;

    // err.errors?.[0]?.reason
    const errorsVal = (err as Record<string, unknown>).errors;
    if (Array.isArray(errorsVal) && errorsVal.length) {
      const first = errorsVal[0];
      if (isObject(first) && typeof first.reason === 'string') out.reason = first.reason;
    }

    // err.response?.status
    const response = (err as Record<string, unknown>).response;
    if (isObject(response)) {
      const status = (response as Record<string, unknown>).status;
      if (typeof status === 'number') out.code = out.code ?? status;

      // err.response?.data?.error?.errors?.[0]?.reason  (Google APIs style)
      const data = (response as Record<string, unknown>).data;
      if (isObject(data)) {
        const errorObj = (data as Record<string, unknown>).error;
        if (isObject(errorObj)) {
          const nestedErrors = (errorObj as Record<string, unknown>).errors;
          if (Array.isArray(nestedErrors) && nestedErrors.length) {
            const firstNested = nestedErrors[0];
            if (isObject(firstNested) && typeof firstNested.reason === 'string') {
              out.reason = out.reason ?? firstNested.reason;
            }
          }
        }
      }
    }
  }

  if (!out.message) out.message = fallbackMessage;
  return out;
}
