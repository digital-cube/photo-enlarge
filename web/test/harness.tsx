import { UdcClient } from "@jsudc/core/client";
import {
  createRendererRegistry,
  createUdcQueryClient,
  UdcI18nProvider,
  UdcProvider,
} from "@jsudc/react";
import { cardsRenderer } from "@jsudc/react/cards";
import { Toaster, TooltipProvider } from "@jsudc/react/ui";
import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import type { Job } from "../src/jobs/jobs.ts";
import type { Param, Schema } from "../src/params/schema.ts";
import type { Photo } from "../src/photos/photos.ts";
import { withSelectAll } from "../src/photos/withSelectAll.tsx";
import { messages } from "../src/text/index.ts";

const renderers = createRendererRegistry(withSelectAll(cardsRenderer));

/** Komponenta sa svime što ima u aplikaciji, osim servera; `fetch` glumi odgovore. */
export function renderApp(ui: ReactNode, fetch: typeof globalThis.fetch = offline) {
  const client = new UdcClient({ httpUrl: "http://test", fetch });
  const queryClient = createUdcQueryClient();
  return render(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>
        <UdcI18nProvider locale="sr" messages={messages}>
          <UdcProvider client={client} renderers={renderers}>
            <TooltipProvider>
              <Toaster>{children}</Toaster>
            </TooltipProvider>
          </UdcProvider>
        </UdcI18nProvider>
      </QueryClientProvider>
    ),
  });
}

const offline: typeof globalThis.fetch = async () => {
  throw new Error("test ne očekuje zahtev");
};

const param = (rest: Partial<Param> & Pick<Param, "name" | "type" | "default">): Param => ({
  title: rest.name,
  description: `Opis: ${rest.name}`,
  advanced: false,
  ...rest,
});

/** Isti oblik kao `enlarge describe`. */
export const schema: Schema = {
  models: [
    { id: "general", title: "Opšti, brz", description: "Mali model.", installed: true },
    { id: "swinir", title: "Transformer", description: "Veliki model.", installed: false },
  ],
  params: [
    param({
      name: "model",
      type: "enum",
      title: "Model",
      default: "general",
      options: [
        { value: "general", title: "Opšti, brz" },
        { value: "swinir", title: "Transformer" },
      ],
    }),
    param({
      name: "scale",
      type: "number",
      title: "Uvećanje",
      default: 4,
      minimum: 1,
      maximum: 8,
      step: 0.01,
    }),
    param({
      name: "denoise",
      type: "number",
      title: "Uklanjanje šuma",
      default: 0.5,
      minimum: 0,
      maximum: 1,
      step: 0.05,
      appliesTo: { param: "model", values: ["general"] },
    }),
    param({
      name: "tile",
      type: "integer",
      title: "Veličina pločice",
      default: 256,
      minimum: 64,
      maximum: 1024,
      step: 8,
      advanced: true,
    }),
  ],
};

export const job = (rest: Partial<Job>): Job => ({
  id: "job-1",
  photo_id: "photo-1",
  status: "queued",
  progress: 0,
  phase: null,
  params: { model: "general", scale: 2, denoise: 0.5, tile: 256 },
  queued_at: "2026-12-29T18:00:00Z",
  started_at: null,
  duration_seconds: null,
  error: null,
  result_file_id: null,
  result_width: null,
  result_height: null,
  result_size_bytes: null,
  ...rest,
});

export const photo = (id: string, name: string): Photo => ({
  id,
  name,
  file_id: `fajl-${id}`,
  width: 100,
  height: 80,
  format: "png",
  size_bytes: 1000,
});
