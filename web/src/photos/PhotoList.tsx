import { type BulkActionHandlers, UdcDataView } from "@jsudc/react";
import { useToast } from "@jsudc/react/ui";
import { useMemo, useState } from "react";
import { useText } from "../text/index.ts";
import { startDownload } from "../ui/startDownload.ts";
import { type Photo, toPhoto, useArchivePhotos } from "./photos.ts";
import { RemovePhotoDialog } from "./RemovePhotoDialog.tsx";
import { RemovePhotosDialog } from "./RemovePhotosDialog.tsx";

interface Props {
  selection: string[];
  onSelection: (ids: string[]) => void;
  onOpen: (id: string) => void;
  onEnlarge: () => void;
}

/** Kartice, pretraga, meni i traka sa akcijama dolaze iz collections/photos/view.yaml. */
export function PhotoList({ selection, onSelection, onOpen, onEnlarge }: Props) {
  const { t } = useText();
  const { toast } = useToast();
  const [removing, setRemoving] = useState<Photo | string[] | null>(null);
  const { mutateAsync: archive } = useArchivePhotos();
  const actions = useMemo<BulkActionHandlers>(
    () => ({
      enlarge: onEnlarge,
      download: async ({ ids = [] }) => {
        const { url, files, missing } = await archive({ photo_ids: ids });
        if (url) startDownload(url);
        if (missing > 0) {
          toast({
            variant: url ? "info" : "danger",
            title: url ? t("ZIP_STARTED", { n: files }) : t("ZIP_EMPTY"),
            ...(url ? { description: t("ZIP_MISSING", { n: missing }) } : {}),
          });
        }
      },
      remove: ({ row, ids = [] }) => setRemoving(row ? toPhoto(row) : ids),
    }),
    [onEnlarge, archive, toast, t],
  );
  return (
    <>
      <UdcDataView
        collection="photos"
        chrome={{ preset: "embedded", tabs: true }}
        actions={actions}
        selection={selection}
        onSelectionChange={onSelection}
        selectionLabels={{ row: (row) => t("SELECT_PHOTO", { name: String(row.name) }) }}
        onRowActivate={(row) => onOpen(row.__meta.id)}
      />
      {Array.isArray(removing) ? (
        <RemovePhotosDialog
          ids={removing}
          onClose={() => setRemoving(null)}
          onRemoved={(gone) => onSelection(selection.filter((id) => !gone.includes(id)))}
        />
      ) : removing ? (
        <RemovePhotoDialog
          photo={removing}
          onClose={() => setRemoving(null)}
          onRemoved={() => onSelection(selection.filter((id) => id !== removing.id))}
        />
      ) : null}
    </>
  );
}
