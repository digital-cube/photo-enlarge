import { useUrlSearchParams } from "@jsudc/react";
import { type DragEvent, useCallback, useState } from "react";
import { BatchList } from "./batches/BatchList.tsx";
import { BatchScreen } from "./batches/BatchScreen.tsx";
import { RunScreen } from "./batches/RunScreen.tsx";
import { COMPARE_KEYS, ORIGINAL, withVersions } from "./compare/state.ts";
import type { Settings } from "./params/SettingsPanel.tsx";
import { AddButtons } from "./photos/AddButtons.tsx";
import { AddProgress } from "./photos/AddProgress.tsx";
import { PhotoList } from "./photos/PhotoList.tsx";
import { PhotoScreen } from "./photos/PhotoScreen.tsx";
import { droppedFiles } from "./photos/pickFiles.ts";
import { useAddPhotos } from "./photos/useAddPhotos.ts";
import { useText } from "./text/index.ts";
import { useFailureToast } from "./ui/useFailureToast.ts";

/**
 * Ekran bira adresa: `photo=<id>`, pa `group=<id>`, pa `view=groups` ili `view=run`, a inače je
 * lista. Fotografija otvorena iz grupe zadržava `group`, pa se zatvaranjem vraća na nju.
 * Fotografije mogu da se spuste bilo gde.
 */
export function App() {
  const { t } = useText();
  const [search, setSearch] = useUrlSearchParams();
  const [settings, setSettings] = useState<Settings>({ values: {}, presetId: null });
  const [selection, setSelection] = useState<string[]>([]);
  const onError = useFailureToast();

  /** Menja navedene ključeve adrese; `null` briše. */
  const go = useCallback(
    (change: Partial<Record<"photo" | "group" | "view", string | null>>, resultId?: string) =>
      setSearch((current) => {
        const next = new URLSearchParams(current);
        for (const key of COMPARE_KEYS) next.delete(key);
        for (const [key, value] of Object.entries(change)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return resultId ? withVersions(next, { left: ORIGINAL, right: resultId }) : next;
      }),
    [setSearch],
  );
  const show = useCallback(
    (view: "groups" | "run" | null) => go({ photo: null, group: null, view }),
    [go],
  );
  const enlarge = useCallback(() => show("run"), [show]);

  const upload = useAddPhotos((id) => go({ photo: id, group: null, view: null }));
  function drop(event: DragEvent) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    droppedFiles(event.dataTransfer).then(upload.addFiles, onError);
  }

  const photoId = search.get("photo");
  const groupId = search.get("group");
  // Izbor ne preživljava osvežavanje strane; bez njega nema šta da se pokrene.
  const view = search.get("view") === "run" && selection.length === 0 ? null : search.get("view");
  const inGroups = groupId !== null || view === "groups";

  return (
    <main className="app" onDragOver={(event) => event.preventDefault()} onDrop={drop}>
      <header className="app-header">
        <span className="app-name">photo-enlarge</span>
        <nav aria-label={t("NAVIGATION")}>
          <button
            type="button"
            className="nav-button"
            aria-current={!inGroups}
            onClick={() => show(null)}
          >
            {t("NAV_PHOTOS")}
          </button>
          <button
            type="button"
            className="nav-button"
            aria-current={inGroups}
            onClick={() => show("groups")}
          >
            {t("NAV_GROUPS")}
          </button>
        </nav>
        <span className="hint">{t("DROP_PHOTOS")}</span>
        <AddButtons onFiles={upload.addFiles} />
      </header>
      <AddProgress
        items={upload.items}
        onCancel={upload.cancel}
        onClose={upload.clear}
        onEnlarge={(ids) => {
          setSelection(ids);
          upload.clear();
          show("run");
        }}
      />
      {photoId ? (
        <PhotoScreen
          key={photoId}
          id={photoId}
          settings={settings}
          onSettings={setSettings}
          backLabel={t(groupId ? "BACK_BATCH" : "BACK")}
          onClose={() => go({ photo: null })}
        />
      ) : groupId ? (
        <BatchScreen
          key={groupId}
          id={groupId}
          onClose={() => show("groups")}
          onOpenPhoto={(id, job) => go({ photo: id }, job.result_file_id ? job.id : undefined)}
        />
      ) : view === "groups" ? (
        <BatchList onOpen={(id) => go({ group: id })} />
      ) : view === "run" ? (
        <RunScreen
          photoIds={selection}
          settings={settings}
          onSettings={setSettings}
          onClose={() => show(null)}
          onStarted={(id) => {
            go({ group: id, view: "groups" });
            setSelection([]);
          }}
        />
      ) : (
        <PhotoList
          selection={selection}
          onSelection={setSelection}
          onOpen={(id) => go({ photo: id })}
          onEnlarge={enlarge}
        />
      )}
    </main>
  );
}
