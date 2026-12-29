import { Button } from "@jsudc/react/ui";
import { FolderPlus, ImagePlus } from "lucide-react";
import { type ChangeEvent, useRef } from "react";
import { useText } from "../text/index.ts";
import { PHOTO_ACCEPT } from "./pickFiles.ts";

const FOLDERS = "webkitdirectory" in HTMLInputElement.prototype;

export function AddButtons({ onFiles }: { onFiles: (files: File[]) => void }) {
  const { t } = useText();
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);

  function picked({ currentTarget }: ChangeEvent<HTMLInputElement>) {
    if (currentTarget.files?.length) onFiles([...currentTarget.files]);
    currentTarget.value = ""; // da isti izbor može da se ponovi
  }

  return (
    <div className="add-buttons">
      <input
        ref={files}
        type="file"
        hidden
        multiple
        accept={PHOTO_ACCEPT}
        aria-label={t("ADD_PHOTOS")}
        onChange={picked}
      />
      <Button variant="primary" onClick={() => files.current?.click()}>
        <ImagePlus size={16} /> {t("ADD_PHOTOS")}
      </Button>
      {FOLDERS ? (
        <>
          <input
            ref={folder}
            type="file"
            hidden
            webkitdirectory=""
            aria-label={t("ADD_FOLDER")}
            onChange={picked}
          />
          <Button onClick={() => folder.current?.click()}>
            <FolderPlus size={16} /> {t("ADD_FOLDER")}
          </Button>
        </>
      ) : null}
    </div>
  );
}
