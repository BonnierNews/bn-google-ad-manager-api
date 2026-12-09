import { GAMRestError } from "./errors";

const API = "https://admanager.googleapis.com/v1";

export type RestCredentials = { networkCode: string; accessToken: string };

export type RestRequest = {
  method: "GET" | "POST";
  path: string;
  query?: Record<string, string | number | undefined>;
  body?: unknown;
};

export async function send(accessToken: string, { method, path, query = {}, body }: RestRequest): Promise<unknown> {
  const url = new URL(`${API}/${path}`);
  for (const [parameter, value] of Object.entries(query)) {
    if (value !== undefined) url.searchParams.set(parameter, String(value));
  }

  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => undefined);

  if (!response.ok) throw new GAMRestError(response.status, payload);
  return payload;
}
