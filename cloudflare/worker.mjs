const publicHeaders = {
  'Cache-Control': 'private, no-store',
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'same-origin',
};

function fail(status, message) {
  return Response.json({ ok: false, message, error: message }, { status, headers: publicHeaders });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (/^\/api\/demo-travel\/?$/i.test(url.pathname)) return fail(404, '요청한 경로를 찾을 수 없습니다.');
    const read = ['GET', 'HEAD'].includes(request.method);
    if (url.protocol !== 'https:') {
      if (!read) return fail(403, 'HTTPS로 접속해주세요.');
      url.protocol = 'https:';
      return Response.redirect(url, 308);
    }
    if (!read) {
      const origin = request.headers.get('Origin');
      if ((origin && origin !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
        return fail(403, '외부 사이트의 요청은 허용되지 않습니다.');
      }
      if (/^\/api\/(auth|profile)\/?$/.test(url.pathname)) {
        const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
        const { success } = await env.LOGIN_LIMIT.limit({ key: ip });
        if (!success) return fail(429, '잠시 후에 다시 시도해주세요.');
      }
    }

    if (!env.ORIGIN_HOST || !env.ORIGIN_PASSWORD) return fail(503, '연결 설정을 확인해주세요.');
    // Only the configured HTTPS host can receive the proxy credential, even for // paths.
    const target = new URL('https://' + env.ORIGIN_HOST);
    target.pathname = url.pathname;
    target.search = url.search;
    const headers = new Headers(request.headers);
    for (const key of [...headers.keys()]) {
      if (/^(host$|forwarded$|x-forwarded-|x-middleware-|x-nextjs-|x-real-ip$|proxy-|connection$|upgrade$)/i.test(key)) {
        headers.delete(key);
      }
    }
    headers.delete('X-Moim-Travel');
    headers.set('Authorization', 'Basic ' + btoa('moim-worker:' + env.ORIGIN_PASSWORD));
    headers.set('X-Moim-Deployment', 'live');
    headers.set('X-Forwarded-Proto', 'https');
    let upstream;
    try {
      upstream = await fetch(target, {
        method: request.method, headers, body: request.body,
        redirect: 'manual', cache: 'no-store',
      });
    } catch {
      return fail(502, '모임포켓 서버에 연결할 수 없습니다.');
    }
    if (upstream.headers.has('WWW-Authenticate')) return fail(502, '서버 연결 인증을 확인해주세요.');
    const response = new Response(upstream.body, upstream);
    const out = response.headers;
    const location = out.get('Location');
    if (location) {
      const redirect = new URL(location, target);
      if (redirect.origin !== target.origin && redirect.origin !== url.origin) {
        return fail(502, '허용되지 않은 이동 주소입니다.');
      }
      redirect.host = url.host;
      out.set('Location', redirect.href);
    }
    const cookies = out.getSetCookie?.() ?? out.getAll('Set-Cookie');
    out.delete('Set-Cookie');
    for (const cookie of cookies) {
      out.append('Set-Cookie', /;\s*secure(?:;|$)/i.test(cookie) ? cookie : cookie + '; Secure');
    }
    out.delete('X-Powered-By');
    for (const [key, value] of Object.entries(publicHeaders)) {
      if (key === 'Cache-Control' && url.pathname.startsWith('/_next/static/') && !cookies.length) continue;
      out.set(key, value);
    }
    return response;
  },
};
