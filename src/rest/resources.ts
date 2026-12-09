import { z } from "zod";
import { GAMValidationError } from "./errors";
import * as schemas from "./generated/schemas";
import { RestCredentials, RestRequest, send } from "./transport";

export type ListOptions = {
  filter?: string;
  orderBy?: string;
  pageSize?: number;
  pageToken?: string;
  skip?: number;
};

type Collection = "orders" | "lineItems" | "creatives" | "placements" | "customTargetingKeys" | "customTargetingValues";
type PageOf<Name extends Collection> = z.ZodType<{ [Key in Name]?: unknown[] }>;

const UNREADABLE_RESPONSE = "Ad Manager sent a response this client cannot read";

function conforming<Schema extends z.ZodType>(schema: Schema, value: unknown, failure: string): z.infer<Schema> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new GAMValidationError(`${failure}\n${z.prettifyError(result.error)}`, result.error.issues);
  }
  return result.data;
}

function resourceName(network: string, collection: Collection, reference: string | number) {
  const name = /^\d+$/.test(String(reference)) ? `${network}/${collection}/${reference}` : String(reference);
  if (!new RegExp(`^networks/\\d+/${collection}/\\d+$`).test(name)) {
    throw new GAMValidationError(`'${reference}' is neither an id nor a resource name in ${collection}`);
  }
  return name;
}

export function createRestResources(credentials: () => RestCredentials) {
  const network = () => `networks/${credentials().networkCode}`;

  const call = async <Schema extends z.ZodType>(responseSchema: Schema, request: RestRequest) =>
    conforming(responseSchema, await send(credentials().accessToken, request), UNREADABLE_RESPONSE);

  const readable = <Name extends Collection, Item extends z.ZodType, Page extends PageOf<Name>>(
    collection: Name,
    item: Item,
    page: Page
  ) => ({
    get: async (reference: string | number) =>
      call(item, { method: "GET", path: resourceName(network(), collection, reference) }),

    list: async (options: ListOptions = {}) => {
      const found = await call(page, { method: "GET", path: `${network()}/${collection}`, query: options });
      return { ...found, [collection]: found[collection] ?? [] } as z.infer<Page> & Record<Name, z.infer<Item>[]>;
    },
  });

  const creatable = <Name extends Collection, Item extends z.ZodType, Page extends PageOf<Name>, Input extends z.ZodType>(
    collection: Name,
    item: Item,
    page: Page,
    input: Input
  ) => ({
    ...readable(collection, item, page),

    create: async (resource: z.infer<Input>) =>
      call(item, {
        method: "POST",
        path: `${network()}/${collection}`,
        body: conforming(input, resource, `Invalid ${collection} resource`),
      }),
  });

  return {
    orders: {
      ...readable("orders", schemas.orderSchema, schemas.listOrdersResponseSchema),

      batchCreate: async (orders: schemas.OrderInput[]) => {
        const parent = network();
        const requests = conforming(z.array(schemas.orderInputSchema), orders, "Invalid orders resources").map(
          (order) => ({ parent, order })
        );
        return call(schemas.batchCreateOrdersResponseSchema, {
          method: "POST",
          path: `${parent}/orders:batchCreate`,
          body: { requests },
        });
      },
    },
    lineItems: creatable(
      "lineItems",
      schemas.lineItemSchema,
      schemas.listLineItemsResponseSchema,
      schemas.lineItemInputSchema
    ),
    creatives: creatable(
      "creatives",
      schemas.creativeSchema,
      schemas.listCreativesResponseSchema,
      schemas.creativeInputSchema
    ),
    placements: creatable(
      "placements",
      schemas.placementSchema,
      schemas.listPlacementsResponseSchema,
      schemas.placementInputSchema
    ),
    customTargetingKeys: creatable(
      "customTargetingKeys",
      schemas.customTargetingKeySchema,
      schemas.listCustomTargetingKeysResponseSchema,
      schemas.customTargetingKeyInputSchema
    ),
    customTargetingValues: creatable(
      "customTargetingValues",
      schemas.customTargetingValueSchema,
      schemas.listCustomTargetingValuesResponseSchema,
      schemas.customTargetingValueInputSchema
    ),
  };
}
