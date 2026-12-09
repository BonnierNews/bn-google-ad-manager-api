import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const DISCOVERY_URL = "https://admanager.googleapis.com/$discovery/rest?version=v1";
const OUTPUT = path.join(__dirname, "../src/rest/generated/schemas.ts");
const SCHEMA_PREFIX = "GoogleAdsAdmanagerV1__";

const WRITABLE_RESOURCES = ["Order", "LineItem", "Creative", "Placement", "CustomTargetingKey", "CustomTargetingValue"];
const RESPONSE_ENVELOPES = [
  "ListOrdersResponse",
  "ListLineItemsResponse",
  "ListCreativesResponse",
  "ListPlacementsResponse",
  "ListCustomTargetingKeysResponse",
  "ListCustomTargetingValuesResponse",
  "BatchCreateOrdersResponse",
];

const RESPONSE_SCALARS: Record<string, string> = {
  string: "z.string()",
  integer: "z.number()",
  number: "z.number()",
  boolean: "z.boolean()",
};

const INPUT_SCALARS: Record<string, string> = {
  "string:": "z.string()",
  "string:int64": "int64Input",
  "string:google-datetime": "timestampInput",
  "string:google-duration": "z.string()",
  "string:byte": "z.string()",
  "integer:int32": "z.int()",
  "number:double": "z.number()",
  "boolean:": "z.boolean()",
};

type Property = {
  $ref?: string;
  type?: string;
  format?: string;
  enum?: string[];
  items?: Property;
  description?: string;
  readOnly?: boolean;
};
type Schema = { properties: Record<string, Property> };
type Discovery = { revision: string; schemas: Record<string, Schema> };

const typeName = (schemaName: string) => schemaName.replace(/^Google(AdsAdmanagerV1|Type)_+/, "").replaceAll("_", "");
const constName = (schemaName: string, suffix: string) => {
  const name = typeName(schemaName);
  return name[0].toLowerCase() + name.slice(1) + suffix;
};
const responseConst = (schemaName: string) => constName(schemaName, "Schema");
const inputConst = (schemaName: string) => constName(schemaName, "InputSchema");

const isRequiredOnCreate = (property: Property) => property.description?.startsWith("Required.") ?? false;
const referenceOf = (property: Property) => property.$ref ?? property.items?.$ref;

function unmapped(property: Property): never {
  throw new Error(`No Zod mapping for ${JSON.stringify({ ...property, description: undefined })}`);
}

function responseType(property: Property): string {
  if (property.$ref) return responseConst(property.$ref);
  if (property.type === "array" && property.items) return `z.array(${responseType(property.items)})`;
  return RESPONSE_SCALARS[property.type ?? ""] ?? unmapped(property);
}

function inputType(property: Property): string {
  if (property.readOnly) return "z.unknown()";
  if (property.$ref) return inputConst(property.$ref);
  if (property.enum) return `z.enum(${JSON.stringify(property.enum)})`;
  if (property.type === "array" && property.items) return `z.array(${inputType(property.items)})`;
  return INPUT_SCALARS[`${property.type}:${property.format ?? ""}`] ?? unmapped(property);
}

function dependenciesFirst(
  schemas: Discovery["schemas"],
  roots: string[],
  follows: (property: Property) => boolean
): string[] {
  const ordered: string[] = [];
  const visiting = new Set<string>();

  const visit = (schemaName: string) => {
    if (ordered.includes(schemaName)) return;
    if (visiting.has(schemaName)) throw new Error(`Recursive schema ${schemaName} needs a getter-based mapping`);
    if (!schemas[schemaName]) throw new Error(`Schema ${schemaName} is missing from the discovery document`);

    visiting.add(schemaName);
    Object.values(schemas[schemaName].properties)
      .filter(follows)
      .map(referenceOf)
      .filter((reference): reference is string => reference !== undefined)
      .sort()
      .forEach(visit);
    visiting.delete(schemaName);
    ordered.push(schemaName);
  };

  [...roots].sort().forEach(visit);
  return ordered;
}

function objectSchema(constant: string, factory: string, fields: string[], inferredType: string) {
  return [
    `export const ${constant} = z.${factory}({`,
    ...fields.map((field) => `  ${field},`),
    "});",
    `export type ${inferredType} = z.infer<typeof ${constant}>;`,
    "",
  ].join("\n");
}

function responseSchema(schemaName: string, schema: Schema) {
  const fields = Object.keys(schema.properties)
    .sort()
    .map((key) => `${key}: ${responseType(schema.properties[key])}.optional()`);

  return objectSchema(responseConst(schemaName), "looseObject", fields, typeName(schemaName));
}

function inputSchema(schemaName: string, schema: Schema) {
  const fields = Object.keys(schema.properties)
    .sort()
    .map((key) => {
      const property = schema.properties[key];
      return `${key}: ${inputType(property)}${isRequiredOnCreate(property) ? "" : ".optional()"}`;
    });

  return objectSchema(inputConst(schemaName), "strictObject", fields, `${typeName(schemaName)}Input`);
}

async function loadDiscovery(): Promise<Discovery> {
  const [savedDocument] = process.argv.slice(2);
  if (savedDocument) return JSON.parse(await readFile(savedDocument, "utf-8"));

  const response = await fetch(DISCOVERY_URL);
  if (!response.ok) throw new Error(`Discovery document request failed with ${response.status}`);
  return response.json();
}

async function generate() {
  const { revision, schemas } = await loadDiscovery();
  const writable = WRITABLE_RESOURCES.map((name) => SCHEMA_PREFIX + name);
  const envelopes = RESPONSE_ENVELOPES.map((name) => SCHEMA_PREFIX + name);

  const all = dependenciesFirst(schemas, [...writable, ...envelopes], () => true);
  const sentToGoogle = new Set(dependenciesFirst(schemas, writable, (property) => !property.readOnly));

  const typeNames = all.map(typeName);
  const clashing = typeNames.filter((name, index) => typeNames.indexOf(name) !== index);
  if (clashing.length) throw new Error(`Schema names clash once shortened: ${clashing.join(", ")}`);

  const source = [
    `// Generated by scripts/generate-rest-schemas.ts from Ad Manager API discovery revision ${revision}. Do not edit.`,
    'import { z } from "zod";',
    "",
    "const int64Input = z.union([z.string().regex(/^-?\\d+$/), z.int()]);",
    "const timestampInput = z.iso.datetime({ offset: true });",
    "",
    ...all.flatMap((schemaName) => [
      responseSchema(schemaName, schemas[schemaName]),
      ...(sentToGoogle.has(schemaName) ? [inputSchema(schemaName, schemas[schemaName])] : []),
    ]),
  ].join("\n");

  await mkdir(path.dirname(OUTPUT), { recursive: true });
  await writeFile(OUTPUT, source);
  console.log(`Wrote ${all.length} response and ${sentToGoogle.size} input schemas from revision ${revision}`);
}

generate();
