// Stored-method ZIP builder over Blob parts (no dependency, no server).
// Files are added as Blob parts so the browser can spool the archive
// instead of holding one giant Uint8Array; each file is read once to
// compute its CRC32, then released.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32Update(crc: number, data: Uint8Array): number {
  let c = crc;
  for (const byte of data) {
    c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return c;
}

export async function blobCrc32(blob: Blob): Promise<number> {
  let crc = 0xffffffff;
  const reader = blob.stream?.().getReader();
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) crc = crc32Update(crc, value);
    }
  } else {
    crc = crc32Update(crc, new Uint8Array(await blob.arrayBuffer()));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Safe ZIP entry name: no absolute paths, no traversal, no controls. */
export function safeZipEntryName(name: string): string {
  const clean = name
    .replace(/\\/g, "/")
    .split("/")
    .filter((part) => part && part !== "." && part !== "..")
    .join("/")
    .replace(/[\u0000-\u001f\u007f]/g, "_")
    .slice(0, 180);
  return clean || "file";
}

export interface ZipEntryInput {
  name: string;
  blob: Blob;
}

/** Build a valid stored-method ZIP as a Blob. Entry names are made
 *  unique ("name (2).ext") so attachments never overwrite each other. */
export async function zipBlob(entries: ZipEntryInput[]): Promise<Blob> {
  const totalBytes = entries.reduce((sum, e) => sum + e.blob.size, 0);
  if (totalBytes > 0xf0000000 || entries.length > 65000) {
    throw new Error("النسخة كبيرة جداً لملف ZIP واحد. صدّر المشاريع على دفعات أو احذف الملفات الكبيرة من المكتبة.");
  }
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: BlobPart[] = [];
  const used = new Set<string>();
  let offset = 0;
  let centralSize = 0;
  const u16 = (v: number) => new Uint8Array([v & 0xff, (v >>> 8) & 0xff]);
  const u32 = (v: number) =>
    new Uint8Array([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]);

  for (const entry of entries) {
    let name = safeZipEntryName(entry.name);
    if (used.has(name)) {
      const dot = name.lastIndexOf(".");
      const stem = dot > 0 ? name.slice(0, dot) : name;
      const ext = dot > 0 ? name.slice(dot) : "";
      let i = 2;
      while (used.has(`${stem} (${i})${ext}`)) i++;
      name = `${stem} (${i})${ext}`;
    }
    used.add(name);
    const nameBytes = enc.encode(name);
    const crc = await blobCrc32(entry.blob);
    const size = entry.blob.size;
    const local: BlobPart[] = [
      u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21),
      u32(crc), u32(size), u32(size),
      u16(nameBytes.length), u16(0), nameBytes, entry.blob,
    ];
    parts.push(...local);
    const centralEntry: BlobPart[] = [
      u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21),
      u32(crc), u32(size), u32(size),
      u16(nameBytes.length), u16(0), u16(0), u16(0), u16(0),
      u32(0), u32(offset), nameBytes,
    ];
    central.push(...centralEntry);
    centralSize += centralEntry.reduce(
      (sum, part) => sum + (part instanceof Uint8Array ? part.length : 0), 0);
    offset += 30 + nameBytes.length + size;
  }
  const end: BlobPart[] = [
    u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length),
    u32(centralSize), u32(offset), u16(0),
  ];
  return new Blob([...parts, ...central, ...end], { type: "application/zip" });
}
