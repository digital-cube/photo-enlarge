import type { Row } from "@jsudc/core";
import { useUdcAction, useUdcClient } from "@jsudc/react";
import { archivePhotos, PHOTO_FILES, removePhoto } from "@photo-enlarge/server/actions";
import { useQuery } from "@tanstack/react-query";
import { useFailureToast } from "../ui/useFailureToast.ts";

/** Red kolekcije `photos` (collections/photos/schema.json). */
export interface Photo {
  id: string;
  name: string;
  file_id: string;
  width: number;
  height: number;
  format: string;
  size_bytes: number;
}

export const toPhoto = (row: Row) => ({ ...row, id: row.__meta.id }) as unknown as Photo;

/** Adresa fajla u vola; ključ dodaje servis, pa radi i u `<img>` i kao link. */
export const fileUrl = (
  { instanceType, instanceId }: { instanceType: string; instanceId: string },
  fileId: string,
  { download = false } = {},
) => `/vola/files/${instanceType}/${instanceId}/${fileId}${download ? "?download=1" : ""}`;

export const photoUrl = (photo: Photo) => fileUrl(PHOTO_FILES, photo.file_id);

/** Umanjena slika, najviše 512 piksela po strani; vola je pravi pri prvom zahtevu. */
export const thumbUrl = (fileUrl: string) => `${fileUrl}/thumb/512?crop=fit`;

export function usePhoto(id: string) {
  const udc = useUdcClient();
  return useQuery({
    queryKey: ["photo", id],
    queryFn: async ({ signal }) => {
      const { row } = await udc.call("read", { collection: "photos", id }, { signal });
      return toPhoto(row);
    },
  });
}

/** Priprema ZIP sa poslednjim rezultatima; greške prikazuje traka sa akcijama. */
export const useArchivePhotos = () => useUdcAction(archivePhotos);

export function useRemovePhoto() {
  return useUdcAction(removePhoto, { invalidates: ["photos"], onError: useFailureToast() });
}
