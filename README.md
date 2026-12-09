This repo is a fork of https://github.com/thewizarodofoz/google-ad-manager-api to update dependencies, functionality and add typing for the different gam services.

We have tried to keep the overall structure intact, but we moved the authorization to its own step for readability reasons.
Checkout Step #2 for the change and Step #3 for code removal.

# BN Google Ad Manager Node Api

A wrapper around Google's [Ad Manager API](https://developers.google.com/ad-manager/api/docs/release-notes).

Google deprecated the Ad Manager SOAP API on 8 December 2026. Version 2 of this package adds the REST API next to the SOAP one, so call sites can move one at a time:

|               | `client.rest`                              | `client.getService`                          |
| ------------- | ------------------------------------------ | -------------------------------------------- |
| Talks to      | REST API (`admanager.googleapis.com/v1`)   | SOAP API (`ads.google.com/apis/ads`)         |
| Status        | Recommended                                | Deprecated, removed in version 3             |
| Covers        | The resources in [REST API](#rest-api)     | Every SOAP service                           |
| Stops working | —                                          | When Google stops serving the SOAP version   |

Google's [SOAP deprecation schedule](https://developers.google.com/ad-manager/api/soap/deprecation):

| SOAP version    | Stops on      |
| --------------- | ------------- |
| v202608 (final) | 1 March 2028  |
| v202605         | 1 June 2027   |
| v202602         | 1 March 2027  |

From 1 February 2027 new API clients cannot use the SOAP API. Existing ones can until 1 March 2028.

## Features

- Promise based - use Promise or async/await
- Non opinionated about auth mechanisms - obtain a token however you like
- REST requests are validated with [Zod](https://zod.dev) before they are sent
- Typed (TypeScript-ish)

## Install

```bash
npm i @BonnierNews/bn-google-ad-manager-api
```

## Usage

### Step #1

Obtain an access token in whatever way you like, for example using [Google Auth Library](https://github.com/google/google-auth-library-nodejs)'s [JSON Web Tokens](https://github.com/google/google-auth-library-nodejs#json-web-tokens) mechanism.

The two APIs take different scopes. The REST API lists `https://www.googleapis.com/auth/admanager` (or `admanager.readonly`), the SOAP API uses `https://www.googleapis.com/auth/dfp`. Ask for both while you use both:

```ts
const { auth } = require("google-auth-library");

const keys = {
  type: "service_account",
  project_id: "...",
  private_key_id: "...",
  private_key: "...",
  client_email: "...",
  client_id: "...",
  auth_uri: "https://accounts.google.com/o/oauth2/auth",
  token_uri: "https://oauth2.googleapis.com/token",
  auth_provider_x509_cert_url: "https://www.googleapis.com/oauth2/v1/certs",
  client_x509_cert_url: "...",
};

const client = auth.fromJSON(keys);
client.scopes = ["https://www.googleapis.com/auth/admanager", "https://www.googleapis.com/auth/dfp"];
await client.authorize();
```

### Step #2

Create a client and authorize it with the token from step #1:

```ts
import { GAMClient } from "@BonnierNews/bn-google-ad-manager-api";

const gamClient = new GAMClient();
await gamClient.authorize({ networkCode: "...", accessToken: client.credentials.access_token });
```

`apiVersion` is the SOAP version and only matters for `getService`. Without it the client uses `v202608`, the final SOAP version.

`authorize` only stores these values. It makes no request to Google, so it cannot tell whether the token works; [`checkAccess`](#checking-which-api-the-token-can-use) does that.

Google access tokens expire. Call `authorize` again with the new token: every later REST call uses it.

## Checking which API the token can use

`checkAccess` asks both APIs for the authorized network and reports the outcome for each:

```ts
const access = await gamClient.checkAccess();
// { rest: { usable: true }, soap: { usable: false, reason: "401: Error http status codes" } }

if (!access.rest.usable) console.warn(`GAM REST API is unusable: ${access.rest.reason}`);
```

- It never rejects. An API that refuses the token, cannot be reached or is asked before `authorize` is reported as `{ usable: false, reason }`, and the other API's result is unaffected.
- An unusable API disables nothing: `gamClient.rest` and `getService` stay callable either way.
- It sends one request to each API, and loads a WSDL the first time, so call it at startup or from a health check rather than on every request.

The REST API lists only the `admanager` scopes, so a token requested with only the `dfp` scope is expected to report `rest` as unusable.

To run the check from this repository against Google:

```bash
GAM_NETWORK_CODE=123456 npm run check:access -- dfp
GAM_NETWORK_CODE=123456 npm run check:access -- dfp admanager
```

The arguments are the scopes to request a token with, through Google's [application default credentials](https://cloud.google.com/docs/authentication/application-default-credentials). Without arguments both scopes are requested. Set `GAM_ACCESS_TOKEN` to check a token you already have, and `GAM_API_VERSION` to check a SOAP version other than `v202608`.

## REST API

```ts
const order = await gamClient.rest.orders.get(123456);

const { orders, nextPageToken } = await gamClient.rest.orders.list({
  filter: "externalOrderId = 42",
  pageSize: 50,
});

const { lineItems } = await gamClient.rest.lineItems.list({ filter: `order = "${order.name}"` });

const placement = await gamClient.rest.placements.create({ displayName: "Front page" });

const { orders: created } = await gamClient.rest.orders.batchCreate([
  {
    displayName: "Campaign",
    advertiser: "networks/123/companies/456",
    trafficker: "networks/123/users/789",
  },
]);
```

### Resources

| `gamClient.rest.`       | Methods                      | Google REST resource             | Replaces SOAP service    |
| ----------------------- | ---------------------------- | -------------------------------- | ------------------------ |
| `orders`                | `get`, `list`, `batchCreate` | `networks.orders`                | `OrderService`           |
| `lineItems`             | `get`, `list`, `create`      | `networks.lineItems`             | `LineItemService`        |
| `creatives`             | `get`, `list`, `create`      | `networks.creatives`             | `CreativeService`        |
| `placements`            | `get`, `list`, `create`      | `networks.placements`            | `PlacementService`       |
| `customTargetingKeys`   | `get`, `list`, `create`      | `networks.customTargetingKeys`   | `CustomTargetingService` |
| `customTargetingValues` | `get`, `list`, `create`      | `networks.customTargetingValues` | `CustomTargetingService` |

Orders have `batchCreate` only, because Google's REST API has no method that creates a single order.

### `get(idOrName)`

Takes the numeric id (`123456`) or the resource name Google uses to refer to the resource (`"networks/123/orders/123456"`), so a reference found on another resource can be passed straight in: `gamClient.rest.orders.get(lineItem.order)`. Anything else is rejected before a request is made.

### `list({ filter, orderBy, pageSize, pageToken, skip })`

The options are passed to Google unchanged. Two things differ from SOAP's `get…ByStatement`:

- **Filters are not PQL.** Strings take double quotes, and references are resource names instead of ids: `WHERE orderId = 456` becomes `order = "networks/123/orders/456"`. See Google's [filter syntax](https://developers.google.com/ad-manager/api/filters). The fields a resource can be filtered on are listed under `filter` on its `list` method in Google's reference.
- **There is no `totalResultSetSize`.** Google only counts the total when asked to through a field mask, which this client does not send. The list (`orders`, `lineItems`, …) is always an array, empty when nothing matched, so check its length. Follow `nextPageToken` for more pages; a page holds 50 resources unless `pageSize` asks for more, up to 1000.

Values placed in a filter are yours to escape, the same as with PQL.

### `create(resource)` and `orders.batchCreate(orders)`

The resource is checked against a schema before anything is sent:

- fields Google marks as required on create must be present
- values must have the right type, and enum fields one of the values Google documents
- fields the schema does not know are rejected, which catches misspelled names
- fields Google marks as output only (`status`, `updateTime`, …) are accepted, so a resource read from Google can be the base for a new one; Google ignores them

A resource that fails rejects with `GAMValidationError` and no request is made. The schemas know the shape Google documents, not its business rules: a creative without content passes here and is turned down by Google.

Responses are read leniently. Fields and enum values that Google has added since the schemas were generated are kept as they are.

### Errors

```ts
import { GAMRestError, GAMValidationError } from "@BonnierNews/bn-google-ad-manager-api";

try {
  await gamClient.rest.lineItems.create(lineItem);
} catch (error) {
  if (error instanceof GAMValidationError) console.log(error.message, error.issues);
  if (error instanceof GAMRestError) console.log(error.status, error.message, error.body);
}
```

- `GAMValidationError`: the resource, id or resource name did not pass the checks above. `issues` holds the Zod issues.
- `GAMRestError`: Google answered with an error. `status` is the HTTP status, `message` Google's message, `body` the response body. A `403` about authentication scopes usually means the token lacks the `admanager` scope from step #1.

### Schemas and types

The Zod schemas and their types are exported under `schemas`:

```ts
import { schemas } from "@BonnierNews/bn-google-ad-manager-api";

const lineItem: schemas.LineItemInput = { ... };
schemas.lineItemInputSchema.safeParse(lineItem);
```

`…InputSchema` is the strict schema used for requests, `…Schema` the lenient one used for responses.

They are generated from Google's [discovery document](https://admanager.googleapis.com/$discovery/rest?version=v1) into `src/rest/generated/schemas.ts`. To pick up changes Google has made:

```bash
npm run generate:rest
```

The resources to generate for are listed at the top of `scripts/generate-rest-schemas.ts`. The script stops with an error when it meets a field type it has no mapping for.

## SOAP API (deprecated)

`getService` works as in version 1 and reaches every SOAP service, until Google stops serving the SOAP version in use. Version 3 of this package removes it.

### Step #3

Use the client to create a service.

```ts
await gamClient.authorize({ networkCode: "...", apiVersion: "v202608", accessToken: client.credentials.access_token });

const lineItemService = await gamClient.getService("LineItemService");
```

### Step #4

Invoke service methods:

```ts
const res = await lineItemService.getLineItemsByStatement({
  filterStatement: {
    query: "WHERE name LIKE 'prebid%'",
  },
});

console.log(res.results[0].id);
```

- The SOAP API returns an `rval` field for each method invocation. This package returns the content of that field, so `LineItemService.getLineItemsByStatement` returns a `LineItemPage` object directly.
- A service keeps the token it was created with. When the token has been renewed, create the service again, either after a new `authorize` or with the token as the second argument: `gamClient.getService("LineItemService", newToken)`.

### Deprecation warnings

Asking for a SOAP service that `gamClient.rest` can replace prints a Node deprecation warning, once per process for each service:

```
(node:1234) [BN_GAM_SOAP] DeprecationWarning: OrderService over SOAP is removed in version 3 of this package, and Google stops serving it on 2028-03-01. Use rest.orders instead.
```

It is printed for `OrderService`, `LineItemService`, `CreativeService`, `PlacementService` and `CustomTargetingService`. The other services stay quiet until `gamClient.rest` has a replacement for them; the release that adds one also adds the warning.

The warning goes to stderr and follows Node's own switches: `node --trace-deprecation` shows which call caused it, `--no-deprecation` hides it and `--throw-deprecation` turns it into an error. To handle it in code, listen for it and check the code:

```js
process.on("warning", (warning) => {
  if (warning.code === "BN_GAM_SOAP") logger.warn(warning.message);
});
```

### Moving a call from SOAP to REST

| SOAP                                                                                           | REST                                                                        |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `OrderService.getOrdersByStatement` with `WHERE id = 456`                                      | `rest.orders.get(456)`                                                      |
| `OrderService.getOrdersByStatement` with `WHERE externalOrderId = 42`                          | `rest.orders.list({ filter: "externalOrderId = 42" })`                      |
| `OrderService.createOrders`                                                                    | `rest.orders.batchCreate([...])`                                            |
| `LineItemService.getLineItemsByStatement` with `WHERE id = 789`                                | `rest.lineItems.get(789)`                                                   |
| `LineItemService.getLineItemsByStatement` with `WHERE orderId = 456`                           | `rest.lineItems.list({ filter: 'order = "networks/123/orders/456"' })`      |
| `LineItemService.createLineItems`                                                              | `rest.lineItems.create(...)`, one call per line item                        |
| `CreativeService.getCreativesByStatement` with `WHERE id = 321`                                | `rest.creatives.get(321)`                                                   |
| `CreativeService.createCreatives`                                                              | `rest.creatives.create(...)`, one call per creative                         |
| `PlacementService.getPlacementsByStatement`                                                    | `rest.placements.get(...)` or `rest.placements.list(...)`                   |
| `CustomTargetingService.getCustomTargetingKeysByStatement` / `…ValuesByStatement`              | `rest.customTargetingKeys` / `rest.customTargetingValues`, `get` or `list`  |

The objects differ as well. In REST a resource is identified by `name` (`networks/123/orders/456`) instead of `id`, what SOAP calls `name` is `displayName`, references to other resources are resource names instead of ids, and timestamps are RFC 3339 strings. Google's [migration guide](https://developers.google.com/ad-manager/api/migration) has the details.

These SOAP services have a REST resource at Google that `gamClient.rest` does not cover yet, so they stay on `getService` for now:

| SOAP service                                                              | Google REST resource                                |
| ------------------------------------------------------------------------- | --------------------------------------------------- |
| `LineItemCreativeAssociationService`, including `getPreviewUrl`           | `networks.lineItems.creatives`, including `preview` |
| `CompanyService`                                                          | `networks.companies`                                |
| `UserService`                                                             | `networks.users`                                    |
| `ForecastService.getTrafficData`                                          | `networks.runTrafficData`                           |
| `TeamService`                                                             | `networks.teams`                                    |
| `CustomFieldService`                                                      | `networks.customFields`                             |
| `MobileApplicationService`                                                | `networks.applications`                             |
| `InventoryService`                                                        | `networks.adUnits`                                  |
