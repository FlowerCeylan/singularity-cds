import { spawnSync } from 'node:child_process';

let cachedAvailable: boolean | null = null;
let cachedBinaryPath: string = 'ffmpeg';

/**
 * Checks whether ffmpeg is available on PATH (or common Homebrew locations on macOS).
 */
export function detectFfmpeg(): { available: boolean; binaryPath: string } {
  if (cachedAvailable !== null) {
    return { available: cachedAvailable, binaryPath: cachedBinaryPath };
  }

  const candidates =
    process.platform === 'darwin'
      ? ['ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']
      : ['ffmpeg'];

  for (const candidate of candidates) {
    const res = spawnSync(candidate, ['-version'], {
      stdio: 'ignore',
      timeout: 3000,
    });
    if (res.status === 0) {
      cachedAvailable = true;
      cachedBinaryPath = candidate;
      return { available: true, binaryPath: candidate };
    }
  }

  cachedAvailable = false;
  cachedBinaryPath = 'ffmpeg';
  return { available: false, binaryPath: 'ffmpeg' };
}
