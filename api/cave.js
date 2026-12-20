// Sauvegarde en ligne de la cave (fonction Vercel).
// La cave entière est un seul fichier JSON privé dans Vercel Blob.
//   GET /api/cave  -> { wines, savedAt } (ou { wines: [] } si rien encore)
//   PUT /api/cave  <- { wines }        -> { savedAt }
// Chaque appel doit porter le code secret (en-tête x-cave-code), comparé à
// la variable d'environnement CAVE_CODE réglée dans Vercel.

import { get, put } from '@vercel/blob';
import { timingSafeEqual } from 'node:crypto';

// Les aperçus (branches) écrivent dans un fichier à part pour ne pas toucher la vraie cave.
const FILE = process.env.VERCEL_ENV === 'production' ? 'cave.json' : 'cave-apercu.json';

// L'app peut aussi tourner sur GitHub Pages : on l'autorise à appeler cette adresse.
const ALLOWED_ORIGINS = ['https://dridrimovitch.github.io'];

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

function checkCode(request) {
  const expected = process.env.CAVE_CODE || '';
  if (!expected) return 'not-configured';
  const given = Buffer.from(request.headers.get('x-cave-code') || '');
  const want = Buffer.from(expected);
  return given.length === want.length && timingSafeEqual(given, want) ? 'ok' : 'bad';
}

function guard(request) {
  const c = checkCode(request);
  if (c === 'not-configured') return json(request, 503, { error: 'Sauvegarde en ligne pas encore configurée (CAVE_CODE).' });
  if (c === 'bad') return json(request, 401, { error: 'Code incorrect.' });
  return null;
}

export function OPTIONS(request) {
  return new Response(null, { status: 204, headers: cors(request) });
}

export async function GET(request) {
  const denied = guard(request);
  if (denied) return denied;
  const file = await get(FILE, { access: 'private', useCache: false });
  if (!file || file.statusCode !== 200) return json(request, 200, { wines: [], savedAt: null });
  const data = JSON.parse(await new Response(file.stream).text());
  return json(request, 200, { wines: Array.isArray(data.wines) ? data.wines : [], savedAt: data.savedAt || null });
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
  if (!body || !Array.isArray(body.wines)) return json(request, 400, { error: 'Liste de vins attendue.' });
  const savedAt = new Date().toISOString();
  await put(FILE, JSON.stringify({ version: 1, savedAt, wines: body.wines }), {
    access: 'private',
    allowOverwrite: true,
    addRandomSuffix: false,
    contentType: 'application/json',
    cacheControlMaxAge: 60,
  });
  return json(request, 200, { savedAt });
}
