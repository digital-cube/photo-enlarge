/** Preuzimanje bez napuštanja strane; naziv fajla daje servis. */
export function startDownload(url: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = "";
  link.click();
}
