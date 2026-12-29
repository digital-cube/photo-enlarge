import { useUdcAction } from "@jsudc/react";
import { fileMatchesAccept, useToast } from "@jsudc/react/ui";
import { addPhoto, PHOTO_FILES, PHOTO_FORMATS } from "@photo-enlarge/server/actions";
import { useVolaUpload, type VolaUploadOptions } from "@vol-a/react";
import type { DragEvent } from "react";
import { type Term, useText } from "../text/index.ts";

export const PHOTO_ACCEPT = PHOTO_FORMATS.map((format) => `image/${format}`).join(",");

/** Fajl ide u vola, pa se upisuje u `photos`; dugme i prevlačenje dele isti spisak slanja. */
export function useAddPhoto(onAdded: (photoId: string) => void) {
  const { t } = useText();
  const { toast } = useToast();
  const uploads = useVolaUpload();
  const add = useUdcAction(addPhoto, { invalidates: ["photos"] });

  const refuse = (description: string) =>
    toast({ variant: "danger", title: t("PHOTO_NOT_ADDED"), description });

  const options: VolaUploadOptions = {
    ...PHOTO_FILES,
    encryption: "none",
    onUploaded: async ({ fileId, item }) => {
      try {
        const { id } = await add.mutateAsync({ file_id: fileId });
        onAdded(id);
      } catch (error) {
        refuse(error instanceof Error ? error.message : String(error));
      } finally {
        uploads.remove(item.id);
      }
    },
  };

  function drop(event: DragEvent) {
    const [file, ...rest] = event.dataTransfer.files;
    if (!file) return;
    event.preventDefault();
    const reason: Term | null = rest.length
      ? "PHOTO_ONE"
      : fileMatchesAccept(file, PHOTO_ACCEPT)
        ? null
        : "PHOTO_TYPE";
    if (reason) refuse(t(reason));
    else void uploads.upload(file, options);
  }

  return { uploads, options, drop };
}
