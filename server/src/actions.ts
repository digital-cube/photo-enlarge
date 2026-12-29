import { defineHostAction } from "@jsudc/core";
import { z } from "zod";

// Deli se sa web aplikacijom: ovde sme samo ono što radi i u pregledaču.

/** Sve fotografije su u jednoj vola instanci; `photos.thumb_url` u bazi koristi istu putanju. */
export const PHOTO_FILES = {
  instanceType: "photos",
  instanceId: "00000000-0000-4000-8000-000000000001",
} as const;

/** Upisuje već poslat vola fajl u kolekciju `photos`; dimenzije i format čita iz same slike. */
export const addPhoto = defineHostAction({
  name: "photos.add",
  request: z.object({ file_id: z.uuid() }),
  response: z.object({ id: z.string() }),
});
