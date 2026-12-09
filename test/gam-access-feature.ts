import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { GAMClient } from "../src";
import { fakeRestFetch, sentRequest } from "./helpers/fake-rest-fetch";
import { enablefakeSoap } from "./helpers/fake-soap";

const authorizedClient = async () => {
  const client = new GAMClient();
  await client.authorize({ accessToken: "foo-bar", networkCode: "123456789" });
  return client;
};

const soapAnswering = (answer: unknown = [{ rval: { networkCode: "123456789" } }]) =>
  enablefakeSoap({ getCurrentNetwork: () => {}, getCurrentNetworkAsync: async () => answer });

const soapFailing = (failure: Error) =>
  enablefakeSoap({
    getCurrentNetwork: () => {},
    getCurrentNetworkAsync: async () => {
      throw failure;
    },
  });

describe("gam client access check", () => {
  afterEach(() => mock.restoreAll());

  it("reports both APIs usable when both answer for the authorized network", async () => {
    const client = await authorizedClient();
    const fetchMock = fakeRestFetch(200, { name: "networks/123456789" });
    soapAnswering();

    assert.deepEqual(await client.checkAccess(), { rest: { usable: true }, soap: { usable: true } });

    const request = sentRequest(fetchMock);
    assert.equal(request.url.href, "https://admanager.googleapis.com/v1/networks/123456789");
    assert.equal(request.method, "GET");
    assert.equal(request.headers.get("authorization"), "Bearer foo-bar");
  });

  it("reports REST unusable with Google's reason while SOAP stays usable", async () => {
    const client = await authorizedClient();
    fakeRestFetch(403, {
      error: { code: 403, message: "Request had insufficient authentication scopes.", status: "PERMISSION_DENIED" },
    });
    soapAnswering();

    assert.deepEqual(await client.checkAccess(), {
      rest: { usable: false, reason: "403: Request had insufficient authentication scopes." },
      soap: { usable: true },
    });
  });

  it("reports SOAP unusable with its reason while REST stays usable", async () => {
    const client = await authorizedClient();
    fakeRestFetch(200, {});
    soapFailing(Object.assign(new Error("Error http status codes"), { response: { status: 401 } }));

    assert.deepEqual(await client.checkAccess(), {
      rest: { usable: true },
      soap: { usable: false, reason: "401: Error http status codes" },
    });
  });

  it("reports SOAP unusable when the service answers without a network", async () => {
    const client = await authorizedClient();
    fakeRestFetch(200, {});
    soapAnswering([undefined]);

    const { rest, soap } = await client.checkAccess();

    assert.deepEqual(rest, { usable: true });
    assert.equal(soap.usable, false);
  });

  it("reports unreachable APIs instead of rejecting", async () => {
    const client = await authorizedClient();
    mock.method(global, "fetch", async () => {
      throw new TypeError("fetch failed", { cause: new Error("getaddrinfo ENOTFOUND admanager.googleapis.com") });
    });
    soapFailing(new Error("Invalid WSDL URL: https://ads.google.com/x?wsdl\n\n\r Code: 404\n\n\r Response Body: gone"));

    assert.deepEqual(await client.checkAccess(), {
      rest: { usable: false, reason: "fetch failed: getaddrinfo ENOTFOUND admanager.googleapis.com" },
      soap: { usable: false, reason: "Invalid WSDL URL: https://ads.google.com/x?wsdl Code: 404 Response Body: gone" },
    });
  });

  it("reports both APIs unusable before 'authorize' without calling Google", async () => {
    const fetchMock = fakeRestFetch(200, {});
    soapAnswering();

    assert.deepEqual(await new GAMClient().checkAccess(), {
      rest: { usable: false, reason: "Client not authorized" },
      soap: { usable: false, reason: "Client not authorized" },
    });
    assert.equal(fetchMock.mock.callCount(), 0);
  });

  it("leaves both APIs callable after a check in which one was unusable", async () => {
    const client = await authorizedClient();
    fakeRestFetch(403, { error: { message: "Request had insufficient authentication scopes." } });
    soapAnswering();
    await client.checkAccess();

    const networkService = await client.getService("NetworkService");
    assert.deepEqual(await networkService.getCurrentNetwork(), { networkCode: "123456789" });

    mock.restoreAll();
    fakeRestFetch(200, { name: "networks/123456789/orders/456" });
    assert.deepEqual(await client.rest.orders.get(456), { name: "networks/123456789/orders/456" });
  });
});
