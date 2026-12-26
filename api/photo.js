// Photos d'étiquettes (fonction Vercel), rangées dans l'espace fichiers « Storage » de Supabase.
//   GET    /api/photo?id=…  -> l'image (JPEG)
//   PUT    /api/photo?id=…  <- l'image (JPEG, déjà réduite par l'app)
//   DELETE /api/photo?id=…  -> efface l'image, sauf si un vin de la cave s'en sert encore
// L'espace `etiquettes` (`etiquettes-apercu` pour les aperçus) est privé et créé tout seul au
// premier envoi : les photos ne se lisent que par cette fonction, avec le même code que la cave.

import { TABLE, withDb, cors, json, guard, dbFailed, options } from './_commun.js';

export function OPTIONS(request) {
  return options(request);
}

const BUCKET = process.env.VERCEL_ENV === 'production' ? 'etiquettes' : 'etiquettes-apercu';
const MAX_BYTES = 1024 * 1024; // l'app envoie environ 200 Ko

function storage(path, init = {}) {
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  // Les nouvelles clés (sb_secret_…) ne vont que dans « apikey » ; les anciennes aussi dans « Authorization ».
  const auth = key.startsWith('sb_') ? { apikey: key } : { apikey: key, authorization: `Bearer ${key}` };
  return fetch(new URL(`/storage/v1/${path}`, process.env.SUPABASE_URL), {
    ...init, headers: { ...auth, ...init.headers }, signal: AbortSignal.timeout(15000),
  });
}

// Vérifie le code, les réglages et l'identifiant ; renvoie { id } ou { denied }.
function check(request) {
  const denied = guard(request);
  if (denied) return { denied };
  if (!process.env.SUPABASE_URL || !(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    return { denied: json(request, 503, { error: 'Stockage des photos pas encore configuré.' }) };
  }
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!/^[a-z0-9-]{8,64}$/.test(id)) return { denied: json(request, 400, { error: 'Photo inconnue.' }) };
  return { id };
}

async function storageFailed(request, res) {
  const detail = await res.text().catch(() => '');
  console.error(`Stockage Supabase : ${res.status} ${detail}`);
  return json(request, 502, { error: `Stockage des photos indisponible (erreur ${res.status}).` });
}

function unreachable(request, e) {
  console.error('Stockage Supabase :', e);
  return json(request, 502, { error: 'Stockage des photos injoignable.' });
}

// Supabase répond parfois 400 avec le vrai code dans le texte pour un fichier ou un espace absent.
async function isMissing(res) {
  if (res.status === 404) return true;
  if (res.status !== 400) return false;
  const body = await res.clone().json().catch(() => ({}));
  return String(body.statusCode) === '404';
}

export async function GET(request) {
  const { id, denied } = check(request);
  if (denied) return denied;
  try {
    const res = await storage(`object/authenticated/${BUCKET}/${id}.jpg`);
    if (await isMissing(res)) return json(request, 404, { error: 'Photo absente.' });
    if (!res.ok) return storageFailed(request, res);
    return new Response(await res.arrayBuffer(), {
      headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...cors(request) },
    });
  } catch (e) {
    return unreachable(request, e);
  }
}

export async function PUT(request) {
  const { id, denied } = check(request);
  if (denied) return denied;
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_BYTES) return json(request, 413, { error: 'Photo trop lourde.' });
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return json(request, 400, { error: 'Photo illisible.' });
  const send = () => storage(`object/${BUCKET}/${id}.jpg`, {
    method: 'POST', headers: { 'content-type': 'image/jpeg', 'x-upsert': 'true' }, body: bytes,
  });
  try {
    let res = await send();
    if (await isMissing(res)) {
      const created = await storage('bucket', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false, file_size_limit: MAX_BYTES, allowed_mime_types: ['image/jpeg'] }),
      });
      if (!created.ok) console.error(`Création de l'espace ${BUCKET} : ${created.status} ${await created.text()}`);
      res = await send();
    }
    if (!res.ok) return storageFailed(request, res);
    return json(request, 200, { ok: true });
  } catch (e) {
    return unreachable(request, e);
  }
}

export async function DELETE(request) {
  const { id, denied } = check(request);
  if (denied) return denied;
  let used;
  try {
    [used] = await withDb((s) => s`select 1 from ${s(TABLE)} where deleted_at is null and data->'photo'->>'id' = ${id} limit 1`);
  } catch (e) {
    return dbFailed(request, e);
  }
  if (used) return json(request, 200, { ok: true, kept: true });
  try {
    const res = await storage(`object/${BUCKET}/${id}.jpg`, { method: 'DELETE' });
    if (!res.ok && !(await isMissing(res))) return storageFailed(request, res);
    return json(request, 200, { ok: true });
  } catch (e) {
    return unreachable(request, e);
  }
}
