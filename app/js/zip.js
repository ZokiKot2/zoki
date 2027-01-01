// Чтение и запись zip без библиотек. Пишем без сжатия: картинки и так сжаты.
const utf = new TextEncoder(), text = new TextDecoder();

const TABLE = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = (b) => { let c = ~0; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };

// → [{ name, read() → Uint8Array }]. Файл читается кусками, целиком в память не попадает.
export async function unzip(file) {
  const tail = new DataView(await file.slice(Math.max(0, file.size - 65557)).arrayBuffer());
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip');
  const count = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true);
  const buf = await file.slice(at, at + size).arrayBuffer(), d = new DataView(buf), out = [];
  for (let i = 0, p = 0; i < count; i++) {
    if (d.getUint32(p, true) !== 0x02014b50) throw new Error('broken zip');
    const method = d.getUint16(p + 10, true), packed = d.getUint32(p + 20, true), n = d.getUint16(p + 28, true), head = d.getUint32(p + 42, true);
    const name = text.decode(new Uint8Array(buf, p + 46, n)).normalize('NFC');
    p += 46 + n + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
    if (name.endsWith('/')) continue;
    out.push({ name, async read() {
      const l = new DataView(await file.slice(head, head + 30).arrayBuffer()), from = head + 30 + l.getUint16(26, true) + l.getUint16(28, true);
      const body = file.slice(from, from + packed);
      if (method === 0) return new Uint8Array(await body.arrayBuffer());
      if (method !== 8) throw new Error('unknown compression');
      return new Uint8Array(await new Response(body.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    } });
  }
  return out;
}

// files: [{ name, data: Uint8Array | string }] → Blob
export function zip(files) {
  const parts = [], list = [], now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), day = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  let at = 0, dir = 0;
  for (const f of files) {
    const name = utf.encode(f.name), data = typeof f.data === 'string' ? utf.encode(f.data) : f.data, sum = crc(data);
    const common = (v, p) => { v.setUint16(p, 20, true); v.setUint16(p + 2, 0x800, true); v.setUint16(p + 6, time, true); v.setUint16(p + 8, day, true); v.setUint32(p + 10, sum, true); v.setUint32(p + 14, data.length, true); v.setUint32(p + 18, data.length, true); v.setUint16(p + 22, name.length, true); };
    const a = new DataView(new ArrayBuffer(30)); a.setUint32(0, 0x04034b50, true); common(a, 4);
    const b = new DataView(new ArrayBuffer(46)); b.setUint32(0, 0x02014b50, true); b.setUint16(4, 20, true); common(b, 6); b.setUint32(42, at, true);
    parts.push(a.buffer, name, data); list.push(b.buffer, name);
    at += 30 + name.length + data.length; dir += 46 + name.length;
  }
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, dir, true); e.setUint32(16, at, true);
  return new Blob([...parts, ...list, e.buffer], { type: 'application/zip' });
}
