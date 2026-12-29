import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  Input,
  Label,
} from "@jsudc/react/ui";
import { type FormEvent, useId, useState } from "react";
import { useText } from "../text/index.ts";

interface Props {
  title: string;
  initial?: string;
  action: (name: string) => string;
  /** Napomena uz upisan naziv; `blocked` sprečava čuvanje. */
  note?: (name: string) => { text: string; blocked: boolean } | null;
  busy: boolean;
  onSubmit: (name: string) => void;
  onClose: () => void;
}

export function NameDialog({ title, initial = "", action, note, busy, onSubmit, onClose }: Props) {
  const { t } = useText();
  const id = useId();
  const [text, setText] = useState(initial);
  const name = text.trim();
  const remark = name ? note?.(name) : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit(name);
  }

  return (
    <Dialog open onOpenChange={(open) => open || onClose()}>
      <DialogContent title={title}>
        <form onSubmit={submit}>
          <DialogBody className="name-form">
            <Label htmlFor={id}>{t("PRESET_NAME")}</Label>
            <Input id={id} autoFocus value={text} onChange={(e) => setText(e.target.value)} />
            <p className={remark?.blocked ? "problem" : "hint"} role="status">
              {remark?.text}
            </p>
          </DialogBody>
          <DialogFooter>
            <Button onClick={onClose}>{t("CLOSE")}</Button>
            <Button
              variant="primary"
              type="submit"
              disabled={busy || !name || remark?.blocked === true}
            >
              {action(name)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
