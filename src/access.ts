export type ApiAccess = { usable: true } | { usable: false; reason: string };
export type AccessReport = { rest: ApiAccess; soap: ApiAccess };

type Failure = Error & { status?: number; response?: { status?: number }; cause?: { message?: string } };

function reasonFor(failure: unknown) {
  if (!(failure instanceof Error)) return String(failure);

  const { status, response, message, cause } = failure as Failure;
  return [status ?? response?.status, message, cause?.message]
    .filter((part) => part !== undefined)
    .join(": ")
    .replace(/\s+/g, " ");
}

export async function accessTo(probe: () => Promise<unknown>): Promise<ApiAccess> {
  try {
    await probe();
    return { usable: true };
  } catch (failure) {
    return { usable: false, reason: reasonFor(failure) };
  }
}
