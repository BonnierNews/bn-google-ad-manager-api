import { mock } from "node:test";

export const fakeRestFetch = (status: number, body: unknown) =>
  mock.method(
    global,
    "fetch",
    async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })
  );

export type FakeRestFetch = ReturnType<typeof fakeRestFetch>;

export const sentRequest = (fetchMock: FakeRestFetch) => {
  const [url, init] = fetchMock.mock.calls[0].arguments as unknown as [URL | string, RequestInit];

  return {
    url: new URL(url),
    method: init.method,
    headers: new Headers(init.headers),
    body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
  };
};
