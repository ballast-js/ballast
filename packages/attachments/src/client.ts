/**
 * Uploads a file straight to storage and returns its blob id, to submit with
 * the form that attaches it (see createDirectUpload). Throws an Error with a
 * message fit to show the member.
 */
export async function directUpload(file: File, {
  endpoint = "/api/direct-uploads",
  onProgress,
}: {
  /** The app's route that calls `createDirectUpload` */
  endpoint?: string;
  /** The fraction of the file sent so far, from 0 to 1 */
  onProgress?: (fraction: number) => void;
} = {}): Promise<number> {
  const start = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      filename: file.name,
      contentType: file.type,
      byteSize: file.size,
    }),
  });
  if (!start.ok) {
    const { error } = await start.json().catch(() => ({}));
    throw new Error(error ?? "Couldn't start the upload");
  }
  const { blobId, uploadUrl, headers } = await start.json();

  await put(uploadUrl, file, headers ?? { "Content-Type": file.type }, onProgress);
  return blobId;
}

/** XMLHttpRequest, since fetch can't report how much of a body has been sent */
function put(
  url: string,
  file: File,
  headers: Record<string, string>,
  onProgress?: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const failed = () => reject(new Error("The upload failed"));
    request.open("PUT", url);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : failed());
    request.onerror = failed;
    request.onabort = failed;
    request.send(file);
  });
}
