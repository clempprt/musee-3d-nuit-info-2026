// GET /stats : statistiques de visite, publiques et en lecture seule. Les données sont anonymes
// (horodatage et page vue, rien d'autre). C'est la page que le jury consulte après sa visite témoin.
import { ENTETES, PAGES, SCHEMA } from './audience.js';

const paris = (options) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', ...options });
const dateHeure = paris({ day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const jourSeul = paris({ day: '2-digit', month: '2-digit', year: 'numeric' });
const h = (texte) => String(texte).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const nom = (page) => h(PAGES[page] ?? page);
const tableau = (titres, lignes) => `<table>
        <thead><tr>${titres.map((t) => `<th scope="col">${t}</th>`).join('')}</tr></thead>
        <tbody>${lignes.map((l) => `<tr>${l.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('\n        ')}</tbody>
      </table>`;

export async function onRequestGet({ env }) {
  const maintenant = Math.floor(Date.now() / 1000);
  const [, total, jour, parPage, recentes, dernieres] = await env.DB.batch([
    env.DB.prepare(SCHEMA),
    env.DB.prepare('SELECT COUNT(*) AS n FROM visites'),
    env.DB.prepare('SELECT COUNT(*) AS n FROM visites WHERE horodatage >= ?').bind(maintenant - 86400),
    env.DB.prepare('SELECT page, COUNT(*) AS total, SUM(horodatage >= ?) AS recent FROM visites GROUP BY page ORDER BY total DESC').bind(maintenant - 30 * 86400),
    env.DB.prepare('SELECT horodatage FROM visites WHERE horodatage >= ?').bind(maintenant - 14 * 86400),
    env.DB.prepare('SELECT horodatage, page FROM visites ORDER BY id DESC LIMIT 30'),
  ]);
  const parJour = new Map();
  for (const { horodatage } of recentes.results) {
    const cle = jourSeul.format(horodatage * 1000);
    parJour.set(cle, (parJour.get(cle) ?? 0) + 1);
  }
  const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="same-origin">
  <meta name="robots" content="noindex">
  <title>Statistiques de visite — Musée des réussites</title>
  <link rel="stylesheet" href="./src/style.css">
</head>
<body class="legal-page">
  <header class="masthead">
    <a class="wordmark" href="./catalogue.html">Musée des réussites</a>
    <nav class="navigation" aria-label="Navigation principale">
      <a href="./catalogue.html">Catalogue</a>
      <a href="./visite.html">Visite 3D</a>
    </nav>
  </header>
  <main class="legal">
    <h1>Statistiques de visite</h1>
    <p>Mesure d’audience du site, en accès public et en lecture seule. Chaque page vue ajoute une ligne qui contient seulement <strong>l’heure</strong> et <strong>le nom de la page</strong> : ni adresse IP, ni navigateur, ni identifiant, ni cookie. Détails dans la <a href="./confidentialite.html#audience">politique de confidentialité</a>.</p>
    <p>Page générée le ${h(dateHeure.format(maintenant * 1000))} (heure de Paris). <a href="./stats">Actualiser</a></p>

    <section aria-labelledby="t-dernieres">
      <h2 id="t-dernieres">Dernières visites</h2>
      <p>Pour la visite témoin : ouvrez une page du site, puis actualisez cette page. Votre visite apparaît en tête de liste, à la seconde près.</p>
      ${dernieres.results.length
        ? tableau(['Date et heure (Paris)', 'Page vue'], dernieres.results.map((v) => [h(dateHeure.format(v.horodatage * 1000)), nom(v.page)]))
        : '<p>Aucune visite enregistrée pour l’instant.</p>'}
    </section>

    <section aria-labelledby="t-total">
      <h2 id="t-total">Vue d’ensemble</h2>
      <p><strong>${total.results[0].n}</strong> pages vues sur les 13 derniers mois, dont <strong>${jour.results[0].n}</strong> ces dernières 24 heures.</p>
      ${parPage.results.length ? tableau(['Page', '30 derniers jours', '13 derniers mois'], parPage.results.map((p) => [nom(p.page), p.recent, p.total])) : ''}
      ${parJour.size ? `<h3>Pages vues par jour (14 derniers jours)</h3>
      ${tableau(['Jour', 'Pages vues'], [...parJour].reverse().map(([j, n]) => [h(j), n]))}` : ''}
    </section>
    <p class="legal-note">Les visites des personnes qui se sont opposées à la mesure, ou dont le navigateur envoie le signal « Global Privacy Control », ne sont pas comptées. Les robots d’indexation non plus.</p>
  </main>
  <footer class="site-footer">
    <nav aria-label="Informations légales">
      <a href="./mentions-legales.html">Mentions légales</a>
      <a href="./confidentialite.html">Confidentialité</a>
      <a href="./stats" aria-current="page">Statistiques de visite</a>
    </nav>
  </footer>
</body>
</html>`;
  return new Response(html, {
    headers: {
      ...ENTETES,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    },
  });
}
