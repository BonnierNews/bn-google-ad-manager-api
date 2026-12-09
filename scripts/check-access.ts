import { GoogleAuth } from "google-auth-library";
import { GAMClient } from "../src";

async function accessToken(scopes: string[]) {
  if (process.env.GAM_ACCESS_TOKEN) return process.env.GAM_ACCESS_TOKEN;

  const token = await new GoogleAuth({ scopes }).getAccessToken();
  if (!token) throw new Error("Google returned no access token for the application default credentials");
  return token;
}

async function checkAccess() {
  const networkCode = process.env.GAM_NETWORK_CODE;
  if (!networkCode) throw new Error("Set GAM_NETWORK_CODE to the network to check");

  const scopeNames = process.argv.slice(2);
  const scopes = (scopeNames.length ? scopeNames : ["admanager", "dfp"]).map(
    (scope) => `https://www.googleapis.com/auth/${scope}`
  );

  const client = new GAMClient();
  await client.authorize({
    networkCode,
    accessToken: await accessToken(scopes),
    apiVersion: process.env.GAM_API_VERSION,
  });

  console.log(process.env.GAM_ACCESS_TOKEN ? "Token from GAM_ACCESS_TOKEN" : `Token with scopes ${scopes.join(", ")}`);
  console.log(await client.checkAccess());
}

checkAccess();
