import { isUdcError } from "@jsudc/core";
import { useState } from "react";
import { useText } from "../text/index.ts";
import { ConfirmDialog } from "../ui/ConfirmDialog.tsx";
import { useRemovePhoto } from "./photos.ts";

interface Props {
  ids: string[];
  onClose: () => void;
  /** Šta je zaista obrisano; ostalo ostaje izabrano. */
  onRemoved: (ids: string[]) => void;
}

export function RemovePhotosDialog({ ids, onClose, onRemoved }: Props) {
  const { t } = useText();
  const remove = useRemovePhoto();
  const [busy, setBusy] = useState(false);

  async function removeAll() {
    setBusy(true);
    const gone: string[] = [];
    for (const id of ids) {
      try {
        await remove.mutateAsync({ id });
        gone.push(id);
      } catch (error) {
        // Već obrisana, npr. u drugom prozoru. Ostale greške javlja `useRemovePhoto`.
        if (isUdcError(error) && error.code === "not_found") gone.push(id);
      }
    }
    onRemoved(gone);
    onClose();
  }

  return (
    <ConfirmDialog
      title={t("PHOTOS_REMOVE_TITLE", { n: ids.length })}
      body={t("PHOTOS_REMOVE_BODY")}
      action={t("PHOTOS_REMOVE")}
      busy={busy}
      onClose={onClose}
      onConfirm={() => void removeAll()}
    />
  );
}
