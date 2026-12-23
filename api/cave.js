// Sauvegarde en ligne de la cave (fonction Vercel), dans une base Supabase.
// Une ligne par vin dans la table `wines` (table `wines_apercu` pour les aperçus,
// pour ne jamais toucher la vraie cave pendant un test).
//   GET /api/cave  -> { wines, savedAt }
//   PUT /api/cave  <- { wines, deleted: [{ id, at }] }  -> { wines, savedAt }
//     Fusion vin par vin : la version la plus récente (updatedAt) l'emporte, et un vin
//     n'est effacé que s'il est signalé comme supprimé après sa dernière modification.
//     Un appareil avec une copie ancienne ne peut donc ni effacer ni écraser des vins
//     ajoutés ou modifiés ailleurs.
// Chaque appel doit porter le code secret (en-tête x-cave-code), comparé à
// la variable d'environnement CAVE_CODE réglée dans Vercel.
// La connexion à Supabase vient de POSTGRES_URL, ajoutée par l'intégration
// Supabase de Vercel.

import postgres from 'postgres';
import { timingSafeEqual } from 'node:crypto';

const TABLE = process.env.VERCEL_ENV === 'production' ? 'wines' : 'wines_apercu';

// L'app peut aussi tourner sur GitHub Pages : on l'autorise à appeler cette adresse.
const ALLOWED_ORIGINS = ['https://dridrimovitch.github.io'];

// Une connexion neuve par appel, fermée à la fin : une fonction Vercel peut être
// mise en pause entre deux appels, et une connexion gardée ouverte se retrouve alors coupée.
let tableReady = false;
async function withDb(work) {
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

// Tolère les majuscules, espaces et tirets « typographiques » ajoutés par le clavier du téléphone.
const normCode = (c) => (c || '').normalize('NFKC').toLowerCase().replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\s+/g, '');

function guard(request) {
  const expected = normCode(process.env.CAVE_CODE);
  if (!expected || !(process.env.POSTGRES_URL || process.env.DATABASE_URL)) {
    return json(request, 503, { error: 'Sauvegarde en ligne pas encore configurée.' });
  }
  const given = Buffer.from(normCode(request.headers.get('x-cave-code')));
  const want = Buffer.from(expected);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return json(request, 401, { error: 'Code incorrect.' });
  return null;
}

export function OPTIONS(request) {
  return new Response(null, { status: 204, headers: cors(request) });
}

// Toute erreur de base est renvoyée en clair à l'app (et notée dans les journaux Vercel).
function dbFailed(request, e) {
  console.error('Base Supabase :', e);
  return json(request, 500, { error: `Base de données injoignable (${e.code || e.message || 'erreur inconnue'}).` });
}

export async function GET(request) {
  // /api/cave?check : diagnostic sans code (réglages présents, base joignable), sans aucune donnée.
  if (new URL(request.url).searchParams.has('check')) {
    const out = { code: Boolean(process.env.CAVE_CODE), database: Boolean(process.env.POSTGRES_URL || process.env.DATABASE_URL), table: TABLE };
    try {
      await withDb((s) => s`select 1`);
      out.connection = 'ok';
    } catch (e) {
      console.error('Diagnostic Supabase :', e);
      out.connection = String(e.code || e.message);
    }
    return json(request, 200, out);
  }
  const denied = guard(request);
  if (denied) return denied;
  try {
    return await readCave(request);
  } catch (e) {
    return dbFailed(request, e);
  }
}

const readWines = (s) => s`select data, updated_at from ${s(TABLE)} where deleted_at is null order by name`;
const lastSave = (rows) => rows.reduce((m, r) => (!m || r.updated_at > m ? r.updated_at : m), null);

async function readCave(request) {
  const t = Date.now();
  const rows = await withDb(readWines);
  console.log(`GET ${TABLE} : ${rows.length} vins en ${Date.now() - t} ms`);
  return json(request, 200, { wines: rows.map((r) => r.data), savedAt: lastSave(rows) });
}

const isoOrEpoch = (v) => {
  const t = Date.parse(v || '');
  return new Date(Number.isNaN(t) ? 0 : t).toISOString();
};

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
  const deleted = (Array.isArray(body.deleted) ? body.deleted : []).filter((d) => d && typeof d.id === 'string');
  try {
    return await writeCave(request, wines, deleted);
  } catch (e) {
    return dbFailed(request, e);
  }
}

async function writeCave(request, wines, deleted) {
  const t = Date.now();
  const rows = await withDb((s) => s.begin(async (tx) => {
    if (wines.length) {
      const rows = wines.map((w) => ({
        id: w.id, name: w.name || null, color: w.color || null, data: tx.json(w), changed_at: isoOrEpoch(w.updatedAt),
      }));
      await tx`insert into ${tx(TABLE)} ${tx(rows, 'id', 'name', 'color', 'data', 'changed_at')}
        on conflict (id) do update set name = excluded.name, color = excluded.color, data = excluded.data,
          changed_at = excluded.changed_at, deleted_at = null, updated_at = now()
        where excluded.changed_at > ${tx(TABLE)}.changed_at
          and (${tx(TABLE)}.deleted_at is null or excluded.changed_at > ${tx(TABLE)}.deleted_at)`;
    }
    if (deleted.length) {
      await tx`update ${tx(TABLE)} as t set deleted_at = d.at, updated_at = now()
        from unnest(${deleted.map((d) => d.id)}::text[], ${deleted.map((d) => isoOrEpoch(d.at))}::timestamptz[]) as d(id, at)
        where t.id = d.id and t.deleted_at is null and t.changed_at <= d.at`;
    }
    return readWines(tx);
  }));
  console.log(`PUT ${TABLE} : ${wines.length} vins reçus, ${deleted.length} suppressions, ${rows.length} en base, ${Date.now() - t} ms`);
  return json(request, 200, { wines: rows.map((r) => r.data), savedAt: new Date().toISOString() });
}
