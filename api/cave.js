// Sauvegarde en ligne de la cave (fonction Vercel), dans une base Supabase.
// Une ligne par vin dans la table `wines` (table `wines_apercu` pour les aperçus,
// pour ne jamais toucher la vraie cave pendant un test).
//   GET /api/cave  -> { wines, savedAt }
//   PUT /api/cave  <- { wines }   (remplace toute la cave) -> { savedAt }
// Chaque appel doit porter le code secret (en-tête x-cave-code), comparé à
// la variable d'environnement CAVE_CODE réglée dans Vercel.
// La connexion à Supabase vient de POSTGRES_URL, ajoutée par l'intégration
// Supabase de Vercel.

import postgres from 'postgres';
import { timingSafeEqual } from 'node:crypto';

const TABLE = process.env.VERCEL_ENV === 'production' ? 'wines' : 'wines_apercu';

// L'app peut aussi tourner sur GitHub Pages : on l'autorise à appeler cette adresse.
const ALLOWED_ORIGINS = ['https://dridrimovitch.github.io'];

let sql;
let ready;
function db() {
  if (!sql) {
    const raw = process.env.POSTGRES_URL || process.env.DATABASE_URL;
    if (!raw) return null;
    const url = new URL(raw);
    url.search = ''; // les paramètres ajoutés par Supabase (sslmode…) sont réglés ci-dessous
    sql = postgres(url.toString(), { ssl: 'require', prepare: false, max: 1, idle_timeout: 20 });
    // Crée la table au premier appel. RLS activé sans règle : la table n'est pas
    // lisible par l'API publique de Supabase, seulement par cette fonction.
    ready = sql.begin(async (tx) => {
      await tx`create table if not exists ${tx(TABLE)} (
        id text primary key,
        name text,
        color text,
        data jsonb not null,
        updated_at timestamptz not null default now()
      )`;
      await tx`alter table ${tx(TABLE)} enable row level security`;
    });
  }
  return ready.then(() => sql);
}

function cors(request) {
  const origin = request.headers.get('origin');
  if (!origin || !ALLOWED_ORIGINS.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, x-cave-code',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(request, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors(request) },
  });
}

function guard(request) {
  const expected = process.env.CAVE_CODE || '';
  if (!expected || !(process.env.POSTGRES_URL || process.env.DATABASE_URL)) {
    return json(request, 503, { error: 'Sauvegarde en ligne pas encore configurée.' });
  }
  const given = Buffer.from(request.headers.get('x-cave-code') || '');
  const want = Buffer.from(expected);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return json(request, 401, { error: 'Code incorrect.' });
  return null;
}

export function OPTIONS(request) {
  return new Response(null, { status: 204, headers: cors(request) });
}

export async function GET(request) {
  const denied = guard(request);
  if (denied) return denied;
  const s = await db();
  const rows = await s`select data, updated_at from ${s(TABLE)} order by name`;
  const savedAt = rows.reduce((m, r) => (!m || r.updated_at > m ? r.updated_at : m), null);
  return json(request, 200, { wines: rows.map((r) => r.data), savedAt });
}

export async function PUT(request) {
  const denied = guard(request);
  if (denied) return denied;
  let body;
  try {
    body = await request.json();
  } catch {
    return json(request, 400, { error: 'Données illisibles.' });
  }
  const wines = body && Array.isArray(body.wines) ? body.wines.filter((w) => w && typeof w.id === 'string') : null;
  if (!wines) return json(request, 400, { error: 'Liste de vins attendue.' });
  const s = await db();
  const rows = wines.map((w) => ({ id: w.id, name: w.name || null, color: w.color || null, data: s.json(w) }));
  const ids = rows.map((r) => r.id);
  await s.begin(async (tx) => {
    if (rows.length) {
      await tx`insert into ${tx(TABLE)} ${tx(rows, 'id', 'name', 'color', 'data')}
        on conflict (id) do update set name = excluded.name, color = excluded.color,
          data = excluded.data, updated_at = now()
        where ${tx(TABLE)}.data is distinct from excluded.data`;
    }
    await tx`delete from ${tx(TABLE)} where not (id = any(${ids}::text[]))`;
  });
  return json(request, 200, { savedAt: new Date().toISOString() });
}
