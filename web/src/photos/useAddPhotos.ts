import { isUdcError } from "@jsudc/core";
import { useUdcAction } from "@jsudc/react";
import { useToast } from "@jsudc/react/ui";
import { addPhoto, PHOTO_FILES } from "@photo-enlarge/server/actions";
import { MemoryFingerprintStore } from "@vol-a/client";
import { useVola } from "@vol-a/react";
import { useEffect, useRef, useState } from "react";
import { useText } from "../text/index.ts";
import { isHidden, isPhoto } from "./pickFiles.ts";

export interface AddItem {
  id: number;
  name: string;
  status: "waiting" | "sending" | "done" | "skipped" | "failed" | "canceled";
  percent: number;
  /** Zašto je preskočen ili nije uspeo. */
  reason: string | null;
  photoId: string | null;
}

export const isPending = ({ status }: AddItem) => status === "waiting" || status === "sending";

/** Pregledač drži najviše šest veza ka servisu, a treba ih i za sve ostalo na strani. */
const PARALLEL = 3;
/** Napredak se vidi po delovima ove veličine. */
const CHUNK_BYTES = 1024 * 1024;

let lastId = 0;

/**
 * Slanje fotografija: fajl ide u vola, pa se upisuje u `photos`. Neispravan fajl se preskače, a
 * ostali nastavljaju. `onSingle` se zove kad je dodat samo jedan fajl.
 */
export function useAddPhotos(onSingle: (photoId: string) => void) {
  const { t } = useText();
  const { toast } = useToast();
  const vola = useVola();
  const add = useUdcAction(addPhoto, { invalidates: ["photos"] });
  const [items, setItems] = useState<AddItem[]>([]);
  const queue = useRef<{ id: number; file: File; single: boolean }[]>([]);
  const sending = useRef(0);
  const stop = useRef(new AbortController());

  const patch = (id: number, change: Partial<AddItem>) =>
    setItems((list) => list.map((item) => (item.id === id ? { ...item, ...change } : item)));

  async function send({ id, file, single }: (typeof queue.current)[number]) {
    const { signal } = stop.current;
    patch(id, { status: "sending" });
    try {
      const { fileId } = await vola.uploads.resumable(
        PHOTO_FILES.instanceType,
        PHOTO_FILES.instanceId,
        file,
        {
          filename: file.name,
          contentType: file.type,
          encryption: "none",
          chunkSize: CHUNK_BYTES,
          // Zasebno za svaki fajl: isti fajl iz dva foldera bi inače bio jedno slanje.
          store: new MemoryFingerprintStore(),
          signal,
          onProgress: ({ uploaded, total }) =>
            patch(id, { percent: total ? Math.floor((100 * uploaded) / total) : 100 }),
        },
      );
      const { id: photoId } = await add.mutateAsync({ file_id: fileId });
      patch(id, { status: "done", percent: 100, photoId });
      if (single) onSingle(photoId);
    } catch (error) {
      if (signal.aborted) patch(id, { status: "canceled" });
      else if (isUdcError(error) && error.code === "validation_error") {
        patch(id, { status: "skipped", reason: t("PHOTO_UNREADABLE") });
      } else {
        const reason = error instanceof Error ? error.message : String(error);
        patch(id, { status: "failed", reason });
      }
    }
  }

  function pump() {
    while (sending.current < PARALLEL) {
      const next = queue.current.shift();
      if (!next) return;
      sending.current++;
      void send(next).finally(() => {
        sending.current--;
        pump();
      });
    }
  }

  function addFiles(picked: File[]) {
    const files = picked.filter((file) => !isHidden(file));
    if (files.length === 0) {
      toast({ variant: "danger", title: t("NO_FILES") });
      return;
    }
    const added = files.map((file) => {
      const ok = isPhoto(file);
      const id = ++lastId;
      if (ok) queue.current.push({ id, file, single: files.length === 1 });
      return {
        id,
        name: file.name,
        status: ok ? "waiting" : "skipped",
        percent: 0,
        reason: ok ? null : t("PHOTO_TYPE"),
        photoId: null,
      } satisfies AddItem;
    });
    // Završen spisak se zamenjuje; dok slanje traje, novi fajlovi idu na kraj.
    setItems((list) => (list.some(isPending) ? [...list, ...added] : added));
    pump();
  }

  function cancel() {
    const waiting = new Set(queue.current.splice(0).map(({ id }) => id));
    setItems((list) =>
      list.map((item) => (waiting.has(item.id) ? { ...item, status: "canceled" } : item)),
    );
    stop.current.abort();
    stop.current = new AbortController();
  }

  // Poslato ostaje, ali fajlovi koji čekaju postoje samo na ovoj strani.
  const busy = items.some(isPending);
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  return { items, busy, addFiles, cancel, clear: () => setItems([]) };
}
