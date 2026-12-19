import { zstdDecompressSync } from 'node:zlib';

// Node may accept a torn last frame and stops decoding after the first one.
// Walk the native Zstandard frame and block lengths (RFC 8878, section 3.1)
// before decompression. Never scan payloads for a magic byte sequence.
function frameLength(bytes: Buffer) {
  if (bytes.length < 5 || bytes.readUInt32LE(0) !== 0xfd2fb528) throw new Error('Invalid DSH frame.');
  const descriptor = bytes[4]!;
  const single = (descriptor & 32) !== 0;
  const dictionary = [0,1,2,4][descriptor & 3]!;
  const content = [single ? 1 : 0,2,4,8][descriptor >>> 6]!;
  let offset = 5 + (single ? 0 : 1) + dictionary + content;
  for (;;) {
    if (offset + 3 > bytes.length) throw new Error('Incomplete DSH block.');
    const header = bytes.readUIntLE(offset,3);
    const type = (header >>> 1) & 3;
    if (type === 3) throw new Error('Invalid DSH block.');
    offset += 3 + (type === 1 ? 1 : header >>> 3);
    if (header & 1) break;
  }
  if (descriptor & 4) offset += 4;
  if (offset > bytes.length) throw new Error('Incomplete DSH frame.');
  return offset;
}

export function decodeSession(bytes: Buffer, max: number): Buffer {
  const chunks: Buffer[] = [];
  let remaining = max;
  while (bytes.length) {
    if (remaining <= 0 || chunks.length >= 65536) throw new Error('DSH log exceeds session limits.');
    const size = frameLength(bytes);
    const decoded = zstdDecompressSync(bytes.subarray(0,size), {maxOutputLength:remaining});
    chunks.push(decoded);
    remaining -= decoded.length;
    bytes = bytes.subarray(size);
  }
  return Buffer.concat(chunks, max-remaining);
}
