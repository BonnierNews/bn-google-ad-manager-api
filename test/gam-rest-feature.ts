import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { GAMClient, GAMRestError, GAMValidationError } from "../src";
import { fakeRestFetch, sentRequest } from "./helpers/fake-rest-fetch";

const NETWORK = "networks/123456789";
const API = "https://admanager.googleapis.com/v1";

const authorizedClient = async (accessToken = "foo-bar") => {
  const client = new GAMClient();
  await client.authorize({ accessToken, networkCode: "123456789", apiVersion: "v202608" });
  return client;
};

const validOrder = {
  displayName: "Campaign",
  advertiser: `${NETWORK}/companies/1`,
  trafficker: `${NETWORK}/users/2`,
};

describe("gam rest client", () => {
  afterEach(() => mock.restoreAll());

  it("rejects a REST call before 'authorize' without calling Google", async () => {
    const fetchMock = fakeRestFetch(200, {});

    await assert.rejects(() => new GAMClient().rest.orders.get("456"), /Client not authorized/);
    assert.equal(fetchMock.mock.callCount(), 0);
  });

  it("uses the token from the latest 'authorize'", async () => {
    const client = await authorizedClient("expired-token");
    await client.authorize({ accessToken: "fresh-token", networkCode: "123456789", apiVersion: "v202608" });
    const fetchMock = fakeRestFetch(200, {});

    await client.rest.orders.get("456");

    assert.equal(sentRequest(fetchMock).headers.get("authorization"), "Bearer fresh-token");
  });

  it("rejects with Google's status and message when the call fails", async () => {
    const client = await authorizedClient();
    fakeRestFetch(403, {
      error: { code: 403, message: "Request had insufficient authentication scopes.", status: "PERMISSION_DENIED" },
    });

    await assert.rejects(
      () => client.rest.orders.get("456"),
      (error: unknown) => {
        assert(error instanceof GAMRestError);
        assert.equal(error.status, 403);
        assert.match(error.message, /insufficient authentication scopes/);
        return true;
      }
    );
  });

  it("rejects with the status when Google answers a failed call with something other than JSON", async () => {
    const client = await authorizedClient();
    fakeRestFetch(404, "<html><title>Error 404 (Not Found)</title></html>");

    await assert.rejects(
      () => client.rest.orders.get("456"),
      (error: unknown) => {
        assert(error instanceof GAMRestError);
        assert.equal(error.status, 404);
        return true;
      }
    );
  });

  describe("orders", () => {
    it("gets an order by id with the bearer token", async () => {
      const client = await authorizedClient();
      const order = { name: `${NETWORK}/orders/456`, ...validOrder, status: "APPROVED" };
      const fetchMock = fakeRestFetch(200, order);

      const result = await client.rest.orders.get("456");

      const request = sentRequest(fetchMock);
      assert.equal(request.url.href, `${API}/${NETWORK}/orders/456`);
      assert.equal(request.method, "GET");
      assert.equal(request.headers.get("authorization"), "Bearer foo-bar");
      assert.deepEqual(result, order);
    });

    it("gets an order by the resource name another resource refers to it with", async () => {
      const client = await authorizedClient();
      const fetchMock = fakeRestFetch(200, {});

      await client.rest.orders.get(`${NETWORK}/orders/456`);

      assert.equal(sentRequest(fetchMock).url.href, `${API}/${NETWORK}/orders/456`);
    });

    for (const reference of ["../users/5", `${NETWORK}/users/5`, "456?fields=*", ""]) {
      it(`rejects '${reference}' as an order reference without calling Google`, async () => {
        const client = await authorizedClient();
        const fetchMock = fakeRestFetch(200, {});

        await assert.rejects(() => client.rest.orders.get(reference), GAMValidationError);
        assert.equal(fetchMock.mock.callCount(), 0);
      });
    }

    it("lists orders with filter and paging as query parameters", async () => {
      const client = await authorizedClient();
      const page = { orders: [{ name: `${NETWORK}/orders/456` }], nextPageToken: "next" };
      const fetchMock = fakeRestFetch(200, page);

      const result = await client.rest.orders.list({ filter: "externalOrderId = 42", pageSize: 10 });

      const request = sentRequest(fetchMock);
      assert.equal(request.url.origin + request.url.pathname, `${API}/${NETWORK}/orders`);
      assert.equal(request.method, "GET");
      assert.equal(request.headers.get("authorization"), "Bearer foo-bar");
      assert.deepEqual(Object.fromEntries(request.url.searchParams), {
        filter: "externalOrderId = 42",
        pageSize: "10",
      });
      assert.deepEqual(result, page);
    });

    it("lists an empty array when Google leaves the orders out of an empty page", async () => {
      const client = await authorizedClient();
      fakeRestFetch(200, {});

      assert.deepEqual(await client.rest.orders.list(), { orders: [] });
    });

    it("keeps response fields and enum values the schema does not know", async () => {
      const client = await authorizedClient();
      const order = { name: `${NETWORK}/orders/456`, status: "A_STATUS_ADDED_LATER", addedLater: { any: 1 } };
      fakeRestFetch(200, order);

      assert.deepEqual(await client.rest.orders.get("456"), order);
    });

    it("rejects an order missing required fields without calling Google", async () => {
      const client = await authorizedClient();
      const fetchMock = fakeRestFetch(200, {});

      await assert.rejects(
        () => client.rest.orders.batchCreate([{ displayName: "Campaign" } as any]),
        (error: unknown) => {
          assert(error instanceof GAMValidationError);
          assert.match(error.message, /advertiser/);
          assert.match(error.message, /trafficker/);
          return true;
        }
      );
      assert.equal(fetchMock.mock.callCount(), 0);
    });

    it("rejects an order with a misspelled field without calling Google", async () => {
      const client = await authorizedClient();
      const fetchMock = fakeRestFetch(200, {});

      await assert.rejects(
        () => client.rest.orders.batchCreate([{ ...validOrder, poNumer: "PO-1" } as any]),
        GAMValidationError
      );
      assert.equal(fetchMock.mock.callCount(), 0);
    });

    it("creates orders in one batch under the network", async () => {
      const client = await authorizedClient();
      const created = { orders: [{ name: `${NETWORK}/orders/456`, ...validOrder, status: "DRAFT" }] };
      const fetchMock = fakeRestFetch(200, created);

      const result = await client.rest.orders.batchCreate([validOrder]);

      const request = sentRequest(fetchMock);
      assert.equal(request.url.href, `${API}/${NETWORK}/orders:batchCreate`);
      assert.equal(request.method, "POST");
      assert.equal(request.headers.get("authorization"), "Bearer foo-bar");
      assert.equal(request.headers.get("content-type"), "application/json");
      assert.deepEqual(request.body, { requests: [{ parent: NETWORK, order: validOrder }] });
      assert.deepEqual(result, created);
    });

    it("accepts an order read from Google as the base for a new one", async () => {
      const client = await authorizedClient();
      const fetchMock = fakeRestFetch(200, { orders: [] });
      const readFromGoogle = { ...validOrder, status: "A_STATUS_ADDED_LATER", updateTime: "2026-12-09T08:00:00Z" };

      await client.rest.orders.batchCreate([{ ...readFromGoogle, displayName: "Campaign copy" }]);

      assert.equal(fetchMock.mock.callCount(), 1);
    });
  });

  const creatableResources = [
    {
      collection: "lineItems",
      valid: {
        displayName: "Leaderboard",
        order: `${NETWORK}/orders/456`,
        lineItemType: "STANDARD",
        costType: "CPM",
        creativeRotationType: "EVENLY",
        startTime: "2026-12-10T00:00:00+01:00",
        rate: { currencyCode: "SEK", units: "120" },
        creativePlaceholders: [{ size: { width: 980, height: 240, sizeType: "PIXEL" } }],
        targeting: {},
      },
      invalid: { lineItemType: "NOT_A_LINE_ITEM_TYPE" },
    },
    {
      collection: "creatives",
      valid: {
        displayName: "Banner",
        advertiser: `${NETWORK}/companies/1`,
        size: { width: 980, height: 240, sizeType: "PIXEL" },
      },
      invalid: { size: { width: "980" } },
    },
    {
      collection: "placements",
      valid: { displayName: "Front page", targetedAdUnits: [`${NETWORK}/adUnits/7`] },
      invalid: { targetedAdUnits: `${NETWORK}/adUnits/7` },
    },
    {
      collection: "customTargetingKeys",
      valid: { adTagName: "section", type: "FREEFORM", reportableType: "OFF" },
      invalid: { type: "FREE_FORM" },
    },
    {
      collection: "customTargetingValues",
      valid: { adTagName: "sport", customTargetingKey: `${NETWORK}/customTargetingKeys/3`, matchType: "EXACT" },
      invalid: { matchType: "EXACTLY" },
    },
  ] as const;

  for (const { collection, valid, invalid } of creatableResources) {
    describe(collection, () => {
      it("gets one by id with the bearer token", async () => {
        const client = await authorizedClient();
        const resource = { name: `${NETWORK}/${collection}/456` };
        const fetchMock = fakeRestFetch(200, resource);

        const result = await client.rest[collection].get(456);

        const request = sentRequest(fetchMock);
        assert.equal(request.url.href, `${API}/${NETWORK}/${collection}/456`);
        assert.equal(request.method, "GET");
        assert.equal(request.headers.get("authorization"), "Bearer foo-bar");
        assert.deepEqual(result, resource);
      });

      it("rejects a reference to another kind of resource without calling Google", async () => {
        const client = await authorizedClient();
        const fetchMock = fakeRestFetch(200, {});

        await assert.rejects(() => client.rest[collection].get(`${NETWORK}/users/5`), GAMValidationError);
        assert.equal(fetchMock.mock.callCount(), 0);
      });

      it("lists with the filter as a query parameter and an array even when empty", async () => {
        const client = await authorizedClient();
        const fetchMock = fakeRestFetch(200, {});

        const result = await client.rest[collection].list({ filter: 'displayName = "a*"' });

        const request = sentRequest(fetchMock);
        assert.equal(request.url.origin + request.url.pathname, `${API}/${NETWORK}/${collection}`);
        assert.equal(request.url.searchParams.get("filter"), 'displayName = "a*"');
        assert.deepEqual(result, { [collection]: [] });
      });

      it("creates one under the network", async () => {
        const client = await authorizedClient();
        const created = { name: `${NETWORK}/${collection}/456`, ...valid };
        const fetchMock = fakeRestFetch(200, created);

        const result = await client.rest[collection].create(valid as any);

        const request = sentRequest(fetchMock);
        assert.equal(request.url.href, `${API}/${NETWORK}/${collection}`);
        assert.equal(request.method, "POST");
        assert.equal(request.headers.get("content-type"), "application/json");
        assert.deepEqual(request.body, valid);
        assert.deepEqual(result, created);
      });

      it("rejects one missing required fields without calling Google", async () => {
        const client = await authorizedClient();
        const fetchMock = fakeRestFetch(200, {});

        await assert.rejects(() => client.rest[collection].create({} as any), GAMValidationError);
        assert.equal(fetchMock.mock.callCount(), 0);
      });

      it("rejects one with a wrongly typed or unknown enum field without calling Google", async () => {
        const client = await authorizedClient();
        const fetchMock = fakeRestFetch(200, {});

        await assert.rejects(() => client.rest[collection].create({ ...valid, ...invalid } as any), GAMValidationError);
        assert.equal(fetchMock.mock.callCount(), 0);
      });
    });
  }
});
