// POST /compteur : reçoit le nom de la page vue (envoyé par src/site.js) et l'ajoute au compteur.
// Seuls l'horodatage et le nom de la page sont enregistrés : ni IP, ni navigateur, ni cookie.
import { ENTETES, PAGES, SCHEMA, limiteConservation } from './audience.js';

const reponse = (status) => new Response(null, { status, headers: ENTETES });

export async function onRequestPost({ request, env }) {
  // Refuse les envois venus d'un autre site (le navigateur indique l'origine de la requête).
  const origine = request.headers.get('Sec-Fetch-Site');
  if (origine && origine !== 'same-origin') return reponse(403);
  const page = (await request.text()).trim().slice(0, 64);
  if (!Object.hasOwn(PAGES, page)) return reponse(400);
  // Les robots d'indexation ne sont pas comptés. L'en-tête est lu puis oublié, jamais enregistré.
  const navigateur = request.headers.get('User-Agent') || '';
  if (!navigateur || /bot|crawl|spider|slurp|preview/i.test(navigateur)) return reponse(204);
  await env.DB.batch([
    env.DB.prepare(SCHEMA),
    env.DB.prepare('INSERT INTO visites (horodatage, page) VALUES (?, ?)').bind(Math.floor(Date.now() / 1000), page),
    env.DB.prepare('DELETE FROM visites WHERE horodatage < ?').bind(limiteConservation()),
  ]);
  return reponse(204);
}

export function onRequest() {
  return new Response(null, { status: 405, headers: { ...ENTETES, Allow: 'POST' } });
}
