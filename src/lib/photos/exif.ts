// Photos (0123): reads the date a JPEG photo was taken from its camera data
// (EXIF DateTimeOriginal), without any library. Pure and client-safe. The
// camera data itself is never stored: photos are re-saved without it.

/** "2027:03:01 09:14:05" → "2027-03-01T09:14:05" (camera local time), or null. */
function exifDate(s: string): string | null {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s.trim());
  if (!m || m[1] === "0000") return null;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
}

/** The taken-at time from a JPEG's EXIF, as local time with no zone
 * ("2027-03-01T09:14:05"), or null if there isn't one. */
export function jpegTakenAt(buf: ArrayBuffer): string | null {
  const v = new DataView(buf);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null;
  let off = 2;
  while (off + 4 <= v.byteLength) {
    if (v.getUint8(off) !== 0xff) return null;
    const marker = v.getUint8(off + 1);
    const len = v.getUint16(off + 2);
    if (marker === 0xe1 && off + 10 <= v.byteLength && v.getUint32(off + 4) === 0x45786966) return readTiff(v, off + 10, Math.min(v.byteLength, off + 2 + len));
    if (marker === 0xda || len < 2) return null;
    off += 2 + len;
  }
  return null;
}

function readTiff(v: DataView, start: number, end: number): string | null {
  if (start + 8 > end) return null;
  const little = v.getUint16(start) === 0x4949;
  const u16 = (o: number) => (o + 2 <= end ? v.getUint16(o, little) : 0);
  const u32 = (o: number) => (o + 4 <= end ? v.getUint32(o, little) : 0);
  const ascii = (o: number, n: number) => {
    let s = "";
    for (let i = 0; i < n && o + i < end; i++) {
      const c = v.getUint8(o + i);
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  const entries = (ifd: number) => {
    const out: Array<{ tag: number; type: number; count: number; valueAt: number }> = [];
    const n = u16(ifd);
    for (let i = 0; i < n && i < 500; i++) {
      const e = ifd + 2 + i * 12;
      if (e + 12 > end) break;
      out.push({ tag: u16(e), type: u16(e + 2), count: u32(e + 4), valueAt: e + 8 });
    }
    return out;
  };
  const str = (e: { count: number; valueAt: number }) => ascii(e.count > 4 ? start + u32(e.valueAt) : e.valueAt, e.count);
  const ifd0 = start + u32(start + 4);
  const first = entries(ifd0);
  const exifPtr = first.find((e) => e.tag === 0x8769);
  if (exifPtr) {
    const sub = entries(start + u32(exifPtr.valueAt));
    for (const tag of [0x9003, 0x9004]) {
      const e = sub.find((x) => x.tag === tag);
      const d = e ? exifDate(str(e)) : null;
      if (d) return d;
    }
  }
  const dt = first.find((e) => e.tag === 0x0132);
  return dt ? exifDate(str(dt)) : null;
}

/** A camera's local time ("2027-03-01T09:14:05") as an instant, treating it as New Zealand time. */
export function nzLocalToIso(local: string): string {
  // Try both NZ offsets and keep the one that maps back to the same wall-clock time.
  for (const off of ["+13:00", "+12:00"]) {
    const d = new Date(`${local}${off}`);
    const back = new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .format(d)
      .replace(", ", "T");
    if (back === local) return d.toISOString();
  }
  return new Date(`${local}+12:00`).toISOString();
}
