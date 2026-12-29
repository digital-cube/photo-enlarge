import { type BulkActionHandlers, UdcDataView } from "@jsudc/react";
import { useMemo, useState } from "react";
import { type Photo, toPhoto } from "./photos.ts";
import { RemovePhotoDialog } from "./RemovePhotoDialog.tsx";

/** Kartice, pretraga i meni „Obriši" dolaze iz collections/photos/view.yaml. */
export function PhotoList({ onOpen }: { onOpen: (id: string) => void }) {
  const [removing, setRemoving] = useState<Photo | null>(null);
  const actions = useMemo<BulkActionHandlers>(
    () => ({ remove: ({ row }) => row && setRemoving(toPhoto(row)) }),
    [],
  );
  return (
    <>
      <UdcDataView
        collection="photos"
        chrome={{ preset: "embedded", tabs: true }}
        actions={actions}
        onRowActivate={(row) => onOpen(row.__meta.id)}
      />
      {removing ? <RemovePhotoDialog photo={removing} onClose={() => setRemoving(null)} /> : null}
    </>
  );
}
