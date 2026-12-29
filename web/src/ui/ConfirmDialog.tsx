import { Button, Dialog, DialogContent, DialogFooter } from "@jsudc/react/ui";
import { useText } from "../text/index.ts";

interface Props {
  title: string;
  body: string;
  /** Natpis dugmeta koje briše. */
  action: string;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/** Pitanje pre brisanja. Prikazan je dok god je u stablu. */
export function ConfirmDialog({ title, body, action, busy, onConfirm, onClose }: Props) {
  const { t } = useText();
  return (
    <Dialog open onOpenChange={(open) => open || onClose()}>
      <DialogContent role="alertdialog" title={title} description={body}>
        <DialogFooter>
          <Button onClick={onClose}>{t("CLOSE")}</Button>
          <Button variant="danger" disabled={busy} onClick={onConfirm}>
            {action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
