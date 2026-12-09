import assert from "node:assert";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { GAMClient } from "../src";
import { fakeRestFetch } from "./helpers/fake-rest-fetch";
import { enablefakeSoap } from "./helpers/fake-soap";

const authorizedClient = async () => {
  const client = new GAMClient();
  await client.authorize({ accessToken: "foo-bar", networkCode: "123456789", apiVersion: "v202608" });
  return client;
};

const recordWarnings = () => mock.method(process, "emitWarning", () => {});

const replaceableServices = {
  OrderService: ["rest.orders"],
  LineItemService: ["rest.lineItems"],
  CreativeService: ["rest.creatives"],
  PlacementService: ["rest.placements"],
  CustomTargetingService: ["rest.customTargetingKeys", "rest.customTargetingValues"],
};

const servicesWithoutReplacement = [
  "LineItemCreativeAssociationService",
  "UserService",
  "ForecastService",
  "CompanyService",
];

describe("gam soap deprecation", () => {
  beforeEach(() => enablefakeSoap());
  afterEach(() => mock.restoreAll());

  for (const [service, replacements] of Object.entries(replaceableServices)) {
    it(`warns once per process that ${service} is replaced by ${replacements.join(" and ")}`, async () => {
      const emitWarning = recordWarnings();

      await (await authorizedClient()).getService(service);
      await (await authorizedClient()).getService(service);

      assert.equal(emitWarning.mock.callCount(), 1);
      const [message, options] = emitWarning.mock.calls[0].arguments as unknown as [string, object];
      assert.match(message, new RegExp(service));
      for (const replacement of replacements) assert.match(message, new RegExp(replacement.replace(".", "\\.")));
      assert.match(message, /2028-03-01/);
      assert.match(message, /version 3/);
      assert.deepEqual(options, { type: "DeprecationWarning", code: "BN_GAM_SOAP" });
    });
  }

  for (const service of servicesWithoutReplacement) {
    it(`stays quiet for ${service}, which rest cannot replace yet`, async () => {
      const emitWarning = recordWarnings();

      await (await authorizedClient()).getService(service);

      assert.equal(emitWarning.mock.callCount(), 0);
    });
  }

  it("stays quiet for a service name that is not a SOAP service", async () => {
    const emitWarning = recordWarnings();

    await (await authorizedClient()).getService("constructor");

    assert.equal(emitWarning.mock.callCount(), 0);
  });

  it("stays quiet for REST calls", async () => {
    const emitWarning = recordWarnings();
    fakeRestFetch(200, {});

    await (await authorizedClient()).rest.orders.get(456);

    assert.equal(emitWarning.mock.callCount(), 0);
  });
});
