import { useText } from "../text/index.ts";
import { ConfirmDialog } from "../ui/ConfirmDialog.tsx";
import { type Photo, useRemovePhoto } from "./photos.ts";

interface Props {
  photo: Photo;
  onClose: () => void;
  onRemoved?: () => void;
}

export function RemovePhotoDialog({ photo, onClose, onRemoved }: Props) {
  const { t } = useText();
  const remove = useRemovePhoto();
  return (
    <ConfirmDialog
      title={t("PHOTO_REMOVE_TITLE", { name: photo.name })}
      body={t("PHOTO_REMOVE_BODY")}
      action={t("PHOTO_REMOVE")}
      busy={remove.isPending}
      onClose={onClose}
      onConfirm={() =>
        remove.mutate(
          { id: photo.id },
          {
            onSuccess: () => {
              onClose();
              onRemoved?.();
            },
          },
        )
      }
    />
  );
}
