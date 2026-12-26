// Partagé par les fonctions de ce dossier : connexion à la base, code secret, réponses.
// (Le _ du nom évite que Vercel en fasse une adresse publique.)

import postgres from 'postgres';
import { timingSafeEqual } from 'node:crypto';

export const TABLE = process.env.VERCEL_ENV === 'production' ? 'wines' : 'wines_apercu';

// L'app peut aussi tourner sur GitHub Pages : on l'autorise à appeler cette adresse.
const ALLOWED_ORIGINS = ['https://dridrimovitch.github.io'];

// Une connexion neuve par appel, fermée à la fin : une fonction Vercel peut être
// mise en pause entre deux appels, et une connexion gardée ouverte se retrouve alors coupée.
let tableReady = false;
export async function withDb(work) {
  const raw = process.env.POSTGRES_URL || process.env.DATABASE_URL;
  const url = new URL(raw);
  url.search = ''; // les paramètres ajoutés par Supabase (sslmode…) sont réglés ci-dessous
  const sql = postgres(url.toString(), {
    ssl: 'require', prepare: false, max: 1, connect_timeout: 10, onnotice: () => {},
  });
  try {
    if (!tableReady) {
      // Crée la table au premier appel. RLS activé sans règle : la table n'est pas
      // lisible par l'API publique de Supabase, seulement par cette fonction.
      // changed_at : date de modification du vin (côté app) ; deleted_at : date de suppression
      // (la ligne est gardée comme trace, pour qu'un vieil appareil ne le fasse pas revenir).
      await sql`create table if not exists ${sql(TABLE)} (
        id text primary key,
        name text,
        color text,
        data jsonb not null,
        changed_at timestamptz not null default 'epoch',
        deleted_at timestamptz,
        updated_at timestamptz not null default now()
      )`;
      await sql`alter table ${sql(TABLE)} add column if not exists changed_at timestamptz not null default 'epoch'`;
      await sql`alter table ${sql(TABLE)} add column if not exists deleted_at timestamptz`;
      await sql`alter table ${sql(TABLE)} enable row level security`;
      tableReady = true;
    }
    return await work(sql);
  } finally {
    await sql.end({ timeout: 2 }).catch(() => {});
  }
}

export function cors(request) {
  const origin = request.headers.get('origin');
  if (!origin || !ALLOWED_ORIGINS.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, x-cave-code',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export function json(request, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors(request) },
  });
}

// Tolère les majuscules, espaces et tirets « typographiques » ajoutés par le clavier du téléphone.
const normCode = (c) => (c || '').normalize('NFKC').toLowerCase().replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\s+/g, '');

export function guard(request) {
  const expected = normCode(process.env.CAVE_CODE);
  if (!expected || !(process.env.POSTGRES_URL || process.env.DATABASE_URL)) {
    return json(request, 503, { error: 'Sauvegarde en ligne pas encore configurée.' });
  }
  const given = Buffer.from(normCode(request.headers.get('x-cave-code')));
  const want = Buffer.from(expected);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return json(request, 401, { error: 'Code incorrect.' });
  return null;
}

export function options(request) {
  return new Response(null, { status: 204, headers: cors(request) });
}

// Toute erreur de base est renvoyée en clair à l'app (et notée dans les journaux Vercel).
export function dbFailed(request, e) {
  console.error('Base Supabase :', e);
  return json(request, 500, { error: `Base de données injoignable (${e.code || e.message || 'erreur inconnue'}).` });
}
