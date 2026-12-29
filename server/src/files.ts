import { createWriteStream, openAsBlob } from "node:fs";
import type { Readable } from "node:stream";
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

  async open(owner: FileOwner, fileId: string): Promise<Readable> {
    const response = await this.app.inject({ url: url(owner, fileId), payloadAsStream: true });
    const stream = response.stream();
    if (response.statusCode !== 200) {
      stream.resume();
      throw new Error(`vola: ${response.statusCode} pri preuzimanju ${fileId}`);
    }
    // `inject` ne javlja ruti da je čitalac odustao, pa bi fajl na disku ostao otvoren.
    stream.once("close", () => response.raw.res.destroy());
    return stream;
  }

  async download(owner: FileOwner, fileId: string, path: string, signal: AbortSignal) {
    await pipeline(await this.open(owner, fileId), createWriteStream(path), { signal });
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

  /** Briše sve fajlove jedne instance. */
  async removeAll(owner: FileOwner): Promise<void> {
    for (;;) {
      const response = await this.app.inject({ url: `${url(owner)}?limit=200` });
      if (response.statusCode !== 200) {
        throw new Error(`vola: ${response.statusCode} pri čitanju spiska fajlova`);
      }
      const files: { id: string }[] = response.json().files;
      if (files.length === 0) return;
      for (const file of files) await this.remove(owner, file.id);
    }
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
