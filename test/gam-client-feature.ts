import assert from "node:assert";
import { describe, it, before } from "node:test";
import { GAMClient, GAMClientConfig } from "../src/GAMClient";
import { FakeRestFetch, fakeRestFetch } from "./helpers/fake-rest-fetch";
import { enablefakeSoap } from "./helpers/fake-soap";

// Setup the client for testing
const client = new GAMClient();
// The reason for unknown cast is to access the internal properties of the client for testing purposes.
const internals = client as unknown as GAMClientConfig;

describe("gam client", async () => {
  let fetchMock: FakeRestFetch;

  before(() => {
    fetchMock = fakeRestFetch(200, {});
    enablefakeSoap()
  })

  it("Client gives back error if calling 'getService' before 'authorize'", async () => {
    try {
      await client.getService("LineItemService");
      assert(false, "Should not be able to call getService before authorize");
    } catch (e) {
      assert(e === "Client not authorized");
    }
  });

  it("Client should be able to authorize correctly with a given apiVersion", async () => {
    await client.authorize({
      accessToken: "foo-bar",
      networkCode: "123456789",
      apiVersion: "v202309"
    });

    const { apiVersion, networkCode, accessToken } = internals;

    assert.equal(apiVersion, "v202309");
    assert.equal(networkCode, "123456789");
    assert.equal(accessToken, "foo-bar");
  });

  it("Client should authorize with the final SOAP version when no apiVersion is given, without calling Google", async () => {
    await client.authorize({
      accessToken: "foo-bar",
      networkCode: "123456789",
    });

    const { apiVersion, networkCode, accessToken } = internals;

    assert.equal(apiVersion, "v202608");
    assert.equal(networkCode, "123456789");
    assert.equal(accessToken, "foo-bar");
    assert.equal(fetchMock.mock.callCount(), 0);
  });

  it("Client should authorize with the final SOAP version when the given apiVersion is empty", async () => {
    await client.authorize({
      accessToken: "foo-bar",
      networkCode: "123456789",
      apiVersion: "",
    });

    assert.equal(internals.apiVersion, "v202608");
  });

  it("Client should be able to get a service right after an 'authorize' that was not awaited", async () => {
    const notAwaited = new GAMClient();
    notAwaited.authorize({ accessToken: "foo-bar", networkCode: "123456789" });

    const creativeService = await notAwaited.getService("CreativeService");

    assert(creativeService.setSecurity !== undefined);
    assert.equal((notAwaited as unknown as GAMClientConfig).apiVersion, "v202608");
  });

  it("Client should be able to get a service", async () => {
    const creativeService = await client.getService("CreativeService");

    assert(creativeService.setSecurity !== undefined);
    assert(creativeService.addSoapHeader !== undefined);
  });

  it("Client should be able to authorize correctly with an applicationName", async () => {
    await client.authorize({
      accessToken: "foo-bar",
      networkCode: "123456789",
      applicationName: "my-app"
    });

    const { networkCode, accessToken, applicationName } = internals;

    assert.equal(networkCode, "123456789");
    assert.equal(accessToken, "foo-bar");
    assert.equal(applicationName, "my-app");
  });

  it("Client should fall back to the default applicationName when none is given", async () => {
    await client.authorize({
      accessToken: "foo-bar",
      networkCode: "123456789",
    });

    assert.equal(internals.applicationName, "content-api");
  });
});