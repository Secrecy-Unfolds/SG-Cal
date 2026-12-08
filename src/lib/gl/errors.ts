// A refusal the user can act on, with the HTTP status its route answers with
// (400 for bad input, 404 for a record that's gone, 409 for a conflict such as
// a closed period or a missing exchange rate). Anything else thrown inside
// lib/gl is a bug and answers 500.
export class GlError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 = 400
  ) {
    super(message);
    this.name = "GlError";
  }
}

export function isGlError(err: unknown): err is GlError {
  return err instanceof GlError;
}
