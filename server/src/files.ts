import { createWriteStream, openAsBlob } from "node:fs";
import { pipeline } from "node:stream/promises";
import type { FastifyInstance } from "fastify";

export interface FileOwner {
  instanceType: string;
  instanceId: string;
}

/**
 * vola iz samog servisa, preko istih ruta koje koristi pregledač. Sadržaj ide kao tok, jer
 * uvećana fotografija ume da ima stotine megabajta.
 */
export class Files {
  private readonly app: FastifyInstance;

  constructor(app: FastifyInstance) {
    this.app = app;
  }

  async download(owner: FileOwner, fileId: string, path: string, signal: AbortSignal) {
    const response = await this.app.inject({ url: url(owner, fileId), payloadAsStream: true });
    if (response.statusCode !== 200) {
      response.stream().resume();
      throw new Error(`vola: ${response.statusCode} pri preuzimanju ${fileId}`);
    }
    await pipeline(response.stream(), createWriteStream(path), { signal });
  }

  /** Vraća ID novog fajla. */
  async upload(owner: FileOwner, path: string, name: string): Promise<string> {
    const form = new FormData();
    form.set("file", await openAsBlob(path), name);
    form.set("encryption", "none");
    const response = await this.app.inject({ method: "POST", url: url(owner), payload: form });
    if (response.statusCode !== 201) {
      throw new Error(`vola: ${response.statusCode} pri čuvanju ${name}: ${response.body}`);
    }
    return response.json().id;
  }

  async remove(owner: FileOwner, fileId: string): Promise<void> {
    const response = await this.app.inject({
      method: "DELETE",
      url: `${url(owner, fileId)}/purge`,
    });
    if (response.statusCode >= 400 && response.statusCode !== 404) {
      throw new Error(`vola: ${response.statusCode} pri brisanju ${fileId}`);
    }
  }
}

function url({ instanceType, instanceId }: FileOwner, fileId?: string): string {
  return `/vola/files/${instanceType}/${instanceId}${fileId ? `/${fileId}` : ""}`;
}
