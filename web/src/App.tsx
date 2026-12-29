import type { UdcClient } from "@jsudc/core/client";
import { UdcDataView } from "@jsudc/react";
import { useToast } from "@jsudc/react/ui";
import { addPhoto, PHOTO_FILES } from "@photo-enlarge/server/actions";
import { VolaUploadButton } from "@vol-a/react";

export function App({ udc }: { udc: UdcClient }) {
  const { toast } = useToast();

  async function register(fileId: string) {
    try {
      await udc.call(addPhoto, { file_id: fileId });
    } catch (error) {
      toast({ title: "Fotografija nije dodata", description: String(error) });
    }
  }

  return (
    <main className="app">
      <header className="app-header">
        <h1>photo-enlarge</h1>
        <VolaUploadButton
          {...PHOTO_FILES}
          accept="image/*"
          multiple
          encryption="none"
          onUploaded={({ fileId }) => void register(fileId)}
        >
          Dodaj fotografije
        </VolaUploadButton>
      </header>
      <UdcDataView collection="photos" />
    </main>
  );
}
