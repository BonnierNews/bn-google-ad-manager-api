import { z } from "zod";

export class GAMRestError extends Error {
  constructor(readonly status: number, readonly body: unknown) {
    super(messageFromGoogle(body) ?? `Ad Manager responded with status ${status}`);
    this.name = "GAMRestError";
  }
}

export class GAMValidationError extends Error {
  constructor(message: string, readonly issues: z.ZodError["issues"] = []) {
    super(message);
    this.name = "GAMValidationError";
  }
}

function messageFromGoogle(body: unknown): string | undefined {
  const message = (body as { error?: { message?: unknown } } | undefined)?.error?.message;
  return typeof message === "string" ? message : undefined;
}
