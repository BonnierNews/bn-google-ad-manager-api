const REST_REPLACEMENTS = new Map([
  ["OrderService", "rest.orders"],
  ["LineItemService", "rest.lineItems"],
  ["CreativeService", "rest.creatives"],
  ["PlacementService", "rest.placements"],
  ["CustomTargetingService", "rest.customTargetingKeys and rest.customTargetingValues"],
]);

const alreadyWarned = new Set<string>();

export function warnWhenRestReplaces(soapService: string) {
  const replacement = REST_REPLACEMENTS.get(soapService);
  if (!replacement || alreadyWarned.has(soapService)) return;

  alreadyWarned.add(soapService);
  process.emitWarning(
    `${soapService} over SOAP is removed in version 3 of this package, and Google stops serving it on 2028-03-01. Use ${replacement} instead.`,
    { type: "DeprecationWarning", code: "BN_GAM_SOAP" }
  );
}
