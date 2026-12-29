import { Button, Progress } from "@jsudc/react/ui";
import { useText } from "../text/index.ts";
import { type AddItem, isPending } from "./useAddPhotos.ts";

interface Props {
  items: AddItem[];
  onCancel: () => void;
  onClose: () => void;
  /** Otvara pokretanje grupe sa upravo dodatim fotografijama. */
  onEnlarge: (photoIds: string[]) => void;
}

/** Napredak slanja po fajlu; kad se završi, ostaju samo fajlovi koji nisu dodati. */
export function AddProgress({ items, onCancel, onClose, onEnlarge }: Props) {
  const { t, label } = useText();
  if (items.length === 0) return null;
  const busy = items.some(isPending);
  const added = items.flatMap(({ photoId }) => photoId ?? []);
  const problems = items.filter((item) => item.status !== "done" && !isPending(item));
  const shown = busy ? items : problems;
  return (
    <section className="add-progress" aria-label={t("ADDING")}>
      <div className="add-summary">
        <strong role="status">
          {t(busy ? "ADDING_COUNT" : "ADDED_COUNT", { done: added.length, total: items.length })}
        </strong>
        {problems.length > 0 ? (
          <span className="problem">{t("NOT_ADDED", { n: problems.length })}</span>
        ) : null}
        <span className="spacer" />
        {!busy && added.length > 1 ? (
          <Button size="sm" variant="primary" onClick={() => onEnlarge(added)}>
            {t("ENLARGE_ADDED", { count: added.length })}
          </Button>
        ) : null}
        <Button size="sm" onClick={busy ? onCancel : onClose}>
          {t(busy ? "ADD_CANCEL" : "HIDE")}
        </Button>
      </div>
      {shown.length > 0 ? (
        <ul>
          {shown.map((item) => (
            <li key={item.id} data-status={item.status}>
              <span className="add-name" title={item.name}>
                {item.name}
              </span>
              {item.status === "sending" ? (
                <Progress aria-label={item.name} value={item.percent} />
              ) : (
                <span className={isPending(item) || item.status === "done" ? "hint" : "problem"}>
                  {[label("ADD", item.status), item.reason].filter(Boolean).join(": ")}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
