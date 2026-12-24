import fs from "node:fs";
import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";

const modulePath = import.meta.resolve("harfbuzzjs/dist/harfbuzz-subset.wasm");
const { instance } = await WebAssembly.instantiate(fs.readFileSync(new URL(modulePath)));
const hb = instance.exports;
hb._initialize();

// The inputs are our three checked-in TrueType fonts, never uploaded fonts.
// Keep every layout feature and hint. The WASM heap can grow during subsetting.
export function subsetFont(compressed, text) {
  const source = brotliDecompressSync(compressed);
  const address = hb.malloc(source.length);
  if (!address) throw new Error("HarfBuzz allocation failed");
  new Uint8Array(hb.memory.buffer, address, source.length).set(source);
  const blob = hb.hb_blob_create(address, source.length, 2, 0, 0);
  const face = hb.hb_face_create(blob, 0);
  const input = hb.hb_subset_input_create_or_fail();
  if (!input) throw new Error("HarfBuzz input unavailable");
  const features = hb.hb_subset_input_set(input, 6); // HB_SUBSET_SETS_LAYOUT_FEATURE_TAG
  hb.hb_set_clear(features);
  hb.hb_set_invert(features);
  const chars = hb.hb_subset_input_unicode_set(input);
  for (const ch of text) hb.hb_set_add(chars, ch.codePointAt(0));
  const result = hb.hb_subset_or_fail(face, input);
  if (!result) throw new Error("HarfBuzz subsetting failed");
  const data = hb.hb_face_reference_blob(result);
  const offset = hb.hb_blob_get_data(data, 0);
  const bytes = Buffer.from(hb.memory.buffer, offset, hb.hb_blob_get_length(data));
  const output = woff2(bytes);
  hb.hb_blob_destroy(data);
  hb.hb_face_destroy(result);
  hb.hb_subset_input_destroy(input);
  hb.hb_face_destroy(face);
  hb.hb_blob_destroy(blob);
  hb.free(address);
  return output;
}

// Standard WOFF2 null transforms. Keeping the TrueType tables verbatim preserves
// contour overlap flags and avoids a second memory-intensive codec in the worker.
function woff2(font) {
  const count = font.readUInt16BE(4);
  const directory = [];
  const tables = [];
  for (let i = 0; i < count; i++) {
    const record = 12 + i * 16;
    const tag = font.toString("ascii", record, record + 4);
    const start = font.readUInt32BE(record + 8);
    const size = font.readUInt32BE(record + 12);
    // Flag 63 stores an explicit four-byte tag. Null transform is version
    // three for glyf/loca, version zero for all other tables.
    directory.push((tag === "glyf" || tag === "loca") ? 0xff : 0x3f, ...font.subarray(record, record + 4));
    const length = [size & 127];
    for (let rest = size >>> 7; rest; rest >>>= 7) length.unshift(128 | (rest & 127));
    directory.push(...length);
    tables.push(font.subarray(start, start + size));
  }
  const body = brotliCompressSync(Buffer.concat(tables), {
    params: { [constants.BROTLI_PARAM_QUALITY]: 6, [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT },
  });
  const header = Buffer.alloc(48);
  header.write("wOF2");
  font.copy(header, 4, 0, 4);
  // Pad to a four-byte boundary, excluding padding from totalCompressedSize.
  const size = (header.length + directory.length + body.length + 3) & ~3;
  header.writeUInt32BE(size, 8);
  header.writeUInt16BE(count, 12);
  header.writeUInt32BE(font.length, 16);
  header.writeUInt32BE(body.length, 20);
  return Buffer.concat([header, Buffer.from(directory), body], size);
}
