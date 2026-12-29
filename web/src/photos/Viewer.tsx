import { Segmented } from "@jsudc/react/ui";
import { useState } from "react";
import { type Job, resultUrl } from "../jobs/jobs.ts";
import { useText } from "../text/index.ts";
import { type Photo, photoUrl } from "./photos.ts";

interface Props {
  photo: Photo;
  /** Rezultat koji je izabran za prikaz, ako ga ima. */
  result: Job | null;
  showResult: boolean;
  onShowResult: (show: boolean) => void;
}

export function Viewer({ photo, result, showResult, onShowResult }: Props) {
  const { t } = useText();
  const resultSource = result && resultUrl(result);
  const source = (showResult && resultSource) || photoUrl(photo);
  return (
    <div className="viewer">
      {resultSource ? (
        <Segmented
          aria-label={t("SHOWN_IMAGE")}
          value={showResult ? "result" : "original"}
          onChange={(value) => onShowResult(value === "result")}
          options={[
            { value: "original", label: t("ORIGINAL") },
            { value: "result", label: t("RESULT") },
          ]}
        />
      ) : null}
      <Picture key={source} source={source} name={photo.name} />
    </div>
  );
}

function Picture({ source, name }: { source: string; name: string }) {
  const { t } = useText();
  const [failed, setFailed] = useState(false);
  return failed ? (
    <p className="problem">{t("IMAGE_FAILED")}</p>
  ) : (
    <img src={source} alt={name} onError={() => setFailed(true)} />
  );
}
