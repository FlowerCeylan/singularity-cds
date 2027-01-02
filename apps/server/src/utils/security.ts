export interface OriginPolicyOptions {
  allowLan: boolean;
}

/**
 * Returns true if the hostname points strictly to the local loopback interface.
 */
export function isLocalHostname(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

/**
 * Returns true for RFC1918 private LAN IPv4 addresses, link-local 169.254.x.x,
 * or mDNS `.local` hostnames (used only when LAN dev mode is explicitly opted in).
 */
export function isPrivateLanHostname(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (host.endsWith('.local')) {
    return true;
  }

  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!ipv4) return false;

  const a = Number(ipv4[1]);
  const b = Number(ipv4[2]);
  const c = Number(ipv4[3]);
  const d = Number(ipv4[4]);
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }

  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

/**
 * Validates an HTTP Origin header for local API access.
 * - Undefined Origin (same-origin GET/HEAD, Electron main process, curl, E2E tests) is allowed.
 * - Otherwise only http(s) loopback origins (or private LAN origins when `allowLan` is enabled) pass.
 */
export function isAllowedApiOrigin(
  origin: string | undefined,
  options: OriginPolicyOptions,
): boolean {
  if (!origin) return true;
  if (origin === 'null') return false;

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  if (isLocalHostname(parsed.hostname)) {
    return true;
  }

  return options.allowLan && isPrivateLanHostname(parsed.hostname);
}

/**
 * Validates the HTTP Host header to defend against DNS Rebinding attacks targeting 127.0.0.1.
 */
export function isAllowedHostHeader(
  hostHeader: string | undefined,
  options: OriginPolicyOptions,
): boolean {
  if (!hostHeader) return true;

  let parsed: URL;
  try {
    parsed = new URL(`http://${hostHeader.trim()}`);
  } catch {
    return false;
  }

  if (isLocalHostname(parsed.hostname)) {
    return true;
  }

  return options.allowLan && isPrivateLanHostname(parsed.hostname);
}

/**
 * Read-only audio stream and album cover endpoints that intentionally expose CORS
 * so Web Audio AnalyserNode (`crossOrigin="anonymous"`) and Three.js textures work reliably.
 */
export function isPublicMediaRoute(url: string, method: string): boolean {
  const upperMethod = method.toUpperCase();
  if (upperMethod !== 'GET' && upperMethod !== 'HEAD' && upperMethod !== 'OPTIONS') {
    return false;
  }

  const pathname = url.split('?')[0] ?? '';
  return (
    pathname.startsWith('/api/stream/') ||
    pathname.startsWith('/api/covers/') ||
    pathname === '/api/netease/cover'
  );
}
