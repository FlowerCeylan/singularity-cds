export interface ByteRange {
  start: number;
  end: number;
}

/**
 * Parses a single HTTP Range header (`bytes=start-end`, `bytes=start-`, or `bytes=-suffix`).
 * Returns 'invalid' when malformed or out of bounds so the server can respond with 416.
 */
export function parseSingleRange(rangeHeader: string, fileSize: number): ByteRange | 'invalid' {
  if (fileSize <= 0) return 'invalid';

  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) return 'invalid';

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return 'invalid';

  let start: number;
  let end: number;

  if (!rawStart && rawEnd) {
    // Suffix byte range: bytes=-500
    const suffixLength = Number.parseInt(rawEnd, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return 'invalid';
    start = Math.max(0, fileSize - suffixLength);
    end = fileSize - 1;
  } else {
    start = Number.parseInt(rawStart!, 10);
    end = rawEnd ? Number.parseInt(rawEnd, 10) : fileSize - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end)) return 'invalid';
  }

  if (start < 0 || start >= fileSize || end < start) {
    return 'invalid';
  }

  return { start, end: Math.min(end, fileSize - 1) };
}
