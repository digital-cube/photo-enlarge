import "@jsudc/react/styles.css";
import "@vol-a/react/styles.css";
import "./app.css";
import { UdcClient } from "@jsudc/core/client";
import { createRendererRegistry, createUdcQueryClient, UdcProvider } from "@jsudc/react";
import { cardsRenderer } from "@jsudc/react/cards";
import { tableRenderer } from "@jsudc/react/table";
import { VolaClient } from "@vol-a/client";
import { VolaProvider } from "@vol-a/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { withSelectAll } from "./photos/withSelectAll.tsx";
import { messages } from "./text/index.ts";

const vola = new VolaClient({ baseUrl: "/vola" });
const udc = new UdcClient({ httpUrl: "" });
const queryClient = createUdcQueryClient();
/** Dok je tok promena prekinut, liste se osvežavaju ovako često. */
const changes = { fallbackPollMs: 3000 };
const renderers = createRendererRegistry(
  withSelectAll(cardsRenderer),
  withSelectAll(tableRenderer),
);

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    {/* VolaProvider donosi i18n, TanStack Query, tooltip-e i toast-ove, ali njegov UDC klijent
        gleda u vola kolekcije; UdcProvider ispod ga usmerava na naše. */}
    <VolaProvider client={vola} queryClient={queryClient} locale="sr" messages={messages}>
      <UdcProvider client={udc} renderers={renderers} changes={changes}>
        <App />
      </UdcProvider>
    </VolaProvider>
  </StrictMode>,
);
