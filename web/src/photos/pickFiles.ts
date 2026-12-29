import { fileMatchesAccept } from "@jsudc/react/ui";
import { PHOTO_FORMATS } from "@photo-enlarge/server/actions";

export const PHOTO_ACCEPT = PHOTO_FORMATS.map((format) => `image/${format}`).join(",");

export const isPhoto = (file: File) => fileMatchesAccept(file, PHOTO_ACCEPT);

/** Skriveni fajlovi (`.DS_Store` i slično) koje sistem ostavlja u folderima. */
export const isHidden = (file: File) => file.name.startsWith(".");

/** Fajlovi iz prevlačenja; folderi se otvaraju, i oni u njima. */
export function droppedFiles(transfer: DataTransfer): Promise<File[]> {
  // Pre prvog čekanja: pregledač posle događaja prazni spisak.
  const entries = [...transfer.items].flatMap((item) => item.webkitGetAsEntry?.() ?? []);
  if (entries.length === 0) return Promise.resolve([...transfer.files]);
  return filesIn(entries);
}

async function filesIn(entries: FileSystemEntry[]): Promise<File[]> {
  const files: File[] = [];
  for (const entry of entries) {
    if (entry.isFile) {
      files.push(
        await new Promise<File>((resolve, reject) =>
          (entry as FileSystemFileEntry).file(resolve, reject),
        ),
      );
    } else if (entry.isDirectory) {
      files.push(...(await filesIn(await childrenOf(entry as FileSystemDirectoryEntry))));
    }
  }
  return files;
}

/** `readEntries` vraća najviše 100 stavki, pa se zove dok ne vrati prazno. */
async function childrenOf(directory: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = directory.createReader();
  const all: FileSystemEntry[] = [];
  for (;;) {
    const part = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (part.length === 0) return all;
    all.push(...part);
  }
}
