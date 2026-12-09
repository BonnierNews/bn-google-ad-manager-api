import { BearerSecurity, Client, createClientAsync } from "soap"
import { AccessReport, accessTo } from "./access";
import { createRestResources } from "./rest/resources";
import { send } from "./rest/transport";
import { warnWhenRestReplaces } from "./soap-deprecation";
import { promiseFromCallback } from "./utils";

export type GAMClientConfig = {
  networkCode: string;
  apiVersion?: string | undefined;
  accessToken: string;
  applicationName?: string | undefined;
}

export type DFPOptions = GAMClientConfig;

const DEFAULT_APPLICATION_NAME = "content-api";
const FINAL_SOAP_VERSION = "v202608";

interface DFPClient extends Client {
  setToken(token: string): void;
}

class GAMClient {
  private apiVersion: GAMClientConfig["apiVersion"] = undefined;
  private networkCode: GAMClientConfig["networkCode"] = "";
  private accessToken: GAMClientConfig["accessToken"] = ""
  private applicationName: GAMClientConfig["applicationName"];

  private readonly restCredentials = () => {
    if (!this.networkCode) throw new Error("Client not authorized");
    return { networkCode: this.networkCode, accessToken: this.accessToken };
  };

  public readonly rest = createRestResources(this.restCredentials);

  public async authorize({ networkCode, apiVersion, accessToken, applicationName = DEFAULT_APPLICATION_NAME }: GAMClientConfig) {
    // TODO: check array of supported versions
    if (apiVersion && !apiVersion.match(/v\d+/)) throw "Api Version not supported"

    this.networkCode = networkCode;
    this.apiVersion = apiVersion || FINAL_SOAP_VERSION;
    this.accessToken = accessToken;
    this.applicationName = applicationName;
  }

  public async checkAccess(): Promise<AccessReport> {
    const [rest, soap] = await Promise.all([
      accessTo(async () => {
        const { networkCode, accessToken } = this.restCredentials();
        return send(accessToken, { method: "GET", path: `networks/${networkCode}` });
      }),
      accessTo(async () => {
        const networkService = await this.getService("NetworkService");
        const network = await networkService.getCurrentNetwork();
        if (network instanceof Error) throw network;
      }),
    ]);

    return { rest, soap };
  }

  /** @deprecated Removed in version 3, and Google stops serving SOAP v202608 on 2028-03-01; use `rest`. */
  public async getService(serviceName: string, token?: string) {
    if (!this.networkCode) throw "Client not authorized"
    warnWhenRestReplaces(serviceName);

    const client = await createClientAsync(`https://ads.google.com/apis/ads/publisher/${this.apiVersion}/${serviceName}?wsdl`)

    client.addSoapHeader(this.getSoapHeaders());

    client.setSecurity(new BearerSecurity(token ?? this.accessToken));

    return new Proxy(client, {
      get: (target, propertyKey) => {
        const method = propertyKey.toString();

        if (target.hasOwnProperty(method) && !['setToken'].includes(method)) {
          return async function run(dto: any = {}) {
            let res;

            if (client[method + "Async"]) {
              res = await client[method + "Async"](dto);
            } else {
              res = await promiseFromCallback((cb) => client[method](dto, cb));
            }

            return Array.isArray(res) ? !res[0] ? new Error("Got no rval from GAM API, check if values sent are correct") : res[0].rval : res.rval;
          };
        } else {
          return target[method];
        }
      }
    }) as DFPClient;
  }

  private getSoapHeaders() {
    return {
      RequestHeader: {
        attributes: {
          'soapenv:actor': "http://schemas.xmlsoap.org/soap/actor/next",
          'soapenv:mustUnderstand': 0,
          'xsi:type': "ns1:SoapRequestHeader",
          'xmlns:ns1': "https://www.google.com/apis/ads/publisher/" + this.apiVersion,
          'xmlns:xsi': "http://www.w3.org/2001/XMLSchema-instance",
          'xmlns:soapenv': "http://schemas.xmlsoap.org/soap/envelope/"
        },
        'ns1:networkCode': this.networkCode,
        'ns1:applicationName': this.applicationName
      }
    };
  }

}

export {
  GAMClient, DFPClient
}