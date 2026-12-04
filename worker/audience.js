// Compteur de visites du musée, partagé par worker/compteur.js (écriture) et worker/stats.js (lecture).
// Base Cloudflare D1 liée au Worker sous le nom DB (voir wrangler.jsonc). Une visite = une ligne (horodatage, page).
// Aucune adresse IP, aucun navigateur, aucun identifiant, aucun cookie.
// Les lignes de plus de 13 mois sont supprimées à chaque nouvelle visite.
export const PAGES = {
  index: 'Accueil',
  visite: 'Visite 3D',
  catalogue: 'Catalogue',
  'mentions-legales': 'Mentions légales',
  confidentialite: 'Confidentialité',
};

export const SCHEMA = 'CREATE TABLE IF NOT EXISTS visites (id INTEGER PRIMARY KEY, horodatage INTEGER NOT NULL, page TEXT NOT NULL)';

export const ENTETES = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex',
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
};

export function limiteConservation(maintenant = new Date()) {
  const limite = new Date(maintenant);
  limite.setUTCMonth(limite.getUTCMonth() - 13);
  return Math.floor(limite.getTime() / 1000);
}
