import { useToast } from "@jsudc/react/ui";
import { useText } from "../text/index.ts";

/** Javlja grešku zahteva koji je pokrenula osoba. */
export function useFailureToast() {
  const { toast } = useToast();
  const { t } = useText();
  return (error: unknown) =>
    toast({
      variant: "danger",
      title: t("ACTION_FAILED"),
      description: error instanceof Error ? error.message : String(error),
    });
}
