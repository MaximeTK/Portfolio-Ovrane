import { NextRequest, NextResponse } from 'next/server';
import { relayerJson } from '@/lib/proxy';
import { corpsJson, corpsTropGrand } from '@/lib/origine';

// Liste blanche (méthode, chemin) des routes relayées telles quelles
const ROUTES = new Set([
  'POST auth/visitor',
  'POST auth/login',
  'POST auth/register',
  'POST auth/logout',
  'GET auth/compte',
  'POST auth/oubli',
  'POST auth/reinitialiser',
  'POST auth/verification',
  'POST auth/verifier',
  'POST auth/verifier-code',
  'POST auth/login/code',
  'POST auth/2fa/commencer',
  'POST auth/2fa/activer',
  'POST auth/2fa/desactiver',
  'POST auth/2fa/secours',
  'GET auth/sessions',
  'POST auth/sessions/fermer-tout',
  'POST auth/email',
  'DELETE auth/email',
  'POST auth/email/confirmer',
  'POST auth/email/annuler',
  'POST auth/pas-moi',
  'POST auth/supprimer',
  'GET auth/oauth/fournisseurs',
  'POST auth/oauth/debut',
  'POST auth/oauth/retour',
  'POST auth/oauth/lier',
  'POST auth/logiciel/autoriser',
  'GET admin/comptes',
  'POST auth/passage',
  'POST auth/mot-de-passe',
  'POST auth/pseudo',
  'POST auth/photo',
  'GET chat/history',
  'GET preferences',
  'POST preferences',
  'POST retours',
  'POST tracking/visit',
]);

// Routes à identifiant : une session, un fournisseur, un compte vu par un admin
const MOTIFS = [
  /^DELETE auth\/sessions\/[\w-]{1,64}$/,
  /^DELETE auth\/oauth\/(google|microsoft)$/,
  /^POST admin\/comptes\/[\w-]{1,64}\/(role|etat|verification)$/,
];

async function relayer(request: NextRequest, { params }: { params: Promise<{ chemin: string[] }> }) {
  const chemin = (await params).chemin.join('/');
  const route = `${request.method} ${chemin}`;
  if (!ROUTES.has(route) && !MOTIFS.some((motif) => motif.test(route))) {
    return NextResponse.json({ error: 'Route inconnue' }, { status: 404 });
  }
  let body: Record<string, unknown> | undefined;
  if (request.method === 'POST') {
    if (!corpsJson(request.headers)) return NextResponse.json({ error: 'Requête invalide' }, { status: 415 });
    if (corpsTropGrand(request.headers)) return NextResponse.json({ error: 'Requête trop grande' }, { status: 413 });
    body = await request.json().catch(() => ({}));
  }
  return relayerJson(request, `/api/${chemin}${request.nextUrl.search}`, {
    method: request.method,
    body,
  });
}

export { relayer as GET, relayer as POST, relayer as DELETE };
