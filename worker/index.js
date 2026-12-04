// Point d'entrée du Worker Cloudflare du musée.
// Les fichiers du site (HTML, CSS, JS, images) sont servis directement par Cloudflare ;
// le Worker ne répond qu'aux deux adresses dynamiques : /compteur (POST) et /stats (GET).
import * as compteur from './compteur.js';
import * as stats from './stats.js';

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/compteur') {
      return request.method === 'POST' ? compteur.onRequestPost({ request, env }) : compteur.onRequest();
    }
    if (pathname === '/stats') {
      if (request.method === 'GET' || request.method === 'HEAD') return stats.onRequestGet({ env });
      return new Response(null, { status: 405, headers: { Allow: 'GET' } });
    }
    return env.ASSETS.fetch(request);
  },
};
