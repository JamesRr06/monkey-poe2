// Path of Building share codes are zlib-compressed XML, encoded as URL-safe base64.

export class BuildDecodeError extends Error {}

function base64UrlToBytes(code: string): Uint8Array {
  const clean = code.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]+=*$/.test(clean)) {
    throw new BuildDecodeError("This doesn't look like a Path of Building code.");
  }
  const padded = clean + "=".repeat((4 - (clean.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new BuildDecodeError("This doesn't look like a Path of Building code.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function inflate(bytes: Uint8Array): Promise<string> {
  // "deflate" in the Compression Streams API is the zlib format PoB uses.
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Response(stream).text();
}

/** Turns a PoB code (or pasted XML) into the build XML text. */
export async function decodeBuildCode(input: string): Promise<string> {
  const text = input.trim();
  if (!text) throw new BuildDecodeError("Paste a Path of Building code or a build link first.");
  if (text.startsWith("<")) return text;
  const bytes = base64UrlToBytes(text);
  try {
    return await inflate(bytes);
  } catch {
    throw new BuildDecodeError("The code seems incomplete or damaged. Copy it again from Path of Building.");
  }
}

/** Encodes build XML as a PoB code (used by tests and future sharing). */
export async function encodeBuildCode(xml: string): Promise<string> {
  const stream = new Blob([xml]).stream().pipeThrough(new CompressionStream("deflate"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_");
}
