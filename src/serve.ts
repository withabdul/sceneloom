import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import type { ReadableStream as NodeStream } from "node:stream/web";

export interface LocalServer {
  port: number;
  stop(): Promise<void>;
}

export const serveLocal = (port: number, handle: (request: Request) => Promise<Response>): Promise<LocalServer> =>
  new Promise((resolve, reject) => {
    const server = createServer(async (incoming, outgoing) => {
      try {
        const response = await handle(new Request(`http://${incoming.headers.host ?? "localhost"}${incoming.url ?? "/"}`, { method: incoming.method }));
        outgoing.writeHead(response.status, Object.fromEntries(response.headers));
        if (!response.body) return void outgoing.end();
        const body = Readable.fromWeb(response.body as unknown as NodeStream);
        body.on("error", () => outgoing.destroy());
        outgoing.on("close", () => body.destroy());
        body.pipe(outgoing);
      } catch {
        if (!outgoing.headersSent) outgoing.writeHead(500);
        outgoing.end();
      }
    });
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () =>
      resolve({
        port: (server.address() as AddressInfo).port,
        stop: () => new Promise((done) => {
          server.close(() => done());
          server.closeAllConnections();
        }),
      }));
  });
