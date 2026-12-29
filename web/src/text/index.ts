import { type Message, type Messages, useI18n } from "@jsudc/react";
import { sr } from "./sr.ts";

/** Isti ključevi kao u `sr`; prevodilac tipova javlja šta u novom jeziku nedostaje. */
export type Catalog = {
  [Section in keyof typeof sr]: { [Term in keyof (typeof sr)[Section]]: Message };
};
export type Term = keyof typeof sr.WEB;

/** Novi jezik: fajl pored `sr.ts` i jedan red ovde. */
const catalogs: Record<string, Catalog> = { sr };

export const messages: Messages = {};
for (const [locale, catalog] of Object.entries(catalogs)) {
  for (const [section, terms] of Object.entries(catalog)) {
    messages[section] ??= {};
    for (const [term, message] of Object.entries(terms)) {
      messages[section][term] = { ...messages[section][term], [locale]: message };
    }
  }
}

/** Tekst iz kataloga, na jeziku interfejsa. */
export function useText() {
  const { t, tMaybe, intlLocale } = useI18n();
  return {
    t: (term: Term, vars?: Record<string, string | number>) => t("WEB", term, vars),
    /** Za ključ koji se sastavlja iz podatka (stanje, faza); nepoznat podatak ostaje kakav jeste. */
    label: (prefix: "STATUS" | "PHASE" | "ADD" | "BATCH", value: string) =>
      tMaybe("WEB", `${prefix}_${value}`) ?? value,
    number: (value: number) =>
      new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 3 }).format(value),
    intlLocale,
  };
}
