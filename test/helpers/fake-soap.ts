import { mock } from "node:test";
import * as soap from "soap";

export const enablefakeSoap = (methods: Record<string, unknown> = {}) => {
  mock.method(soap, "createClientAsync", () => {
    return Promise.resolve({
      addSoapHeader: () => { },
      setSecurity: () => { },
      ...methods,
    });
  });
};