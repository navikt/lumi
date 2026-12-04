/** The server function a request calls, read from its id. */
export function serverFunction(url: string) {
  const id = new URL(url).pathname.split("/_serverFn/")[1] ?? "";
  try {
    return String(JSON.parse(Buffer.from(id, "base64url").toString()).export);
  } catch {
    return "";
  }
}
