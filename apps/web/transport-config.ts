type Environment = Record<string, string | undefined>;

function exactOrigin(value: string, https: boolean): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('An explicit transport origin is required.'); }
  if (url.origin !== value || url.username || url.password || !['http:', 'https:'].includes(url.protocol) ||
      (https && (url.protocol !== 'https:' || url.hostname === 'localhost' || url.hostname.endsWith('.localhost') || /^127\./.test(url.hostname) || ['[::1]', '0.0.0.0'].includes(url.hostname)))) {
    throw new Error('Transport URLs must be exact origins; Cloud public origins must use HTTPS.');
  }
  return url;
}

function loopbackHttp(value: string): URL {
  const url = exactOrigin(value, false);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || Number(url.port) < 1024) throw new Error('Synthetic local transport requires explicit IPv4 loopback ports.');
  return url;
}
export function webTransport(env: Environment) {
  // Explicit, build-scoped local production Web. API security mode is unchanged.
  if (env.NEXT_PUBLIC_PILOT_LOCAL !== undefined) {
    if (env.NEXT_PUBLIC_PILOT_LOCAL !== 'synthetic-local-only' || env.VANTARA_ENV !== 'local' || env.PILOT01_DEMO !== 'synthetic-local-only') throw new Error('Local demo transport requires explicit synthetic local configuration.');
    const origin = loopbackHttp(env.WEB_ORIGIN ?? '');
    const upstream = loopbackHttp(env.API_INTERNAL_URL ?? '');
    if (origin.origin === upstream.origin || env.NEXT_PUBLIC_API_URL !== '/api' || env.NEXT_PUBLIC_REALTIME_URL !== upstream.origin) throw new Error('Local demo requires distinct explicit loopback Web/API origins.');
    return { upstream: upstream.origin };
  }
  const cloud = env.NODE_ENV === 'production' || (env.VANTARA_ENV !== undefined && env.VANTARA_ENV !== 'local');
  const upstream = env.API_INTERNAL_URL ?? (cloud ? '' : 'http://localhost:3001');
  const internal = exactOrigin(upstream, false);
  if (cloud) {
    const publicOrigin = exactOrigin(env.WEB_ORIGIN ?? '', true).origin;
    if (env.NEXT_PUBLIC_API_URL && env.NEXT_PUBLIC_API_URL !== '/api') throw new Error('Cloud HTTP must use /api.');
    if (env.NEXT_PUBLIC_REALTIME_URL && env.NEXT_PUBLIC_REALTIME_URL !== publicOrigin) throw new Error('Cloud realtime must use the public same origin.');
    if (['localhost', '[::1]', '0.0.0.0'].includes(internal.hostname) || internal.hostname.endsWith('.localhost') || /^127\./.test(internal.hostname)) throw new Error('Cloud upstream cannot use loopback.');
  }
  return { upstream: internal.origin };
}

// HTTP /api is a prefix. Socket.IO uses an origin, namespace /realtime and path /socket.io.
export function realtimeUrl(override: string | undefined, production: boolean, browserOrigin: string, syntheticLocal = false): string {
  if (syntheticLocal) {
    loopbackHttp(browserOrigin);
    return `${loopbackHttp(override ?? browserOrigin).origin}/realtime`;
  }
  const origin = override ?? (production ? browserOrigin : 'http://localhost:3001');
  exactOrigin(origin, production);
  if (production && origin !== browserOrigin) throw new Error('Realtime requires the browser same origin.');
  return `${origin}/realtime`;
}
