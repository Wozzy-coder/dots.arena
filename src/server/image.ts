import { AVATAR_IMAGE_MAX } from '../shared/types';
import { ArenaError } from './security';

const SIDE_MAX = 1024;
/** Reads type and pixel size from the file header, so a renamed file or an oversized picture is refused before it is stored. */
export function readPicture(dataUrl: string): { type: string; bytes: Buffer; width: number; height: number } {
  const m = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl), bad = () => new ArenaError('bad_image', 422);
  if (!m || dataUrl.length > AVATAR_IMAGE_MAX) throw bad();
  const b = Buffer.from(m[1]!, 'base64'), size = pngSize(b) ?? webpSize(b) ?? jpegSize(b);
  if (!size || size.width < 8 || size.height < 8 || size.width > SIDE_MAX || size.height > SIDE_MAX) throw bad();
  return { ...size, bytes: b };
}
type Size = { type: string; width: number; height: number };
const pngSize = (b: Buffer): Size | null => (b.length > 33 && b.readUInt32BE(0) === 0x89504e47 && b.toString('latin1', 12, 16) === 'IHDR' ? { type: 'image/png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) } : null);
function webpSize(b: Buffer): Size | null {
  if (b.length < 30 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') return null; const kind = b.toString('latin1', 12, 16), type = 'image/webp';
  if (kind === 'VP8X') return { type, width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  if (kind === 'VP8L') { const v = b.readUInt32LE(21); return { type, width: 1 + (v & 0x3fff), height: 1 + ((v >>> 14) & 0x3fff) }; }
  return kind === 'VP8 ' ? { type, width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff } : null;
}
function jpegSize(b: Buffer): Size | null {
  if (b.length < 12 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null; const k = b[i + 1]!; if (k === 0xff) { i++; continue; }
    if (k >= 0xc0 && k <= 0xcf && k !== 0xc4 && k !== 0xc8 && k !== 0xcc) return { type: 'image/jpeg', height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}
