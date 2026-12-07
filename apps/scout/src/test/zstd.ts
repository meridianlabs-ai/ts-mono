import { http, passthrough } from "msw";
import { ZstdCodec } from "zstd-codec";

import { server } from "./setup-msw";

/**
 * Initialize a zstd compressor for building `.json.zst` test fixtures
 * (fzstd, used by production code, is decompress-only). Call from
 * `beforeAll`.
 */
export const setupZstdCompress = async (): Promise<
  (data: unknown) => ArrayBuffer
> => {
  // zstd-codec loads WASM via a data URL that MSW intercepts. Passthrough
  // prevents MSW from erroring on this unhandled request.
  server.use(http.get(/octet-stream;base64,/, () => passthrough()));

  return new Promise((resolve) => {
    ZstdCodec.run((zstd) => {
      const simple = new zstd.Simple();
      resolve((data: unknown) => {
        const bytes = simple.compress(
          new TextEncoder().encode(JSON.stringify(data))
        );
        const out = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(out).set(bytes);
        return out;
      });
    });
  });
};
