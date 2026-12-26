// Bounded raw-DEFLATE inflation for untrusted ZIP containers
// (KMZ, XLSX). A zip entry's declared uncompressed size is attacker
// controlled, so the cap is enforced on the bytes actually produced,
// streaming chunk by chunk, and inflation is aborted the moment the
// cap is exceeded — a zip bomb never fully materialises in memory.

export async function inflateRawCapped(
  data: Uint8Array,
  maxBytes: number,
): Promise<Uint8Array> {
  const Decomp = (globalThis as { DecompressionStream?: typeof DecompressionStream })
    .DecompressionStream;
  if (!Decomp) throw new Error("inflate-unsupported");
  const stream = new Blob([data as BlobPart]).stream()
    .pipeThrough(new Decomp("deflate-raw"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error("inflated-too-large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
