const RENDER_ORIGIN = 'https://winfreytest.onrender.com';
const API_PATHS = new Set(['/api/profile', '/api/transactions', '/api/drop-event', '/api/trending', '/api/tip', '/api/tip-stats']);

function jsonResponse(payload, status) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Cache-Control': 'no-store',
    },
  });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (!API_PATHS.has(url.pathname)) {
      return jsonResponse({ error: 'Not found' }, 404);
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
          'Cache-Control': 'no-store',
        },
      });
    }

    const expectedMethod = ['/api/trending', '/api/tip-stats'].includes(url.pathname) ? 'GET' : 'POST';
    if (request.method !== expectedMethod) {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }

    try {
      const upstream = await fetch(`${RENDER_ORIGIN}${url.pathname}`, {
        method: expectedMethod,
        headers: expectedMethod === 'POST'
          ? { 'Content-Type': 'text/plain;charset=UTF-8' }
          : undefined,
        body: expectedMethod === 'POST' ? await request.text() : undefined,
        redirect: 'manual',
      });
      const headers = new Headers(upstream.headers);
      headers.set('Access-Control-Allow-Origin', '*');
      headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      headers.set('Access-Control-Allow-Headers', 'Content-Type');
      headers.set('Cache-Control', 'no-store');
      return new Response(upstream.body, { status: upstream.status, headers });
    } catch {
      return jsonResponse({ error: 'WINFREY service is temporarily unavailable.' }, 502);
    }
  },
};
