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

const vola = new VolaClient({ baseUrl: "/vola" });
const udc = new UdcClient({ httpUrl: "" });
const queryClient = createUdcQueryClient();
// Nazivi polja su u collections/<ime>/schema.json (`label`).
const messages = { COLLECTIONS: { PHOTOS: { en: "Photos", sr: "Fotografije" } } };
const renderers = createRendererRegistry(cardsRenderer, tableRenderer);

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    {/* VolaProvider donosi i18n, TanStack Query, tooltip-e i toast-ove, ali njegov UDC klijent
        gleda u vola kolekcije; UdcProvider ispod ga usmerava na naše. */}
    <VolaProvider client={vola} queryClient={queryClient} locale="sr" messages={messages}>
      <UdcProvider client={udc} renderers={renderers} changes>
        <App udc={udc} />
      </UdcProvider>
    </VolaProvider>
  </StrictMode>,
);
