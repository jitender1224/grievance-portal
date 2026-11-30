import sharp from 'sharp';

/** Test files built in memory (fake data only). */
export const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
export const HTML = Buffer.from('<!doctype html><html><body><script>fetch("/api/auth/me")</script></body></html>');
export const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script></svg>');
export const JS = Buffer.from('alert(document.cookie);\n');
export const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(62), Buffer.from('PE\0\0'), Buffer.alloc(200)]);
export const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0, 0, 0, 0, 0]), Buffer.alloc(100)]);
/** Starts with a PDF header but carries HTML: accepted as PDF, so it must only ever be served as a sandboxed download. */
export const PDF_HTML_POLYGLOT = Buffer.concat([Buffer.from('%PDF-1.4\n'), HTML]);

const GPS = { IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '28/1 36/1 50/1', GPSLongitudeRef: 'E', GPSLongitude: '77/1 12/1 30/1' } };

/** A small image that carries EXIF GPS coordinates (DPDP: photos leak a home location). */
export async function imageWithGps(format: 'png' | 'jpeg'): Promise<Buffer> {
  const img = sharp({ create: { width: 32, height: 24, channels: 3, background: { r: 200, g: 120, b: 40 } } }).withExif(GPS);
  return format === 'png' ? img.png().toBuffer() : img.jpeg().toBuffer();
}

export async function hasExif(buf: Buffer): Promise<boolean> {
  return Boolean((await sharp(buf).metadata()).exif);
}
