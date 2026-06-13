/**
 * Cloudflare Worker entry point — serves the static dashboard.
 * For the full API (clock, bit, random, password, hash, oracle endpoints)
 * port server.js to Worker handlers; this minimal version just serves UI.
 *
 * Deploy: wrangler deploy
 */

import indexHtml from './index.html';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === '/' || url.pathname === '/index.html') {
      return new Response(indexHtml, {
        headers: {
          'content-type': 'text/html;charset=UTF-8',
          'cache-control': 'public, max-age=300',
        },
      });
    }

    if (url.pathname === '/health') {
      return Response.json({ ok: true, ts: new Date().toISOString() });
    }

    return new Response('Not found', { status: 404 });
  },
};
