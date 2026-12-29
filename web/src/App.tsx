import { useUrlSearchParams } from "@jsudc/react";
import { VolaUploadButton } from "@vol-a/react";
import { useState } from "react";
import { COMPARE_KEYS } from "./compare/state.ts";
import { PhotoList } from "./photos/PhotoList.tsx";
import { PhotoScreen, type Settings } from "./photos/PhotoScreen.tsx";
import { PHOTO_ACCEPT, useAddPhoto } from "./photos/useAddPhoto.ts";
import { useText } from "./text/index.ts";

/** Lista, ili ekran fotografije iz `?photo=<id>`. Fotografija može da se spusti bilo gde. */
export function App() {
  const { t } = useText();
  const [search, setSearch] = useUrlSearchParams();
  const [settings, setSettings] = useState<Settings>({ values: {}, presetId: null });
  const photoId = search.get("photo");

  const open = (id: string | null) =>
    setSearch((current) => {
      const next = new URLSearchParams(current);
      for (const key of COMPARE_KEYS) next.delete(key);
      if (id) next.set("photo", id);
      else next.delete("photo");
      return next;
    });
  const { uploads, options, drop } = useAddPhoto(open);

  return (
    <main className="app" onDragOver={(event) => event.preventDefault()} onDrop={drop}>
      <header className="app-header">
        <span className="app-name">photo-enlarge</span>
        <span className="hint">{t("DROP_PHOTO")}</span>
        <VolaUploadButton
          {...options}
          encryption="none"
          accept={PHOTO_ACCEPT}
          multiple={false}
          uploads={uploads}
        >
          {t("ADD_PHOTO")}
        </VolaUploadButton>
      </header>
      {photoId ? (
        <PhotoScreen
          key={photoId}
          id={photoId}
          settings={settings}
          onSettings={setSettings}
          onClose={() => open(null)}
        />
      ) : (
        <PhotoList onOpen={open} />
      )}
    </main>
  );
}
