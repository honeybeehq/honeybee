import { createServer } from "node:http";

export class ClaudeCallback {
  private readonly server = createServer({ maxHeaderSize: 8192, headersTimeout: 5000, requestTimeout: 10000 });
  private uri = "";
  private consumed = false;

  async listen(state: string, finish: (code: string | null) => void): Promise<string> {
    const server = this.server;
    server.maxConnections = 8;
    server.on("request", (request, response) => {
      const reply = (status: number, text: string) => {
        response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'", Connection: "close" });
        response.end(text);
      };
      if (this.consumed || !this.uri || request.method !== "GET" || request.headers.host !== new URL(this.uri).host || !request.url?.startsWith("/callback?")) return reply(404, "Not found");
      const query = new URL(request.url, this.uri).searchParams;
      const denied = query.has("error");
      const code = query.get("code");
      if (query.getAll("state").length !== 1 || query.get("state") !== state || (denied ? query.has("code") : query.getAll("code").length !== 1 || !code || code.length > 4096 || /\s/.test(code))) {
        return reply(400, "Invalid sign-in response. Return to the app and try again.");
      }
      this.consumed = true;
      reply(200, denied ? "Sign-in cancelled. You can close this tab." : "Approval received. Return to the app to finish signing in.");
      server.close();
      finish(denied ? null : code);
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.once("close", () => reject(new Error("Sign-in closed.")));
      server.listen(0, "127.0.0.1", () => {
        server.off("error", reject);
        const address = server.address();
        if (!address || typeof address === "string" || this.consumed) {
          this.close();
          reject(new Error("Could not listen for the browser."));
          return;
        }
        this.uri = `http://localhost:${address.port}/callback`;
        resolve();
      });
    });
    return this.uri;
  }

  close(): void {
    this.consumed = true;
    this.server.close();
    this.server.closeAllConnections();
  }
}
