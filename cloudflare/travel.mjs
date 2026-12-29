const unavailable = { status: 502, value: { error: '여행 조회 서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.' } };

// Build a new request. Never forward a demo cookie, request headers or a caller-supplied URL.
export async function travelLookup(env, input) {
  if (!env.ORIGIN_HOST || !env.ORIGIN_PASSWORD || !env.MOIM_TRAVEL_TOKEN) return unavailable;
  const body = JSON.stringify(input);
  if (!body || body.length > 10000) return { status: 400, value: { error: '여행 조회 요청을 확인해 주세요.' } };
  try {
    const response = await fetch('https://' + env.ORIGIN_HOST + '/api/demo-travel', {
      method: 'POST', cache: 'no-store', redirect: 'manual', body,
      headers: {
        'Authorization': 'Basic ' + btoa('moim-worker:' + env.ORIGIN_PASSWORD),
        'Content-Type': 'application/json',
        'X-Moim-Travel': env.MOIM_TRAVEL_TOKEN,
        'X-Moim-Deployment': 'live',
        'X-Forwarded-Proto': 'https',
      },
      signal: AbortSignal.timeout(16000),
    });
    if (!response.headers.get('content-type')?.includes('application/json')) return unavailable;
    if (![200, 400, 422, 429, 502, 503, 504].includes(response.status)) return unavailable;
    return { status: response.status, value: await response.json() };
  } catch {
    return unavailable;
  }
}
