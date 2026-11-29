/** Tests hors ligne de l'aide et des commentaires envoyés depuis Illusion */
import { base, appeler, avecBrevo, visiteur, fermer } from './simulation.js';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { Retour } from '../src/models/Retour.js';
import { ERROR_MESSAGES } from '../src/messages.js';

after(fermer);

// Les retours rangés, à la place de la collection
const retours = [];
Retour.create = async (doc) => {
  retours.push(doc);
  return doc;
};

const sha256 = (valeur) => crypto.createHash('sha256').update(valeur).digest('hex');
// Un compte Ovrane et une session ouverte pour lui
function compte(nom, extra = {}) {
  const user = { id: `c${crypto.randomBytes(8).toString('hex')}`, name: nom, nameNormalized: nom.toLowerCase(), email: `${nom.toLowerCase()}@exemple.fr`,
    emailVerifieLe: new Date(), ...extra };
  base.users.push(user);
  const jeton = crypto.randomBytes(32).toString('base64url');
  base.sessions.push({ _id: sha256(jeton), utilisateur: user.id, creeLe: new Date(), vuLe: new Date(), expireLe: new Date(Date.now() + 3600_000) });
  return { user, session: jeton };
}
const envoyer = (session, body) => appeler('/api/retours', { method: 'POST', session, body });

test('aide et commentaires : session d\'un compte exigée ; sorte connue, texte de 1 à 4 000 caractères ; rangés avec la page', async () => {
  assert.deepEqual((await envoyer(undefined, { sorte: 'aide', texte: 'Bonjour' })).json, { error: ERROR_MESSAGES.sessionRequired });
  const { session: passant } = await visiteur();
  assert.deepEqual((await envoyer(passant, { sorte: 'aide', texte: 'Bonjour' })).json, { error: ERROR_MESSAGES.illusionAccountRequired });

  const { user, session } = compte('Lise');
  for (const corps of [{ sorte: 'plainte', texte: 'Bonjour' }, { sorte: 'aide', texte: '   ' }, { sorte: 'aide', texte: 42 }, { sorte: 'aide', texte: 'x'.repeat(4001) }]) {
    const refus = await envoyer(session, corps);
    assert.deepEqual([refus.status, refus.json], [400, { error: ERROR_MESSAGES.retourInvalide }], JSON.stringify(corps).slice(0, 60));
  }
  assert.equal(retours.length, 0);

  assert.deepEqual((await envoyer(session, { sorte: 'aide', texte: '  Le CV ne part pas.\n', page: 'documents' })).json, { envoye: true });
  assert.deepEqual({ ...retours[0], date: undefined }, { compte: user.id, email: 'lise@exemple.fr', sorte: 'aide', texte: 'Le CV ne part pas.', page: 'documents', date: undefined });
  assert.ok(retours[0].date instanceof Date);
  // Une page qui n'est pas un nom de page d'Illusion ne se garde pas
  assert.equal((await envoyer(session, { sorte: 'commentaire', texte: 'x'.repeat(4000), page: '../admin?x=1' })).status, 200);
  assert.deepEqual([retours[1].sorte, retours[1].texte.length, retours[1].page], ['commentaire', 4000, '']);
});

test('aide et commentaires : chaque admin reçoit le texte échappé ; sans Brevo réglé, rien ne part et rien ne se dit', async () => {
  compte('Chef', { role: 'admin' });
  compte('Seconde', { role: 'admin' });
  const { session } = compte('Paul');
  await avecBrevo(async (mails) => {
    assert.equal((await envoyer(session, { sorte: 'commentaire', texte: '<b>Bravo</b>\nDeuxième ligne', page: 'mails' })).status, 200);
    const envois = await mails(2);
    assert.deepEqual(envois.map((e) => e.to[0].email).sort(), ['chef@exemple.fr', 'seconde@exemple.fr']);
    assert.equal(envois[0].subject, 'Commentaire de Paul');
    assert.match(envois[0].textContent, /^Paul \(paul@exemple\.fr\) écrit depuis la page mails :\n\n<b>Bravo<\/b>\nDeuxième ligne$/);
    assert.ok(envois[0].htmlContent.includes('&lt;b&gt;Bravo&lt;/b&gt;') && !envois[0].htmlContent.includes('<b>Bravo'), 'texte échappé');
  });

  const journal = [];
  const errorReel = console.error;
  console.error = (...args) => journal.push(args.join(' '));
  try {
    assert.equal((await envoyer(session, { sorte: 'aide', texte: 'Sans Brevo' })).status, 200);
    for (let i = 0; i < 50; i += 1) await new Promise((resolve) => setImmediate(resolve));
  } finally {
    console.error = errorReel;
  }
  assert.deepEqual(journal, []);
  assert.equal(retours.at(-1).texte, 'Sans Brevo', 'rangé quand même');
});

test('aide et commentaires : dix par heure et par compte, refus compris ; un autre compte n\'en souffre pas', async () => {
  const { session } = compte('Bavard');
  for (let i = 0; i < 9; i += 1) assert.equal((await envoyer(session, { sorte: 'commentaire', texte: `Message ${i}` })).status, 200, `envoi ${i}`);
  assert.equal((await envoyer(session, { sorte: 'commentaire', texte: '' })).status, 400);
  assert.deepEqual((await envoyer(session, { sorte: 'commentaire', texte: 'Un de trop' })).json, { error: ERROR_MESSAGES.tooManyRequests });
  assert.equal((await envoyer(compte('Calme').session, { sorte: 'aide', texte: 'Bonjour' })).status, 200);
});
