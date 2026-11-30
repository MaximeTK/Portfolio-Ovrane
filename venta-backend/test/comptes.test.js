/** Tests hors ligne des comptes : inscription, 2FA, admin, OAuth, logiciel */
import { base, appeler, avecBrevo, inscrire, octetsBase32, resoudre, fermer } from './simulation.js';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import http from 'http';
import { once } from 'node:events';
import bcrypt from 'bcryptjs';
import { VERSION_CONDITIONS } from '../src/services/comptes.js';
import { purger } from '../src/services/conservation.js';
import { codeTotp, nouveauxCodesSecours } from '../src/services/deuxiemeFacteur.js';
import { config } from '../src/config.js';
import { AVIS, ERROR_MESSAGES, MAILS } from '../src/messages.js';

// Faux Illusion : garde chaque appel de service, répond le statut réglé
const illusion = { recues: [], statut: 200 };
const fauxIllusion = http.createServer((req, res) => {
  const morceaux = [];
  req.on('data', (morceau) => morceaux.push(morceau));
  req.on('end', () => {
    illusion.recues.push({ url: req.url, headers: req.headers, corps: JSON.parse(Buffer.concat(morceaux).toString() || 'null') });
    res.writeHead(illusion.statut, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
});
fauxIllusion.listen(0, '127.0.0.1');
await once(fauxIllusion, 'listening');
after(() => {
  fermer();
  fauxIllusion.close();
});
// Secret partagé avec Illusion : il chiffre aussi les secrets TOTP
Object.assign(config.illusion, { secret: 'secret-illusion-de-test', url: `http://127.0.0.1:${fauxIllusion.address().port}` });

const UN_JOUR = 24 * 3600 * 1000;
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const sha256 = (valeur) => crypto.createHash('sha256').update(valeur).digest('hex');
const profil = (id) => base.users.find((user) => user.id === id);
const sessionEnBase = (jeton) => base.sessions.find((s) => s._id === sha256(jeton));
const pasActuel = () => Math.floor(Date.now() / 30_000);

// Compte avec mot de passe, haché à un coût réduit pour les tests
function compte(nom, motDePasse, extra = {}) {
  const user = { id: `c${crypto.randomBytes(8).toString('hex')}`, name: nom, nameNormalized: nom.toLowerCase(), email: `${nom.toLowerCase()}@exemple.fr`,
    passwordHash: bcrypt.hashSync(motDePasse, 4), visitCount: 2, messageCount: 0, conversations: [], ...extra };
  base.users.push(user);
  return user;
}
const connexion = (identifier, password, options = {}) => appeler('/api/auth/login', { method: 'POST', ...options, body: { identifier, password } });
const sessionDe = async (identifier, password) => (await connexion(identifier, password)).json.session.jeton;
const poster = (chemin, session, body = {}) => appeler(chemin, { method: 'POST', session, body });

// 2FA activée par les routes du compte ; clé et codes rendus
async function activer2fa(session) {
  const { secret } = (await poster('/api/auth/2fa/commencer', session)).json;
  const cle = octetsBase32(secret);
  const active = await poster('/api/auth/2fa/activer', session, { code: codeTotp(cle, pasActuel() - 1) });
  assert.equal(active.status, 200, JSON.stringify(active.json));
  return { cle, codesSecours: active.json.codesSecours, session: active.json.session.jeton };
}
const codeDe = (mail) => /valable 30 minutes : (\d{3}) (\d{3})/.exec(mail.textContent)?.slice(1).join('');
// Un code à 6 chiffres qui n'est pas celui-là
const autreCode = (code) => (code === '000000' ? '000001' : '000000');

test('inscription ouverte : conditions, adresse non jetable et preuve de travail exigées, compte en attente et sa session', async () => {
  await avecBrevo(async (mails) => {
    const corps = { email: 'ouvert@exemple.fr', password: 'un-mot-de-passe-long', conditions: true };
    const inscription = (body) => appeler('/api/auth/register', { method: 'POST', body: { ...corps, ...body } });
    for (const conditions of [undefined, false, 'true']) {
      assert.deepEqual((await inscription({ conditions })).json, { error: ERROR_MESSAGES.conditionsRequises }, String(conditions));
    }
    for (const email of ['lea@yopmail.com', 'lea@Mail.YOPMAIL.fr', 'lea@mailinator.com']) {
      assert.deepEqual((await inscription({ email })).json, { error: ERROR_MESSAGES.emailJetable }, email);
    }
    const refus = await inscription({});
    assert.deepEqual([refus.status, refus.json.error, refus.json.difficulte], [403, ERROR_MESSAGES.defiRequis, 4]);
    const solution = resoudre(refus.json);
    // Format du contrat sous « defi » ; celui des visiteurs, à plat, vaut aussi
    const cree = await inscription({ defi: { defi: refus.json.defi, solution } });
    assert.equal(cree.status, 200, JSON.stringify(cree.json));
    assert.deepEqual(cree.json.compte, { pseudo: 'ouvert', email: 'ouvert@exemple.fr', emailVerifie: false, role: 'utilisateur', etat: 'actif',
      deuxiemeFacteur: false, fournisseurs: [], motDePasse: true, emailEnAttente: null });
    assert.match(cree.json.session.jeton, /^[A-Za-z0-9_-]{43}$/);
    const ouvert = base.users.find((u) => u.email === 'ouvert@exemple.fr');
    assert.ok(ouvert.conditionsAccepteesLe instanceof Date);
    assert.equal(ouvert.conditionsVersion, VERSION_CONDITIONS);
    assert.match(VERSION_CONDITIONS, /^\d{4}-\d{2}-\d{2}$/, 'date en vigueur des conditions, AAAA-MM-JJ');
    assert.ok(Math.abs(ouvert.verifierAvantLe - Date.now() - 7 * UN_JOUR) < 60_000, 'supprimé dans 7 jours sans vérification');
    const resservi = await inscription({ email: 'autre-ouvert@exemple.fr', defi: refus.json.defi, solution });
    assert.equal(resservi.status, 403, 'un défi, un compte');

    const [mail] = await mails(1);
    assert.deepEqual([mail.to, mail.subject], [[{ email: 'ouvert@exemple.fr' }], MAILS.verification('ouvert', '', '').sujet]);
    assert.match(codeDe(mail), /^\d{6}$/);
    assert.match(mail.textContent, /\/connexion#verif=[A-Za-z0-9_-]{43}/);
    const demande = base.verifications.find((v) => v.utilisateur === ouvert.id);
    assert.ok(!JSON.stringify(demande).includes(codeDe(mail)), 'le code n\'est jamais gardé en clair');
  });
});

test('le nom donné à l\'inscription devient le pseudo, sans accents ; pris, il reçoit un suffixe', async () => {
  await avecBrevo(async () => {
    const corps = { password: 'un-mot-de-passe-long' };
    const premier = await inscrire({ ...corps, email: 'elodie@exemple.fr', nom: '  Élodie   Martin ' });
    assert.equal(premier.json.compte?.pseudo, 'Elodie Martin', JSON.stringify(premier.json));
    const second = await inscrire({ ...corps, email: 'elodie.bis@exemple.fr', nom: 'Élodie Martin' });
    assert.match(second.json.compte?.pseudo ?? '', /^Elodie Martin \d{4}$/, JSON.stringify(second.json));
    const sans = await inscrire({ ...corps, email: 'sans.nom@exemple.fr', nom: { pseudo: 'x' } });
    assert.equal(sans.json.compte?.pseudo, 'sansnom', JSON.stringify(sans.json));
  });
});

test('vérification par code : 5 essais, 30 minutes, un nouvel envoi annule l\'ancien ; renvois espacés d\'une minute, 3 par heure', async () => {
  await avecBrevo(async (mails) => {
    const inscrit = await inscrire({ email: 'codee@exemple.fr', password: 'un-mot-de-passe-long' });
    const session = inscrit.json.session.jeton;
    const premier = codeDe((await mails(1))[0]);
    const verifier = (code) => appeler('/api/auth/verifier-code', { method: 'POST', session, body: { code } });
    const renvoyer = () => appeler('/api/auth/verification', { method: 'POST', session });
    const vieillir = () => {
      base.verifications.find((v) => v.email === 'codee@exemple.fr').creeLe = new Date(Date.now() - 61_000);
    };
    assert.equal((await appeler('/api/auth/verifier-code', { method: 'POST', body: { code: premier } })).status, 401, 'session requise');

    const tot = await renvoyer();
    assert.deepEqual([tot.status, tot.json], [429, { error: ERROR_MESSAGES.verificationTropTot }]);
    vieillir();
    assert.deepEqual((await renvoyer()).json, { envoye: true });
    const second = codeDe((await mails(2))[1]);
    if (second !== premier) assert.deepEqual((await verifier(premier)).json, { error: ERROR_MESSAGES.codeInvalide }, 'le nouvel envoi annule l\'ancien');
    const demande = base.verifications.find((v) => v.email === 'codee@exemple.fr');
    demande.essais = 0;
    for (let i = 0; i < 5; i += 1) assert.equal((await verifier(autreCode(second))).status, 400);
    assert.deepEqual((await verifier(second)).json, { error: ERROR_MESSAGES.codeInvalide }, 'cinq essais par code');

    vieillir();
    await renvoyer();
    const troisieme = codeDe((await mails(3))[2]);
    const dernier = base.verifications.find((v) => v.email === 'codee@exemple.fr');
    dernier.codeExpireLe = new Date(Date.now() - 1000);
    assert.equal((await verifier(troisieme)).status, 400, 'au-delà de 30 minutes');
    dernier.codeExpireLe = new Date(Date.now() + 60_000);
    const verifie = await verifier(` ${troisieme.slice(0, 3)} ${troisieme.slice(3)} `);
    assert.equal(verifie.json.compte.emailVerifie, true);
    assert.equal((await appeler('/api/auth/compte', { session })).json.compte.emailVerifie, true);
    assert.equal((await renvoyer()).status, 429, 'trois renvois par heure');
  });
});

test('conservation : un compte jamais vérifié part à son échéance, ses sessions aussi ; vérifié, dans son délai ou d\'avant, il reste', async () => {
  const maintenant = Date.now();
  const passe = new Date(maintenant - UN_JOUR);
  base.users.push(
    { id: 'cjamais01', email: 'jamais@exemple.fr', verifierAvantLe: passe, lastVisit: new Date() },
    { id: 'cverifie01', email: 'verifie@exemple.fr', verifierAvantLe: passe, emailVerifieLe: new Date(), lastVisit: new Date() },
    { id: 'cdelai01', email: 'delai@exemple.fr', verifierAvantLe: new Date(maintenant + UN_JOUR), lastVisit: new Date() },
    { id: 'cancien01', email: 'ancien@exemple.fr', lastVisit: new Date() },
  );
  base.sessions.push({ _id: 'session-jamais', utilisateur: 'cjamais01', creeLe: new Date(), vuLe: new Date(), expireLe: new Date(maintenant + UN_JOUR) });
  const bilan = await purger(maintenant);
  assert.equal(profil('cjamais01'), undefined);
  for (const id of ['cverifie01', 'cdelai01', 'cancien01']) assert.ok(profil(id), id);
  assert.ok(!base.sessions.some((s) => s.utilisateur === 'cjamais01'));
  assert.equal(bilan.nonVerifiesSupprimes, 1);
});

// Un code à 6 chiffres hors de la fenêtre de l'horloge
const codeFaux = (cle) => {
  const fenetre = [-1, 0, 1].map((ecart) => codeTotp(cle, pasActuel() + ecart));
  return ['000000', '111111', '222222', '333333'].find((code) => !fenetre.includes(code));
};

test('connexion en deux étapes : code de l\'application ou de secours, servi une fois, cinq essais, cinq minutes ; le code collé passe encore', async () => {
  compte('Eve', 'mot-de-passe-d-eve');
  const { cle, codesSecours } = await activer2fa(await sessionDe('eve@exemple.fr', 'mot-de-passe-d-eve'));
  const etape = async () => {
    const res = await connexion('eve@exemple.fr', 'mot-de-passe-d-eve');
    assert.deepEqual([res.status, Object.keys(res.json).sort()], [200, ['deuxiemeFacteur', 'etape']]);
    return res.json.etape;
  };
  const code = (e, c) => poster('/api/auth/login/code', undefined, { etape: e, code: c });

  const premiere = await etape();
  assert.deepEqual((await code(premiere, codeFaux(cle))).json, { error: ERROR_MESSAGES.codeIncorrect });
  const entree = await code(premiere, codeTotp(cle, pasActuel()));
  assert.equal(entree.status, 200, JSON.stringify(entree.json));
  assert.deepEqual(Object.keys(entree.json).sort(), ['activeUserId', 'appareil', 'compte', 'reply', 'session', 'userProfile', 'voix'], 'comme la connexion');
  assert.equal(entree.json.compte.deuxiemeFacteur, true);
  assert.ok(sessionEnBase(entree.json.session.jeton).preuveLe instanceof Date, 'session prouvée');
  assert.deepEqual((await code(premiere, codesSecours[0])).json, { error: ERROR_MESSAGES.etapeInvalide }, 'une étape sert une fois');

  assert.equal((await code(await etape(), codesSecours[0].toLowerCase().replace('-', ' '))).status, 200, 'code de secours, tapé à la main');
  assert.deepEqual((await code(await etape(), codesSecours[0])).json, { error: ERROR_MESSAGES.codeIncorrect }, 'un code de secours sert une fois');
  const usee = await etape();
  for (let i = 0; i < 5; i += 1) await code(usee, 'AAAAA-AAAAA');
  assert.deepEqual((await code(usee, codesSecours[1])).json, { error: ERROR_MESSAGES.etapeInvalide }, 'cinq essais par étape');
  const echue = await etape();
  base.jetons.find((j) => j._id === sha256(echue)).expireLe = new Date(Date.now() - 1000);
  assert.deepEqual((await code(echue, codesSecours[1])).json, { error: ERROR_MESSAGES.etapeInvalide }, 'cinq minutes');

  const colle = await connexion('eve@exemple.fr', `mot-de-passe-d-eve${codeTotp(cle, pasActuel() + 1)}`);
  assert.equal(colle.status, 200, 'ancien client : code collé, session aussitôt');
  assert.ok(colle.json.session.jeton);
});

test('étape du code : dix codes ratés par compte et par quart d\'heure, toutes étapes et IP confondues ; un compte sans mot de passe ne fait pas d\'erreur', async () => {
  compte('Kim', 'mot-de-passe-de-kim');
  const { cle } = await activer2fa(await sessionDe('kim@exemple.fr', 'mot-de-passe-de-kim'));
  const etape = async () => (await connexion('kim@exemple.fr', 'mot-de-passe-de-kim')).json.etape;
  const code = (e, c) => poster('/api/auth/login/code', undefined, { etape: e, code: c });
  for (let i = 0; i < 2; i += 1) {
    const e = await etape();
    for (let j = 0; j < 5; j += 1) assert.equal((await code(e, codeFaux(cle))).status, 401);
  }
  assert.equal((await code(await etape(), codeTotp(cle, pasActuel()))).status, 429, 'même juste, au-delà de dix échecs');

  compte('Sanskim', 'inutile-mot-de-passe', { passwordHash: null, deuxiemeFacteur: { activeLe: new Date() } });
  assert.equal((await connexion('sanskim@exemple.fr', 'nimporte-quoi-123456')).status, 401);
});

test('code exigé : le mot de passe juste n\'ouvre ni session ni marque d\'appareil avant le code', async () => {
  const theo = compte('Theo', 'mot-de-passe-de-theo');
  const { cle } = await activer2fa(await sessionDe('theo@exemple.fr', 'mot-de-passe-de-theo'));
  const sessions = () => base.sessions.filter((s) => s.utilisateur === theo.id).length;
  const avant = sessions();
  const etape = await connexion('theo@exemple.fr', 'mot-de-passe-de-theo');
  assert.deepEqual([etape.status, Object.keys(etape.json).sort()], [200, ['deuxiemeFacteur', 'etape']], 'ni session ni appareil');
  assert.equal(sessions(), avant, 'aucune session en base avant le code');
  const entree = await poster('/api/auth/login/code', undefined, { etape: etape.json.etape, code: codeTotp(cle, pasActuel()) });
  assert.ok(entree.json.session.jeton && entree.json.appareil.jeton, JSON.stringify(entree.json));
  assert.equal(sessions(), avant + 1);
});

test('double authentification commencée, jamais activée : la connexion ne demande aucun code', async () => {
  const tess = compte('Tess', 'mot-de-passe-de-tess');
  const session = await sessionDe('tess@exemple.fr', 'mot-de-passe-de-tess');
  assert.equal((await poster('/api/auth/2fa/commencer', session)).status, 200);
  assert.ok(profil(tess.id).deuxiemeFacteur.attente && !profil(tess.id).deuxiemeFacteur.activeLe, 'secret en attente seulement');
  const res = await connexion('tess@exemple.fr', 'mot-de-passe-de-tess');
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.ok(res.json.session.jeton && !('etape' in res.json) && !('deuxiemeFacteur' in res.json), 'la session, sans étape du code');
  assert.equal(res.json.compte.deuxiemeFacteur, false);
});

test('inscription par l\'adresse seule : pseudo tiré de sa partie locale, valide et unique, modifiable ensuite', async () => {
  compte('Lina', 'mot-de-passe-de-lina');
  // Pseudo d'avant renommé : l'identifiant né de lui reste pris
  base.users.push({ id: sha256('name:yvon').slice(0, 16), name: 'Yvon Renomme', nameNormalized: 'yvon renomme', email: 'yvon@ancien.fr' });
  const pseudos = {};
  for (const email of ['Lina@exemple.org', 'yvon@exemple.fr', 'Élodie.Martin+ovrane@exemple.fr', `${'a'.repeat(30)}@exemple.fr`, '+++@exemple.fr', 'choix@exemple.fr']) {
    const inscrit = await inscrire({ email, password: 'un-mot-de-passe-long', ...(email.startsWith('choix') ? { pseudo: 'Choisi' } : {}) });
    assert.equal(inscrit.status, 200, `${email} ${JSON.stringify(inscrit.json)}`);
    pseudos[email] = inscrit.json.compte.pseudo;
    assert.match(pseudos[email], /^[a-zA-Z0-9\s\-_]{1,25}$/, email);
  }
  assert.match(pseudos['Lina@exemple.org'], /^Lina \d{4}$/, 'pris par un autre compte : un suffixe court');
  assert.match(pseudos['yvon@exemple.fr'], /^yvon \d{4}$/);
  assert.deepEqual([pseudos['Élodie.Martin+ovrane@exemple.fr'], pseudos[`${'a'.repeat(30)}@exemple.fr`], pseudos['+++@exemple.fr'], pseudos['choix@exemple.fr']],
    ['ElodieMartinovrane', 'a'.repeat(20), 'Ovrane', 'choix'], 'sans accents ni signes, 20 caractères au plus ; un pseudo donné ne compte pas');
  const ids = base.users.filter((u) => u.email?.endsWith('@exemple.org') || u.email?.startsWith('yvon@')).map((u) => u.id);
  assert.equal(new Set(ids).size, ids.length, 'chaque compte a son identifiant');
  const session = (await connexion('choix@exemple.fr', 'un-mot-de-passe-long')).json.session.jeton;
  assert.deepEqual((await poster('/api/auth/pseudo', session, { pseudo: 'Mon Choix' })).json, { pseudo: 'Mon Choix' });
});

test('double authentification depuis le compte : QR en SVG, dix codes de secours hachés, avis et journal ; renouvelée ou coupée avec mot de passe et code, jamais pour un admin', async () => {
  await avecBrevo(async (mails) => {
    const zed = compte('Zed', 'mot-de-passe-de-zed');
    const session = await sessionDe('zed@exemple.fr', 'mot-de-passe-de-zed');
    const commence = await poster('/api/auth/2fa/commencer', session);
    assert.match(commence.json.qr, /^data:image\/svg\+xml;base64,/);
    assert.match(Buffer.from(commence.json.qr.split(',')[1], 'base64').toString(), /^<svg[\s\S]*<\/svg>\s*$/);
    assert.match(commence.json.secret, /^[A-Z2-7]{32}$/);
    const cle = octetsBase32(commence.json.secret);
    assert.deepEqual((await poster('/api/auth/2fa/activer', session, { code: codeFaux(cle) })).json, { error: ERROR_MESSAGES.codeIncorrect });
    const active = await appeler('/api/auth/2fa/activer', { method: 'POST', session, headers: { 'User-Agent': CHROME }, body: { code: codeTotp(cle, pasActuel()) } });
    const codes = active.json.codesSecours;
    assert.equal(new Set(codes).size, 10);
    assert.ok(codes.every((c) => /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/.test(c)), codes.join());
    assert.equal(profil(zed.id).deuxiemeFacteur.secours.length, 10);
    assert.ok(codes.every((c) => !JSON.stringify(profil(zed.id)).includes(c.replace('-', ''))), 'jamais en clair');
    assert.deepEqual((await appeler('/api/auth/compte', { session })).json, { compte: null }, 'les sessions d\'avant sont fermées');
    const neuve = active.json.session.jeton;
    assert.equal((await appeler('/api/auth/compte', { session: neuve })).json.compte.deuxiemeFacteur, true);
    const [avis] = await mails(1);
    assert.equal(avis.subject, AVIS.deuxiemeFacteurActive.sujet);
    assert.match(avis.textContent, /\/connexion#pas-moi=[A-Za-z0-9_-]{43}/);
    const ligne = base.journal.find((l) => l.compte === zed.id && l.action === 'deuxieme-facteur-active');
    assert.deepEqual([ligne.auteur, ligne.appareil], [zed.id, 'Chrome · Windows']);
    assert.match(ligne.ip, /^10\.0\./);

    assert.deepEqual((await poster('/api/auth/2fa/secours', neuve)).json, { error: ERROR_MESSAGES.preuveRequise, preuve: true }, 'session récente : pas assez');
    const renouveles = (await poster('/api/auth/2fa/secours', neuve, { motDePasse: 'mot-de-passe-de-zed', code: codes[0] })).json.codesSecours;
    assert.equal(renouveles.length, 10);
    const ancien = await poster('/api/auth/2fa/desactiver', neuve, { motDePasse: 'mot-de-passe-de-zed', code: codes[1] });
    assert.deepEqual(ancien.json, { error: ERROR_MESSAGES.preuveInvalide, preuve: true }, 'les anciens codes ne valent plus');
    assert.deepEqual((await poster('/api/auth/2fa/desactiver', neuve, { motDePasse: 'mot-de-passe-de-zed', code: renouveles[0] })).json, { deuxiemeFacteur: false });
    assert.equal(profil(zed.id).deuxiemeFacteur, undefined);
    assert.deepEqual((await mails(3)).slice(1).map((m) => m.subject), [AVIS.codesSecours.sujet, AVIS.deuxiemeFacteurDesactive.sujet]);

    Object.assign(profil(zed.id), { role: 'admin', deuxiemeFacteur: { activeLe: new Date() } });
    const secours = await nouveauxCodesSecours(zed.id);
    assert.deepEqual((await poster('/api/auth/2fa/desactiver', neuve, { motDePasse: 'mot-de-passe-de-zed', code: secours[0] })).json, { error: ERROR_MESSAGES.deuxiemeFacteurAdmin });
  });
});

test('preuve récente : dix minutes après la connexion, le mot de passe est redemandé et reprouve la session ; un passage du logiciel ne prouve rien', async () => {
  const ana = compte('Ana', 'mot-de-passe-d-ana');
  const session = await sessionDe('ana@exemple.fr', 'mot-de-passe-d-ana');
  const commencer = (body) => poster('/api/auth/2fa/commencer', session, body);
  assert.equal((await commencer()).status, 200, 'connectée à l\'instant');
  sessionEnBase(session).preuveLe = new Date(Date.now() - 11 * 60_000);
  assert.deepEqual((await commencer()).json, { error: ERROR_MESSAGES.preuveRequise, preuve: true });
  assert.deepEqual((await commencer({ motDePasse: 'mauvais-mot-de-passe' })).json, { error: ERROR_MESSAGES.preuveInvalide, preuve: true });
  assert.equal((await commencer({ motDePasse: 'mot-de-passe-d-ana' })).status, 200);
  assert.ok(Date.now() - sessionEnBase(session).preuveLe < 5000, 'la session est reprouvée');
  assert.equal((await commencer()).status, 200);

  const passage = crypto.randomBytes(32).toString('base64url');
  base.passages.push({ _id: sha256(passage), utilisateur: ana.id, creeLe: new Date(), expireLe: new Date(Date.now() + 60_000) });
  const logiciel = (await poster('/api/auth/passage', undefined, { passage })).json.session.jeton;
  assert.deepEqual([sessionEnBase(logiciel).appareil, sessionEnBase(logiciel).preuveLe], ['Ovrane.exe', undefined]);
  assert.deepEqual((await poster('/api/auth/2fa/commencer', logiciel)).json, { error: ERROR_MESSAGES.preuveRequise, preuve: true });
  // Cinq preuves ratées par quart d'heure : la suivante refusée, même juste
  for (let i = 0; i < 2; i += 1) await commencer({ motDePasse: 'mauvais-mot-de-passe' });
  assert.equal((await commencer({ motDePasse: 'mot-de-passe-d-ana' })).status, 429);
});

test('mot de passe : « actuel » et le code à part, ou collé par un ancien client ; sans mot de passe, la session récente en pose un', async () => {
  compte('Yan', 'mot-de-passe-de-yan');
  const { cle, session } = await activer2fa(await sessionDe('yan@exemple.fr', 'mot-de-passe-de-yan'));
  const changer = (body, s) => poster('/api/auth/mot-de-passe', s, body);
  const vieille = () => new Date(Date.now() - 11 * 60_000);
  sessionEnBase(session).preuveLe = vieille();
  assert.deepEqual((await changer({ actuel: 'mot-de-passe-de-yan', nouveau: 'deuxieme-mot-de-yan' }, session)).json,
    { error: ERROR_MESSAGES.preuveInvalide, preuve: true }, 'double authentification : le code manque');
  const aPart = await changer({ actuel: 'mot-de-passe-de-yan', nouveau: 'deuxieme-mot-de-yan', code: codeTotp(cle, pasActuel()) }, session);
  assert.equal(aPart.json.change, true, JSON.stringify(aPart.json));
  const suivante = aPart.json.session.jeton;
  sessionEnBase(suivante).preuveLe = vieille();
  const colle = await changer({ actuel: `deuxieme-mot-de-yan${codeTotp(cle, pasActuel() + 1)}`, nouveau: 'troisieme-mot-de-yan' }, suivante);
  assert.equal(colle.json.change, true, 'code collé');

  const sans = compte('Sansmot', 'inutile-mot-de-passe', { passwordHash: null, fournisseurs: { google: { sub: 'google-sub-sansmot' } } });
  const pose = await changer({ actuel: '', nouveau: 'premier-mot-de-passe' }, sessionPour(sans.id));
  assert.equal(pose.json.change, true);
  assert.ok(profil(sans.id).passwordHash.startsWith('$2'));
  assert.equal((await changer({ actuel: '', nouveau: 'second-mot-de-passe' }, sessionPour(sans.id, vieille()))).status, 401, 'session ancienne : preuve requise');
});

// Session posée en base comme après une connexion, prouvée à cette date
function sessionPour(utilisateur, preuveLe = new Date()) {
  const jeton = crypto.randomBytes(32).toString('base64url');
  base.sessions.push({ _id: sha256(jeton), utilisateur, preuveLe, creeLe: new Date(), vuLe: new Date(), expireLe: new Date(Date.now() + UN_JOUR) });
  return jeton;
}
// Admin vérifié, double authentification active, et sa session prouvée
const admin = (nom) => {
  const user = compte(nom, `mot-de-passe-de-${nom.toLowerCase()}`, { emailVerifieLe: new Date(), role: 'admin', deuxiemeFacteur: { activeLe: new Date() } });
  return { user, session: sessionPour(user.id) };
};

test('admin : rôle et double authentification exigés, relus à chaque requête ; comptes cherchés à la lettre et paginés', async () => {
  const chef = compte('Chef', 'mot-de-passe-du-chef', { emailVerifieLe: new Date() });
  const session = sessionPour(chef.id);
  const liste = (q = '', page = 1) => appeler(`/api/admin/comptes?q=${encodeURIComponent(q)}&page=${page}`, { session });
  assert.deepEqual([(await liste()).status, (await liste()).json], [403, { error: ERROR_MESSAGES.adminRequis }]);
  profil(chef.id).role = 'admin';
  assert.deepEqual((await liste()).json, { error: ERROR_MESSAGES.adminDeuxiemeFacteur });
  profil(chef.id).deuxiemeFacteur = { activeLe: new Date() };
  assert.equal((await liste()).status, 200);
  assert.equal((await appeler('/api/admin/comptes')).status, 401, 'session requise');

  for (let i = 0; i < 55; i += 1) {
    base.users.push({ id: `cpage${i}`, name: `Page${i}`, nameNormalized: `page${i}`, email: `page${i}@liste.fr`, createdAt: new Date(Date.now() - i * 1000),
      lastVisit: new Date(), ...(i === 0 ? { emailVerifieLe: new Date(), role: 'admin', etat: 'suspendu' } : {}) });
  }
  base.users.push({ id: 'vliste', name: null, lastVisit: new Date() });
  const premiere = (await liste('LISTE.fr')).json;
  assert.deepEqual([premiere.total, premiere.comptes.length], [55, 50]);
  assert.deepEqual(premiere.comptes[0], { id: 'cpage0', pseudo: 'Page0', email: 'page0@liste.fr', creeLe: premiere.comptes[0].creeLe,
    derniereConnexion: premiere.comptes[0].derniereConnexion, emailVerifie: true, deuxiemeFacteur: false, role: 'admin', etat: 'suspendu' });
  assert.ok(!Number.isNaN(Date.parse(premiere.comptes[0].creeLe)));
  assert.deepEqual((await liste('liste.fr', 2)).json.comptes.map((c) => c.id), ['cpage50', 'cpage51', 'cpage52', 'cpage53', 'cpage54']);
  assert.equal((await liste('page1')).json.total, 11, 'par pseudo');
  assert.equal((await liste('.*')).json.total, 0, 'saisie prise à la lettre');
  assert.ok(!(await liste()).json.comptes.some((c) => c.id === 'vliste'), 'jamais un visiteur');
  profil(chef.id).role = 'utilisateur';
  assert.equal((await liste()).status, 403, 'accès retiré : refusé aussitôt');
});

test('admin : rôle donné sur preuve à une adresse prouvée, le dernier admin reste ; suspension qui ferme les sessions et refuse la connexion ; journal et avis', async () => {
  await avecBrevo(async (mails) => {
    const { user: chef, session } = admin('Patron');
    const lou = compte('Loup', 'mot-de-passe-du-loup', { emailVerifieLe: new Date() });
    const brut = compte('Brut', 'mot-de-passe-du-brut');
    const geste = (id, sorte, body, s = session) => poster(`/api/admin/comptes/${id}/${sorte}`, s, body);
    assert.equal((await geste(lou.id, 'role', { role: 'roi' })).status, 400);
    assert.deepEqual([(await geste('cinconnu', 'role', { role: 'admin' })).status], [404]);
    assert.deepEqual((await geste(brut.id, 'role', { role: 'admin' })).json, { error: ERROR_MESSAGES.adresseNonVerifiee });
    assert.deepEqual((await geste(lou.id, 'role', { role: 'admin' }, sessionPour(chef.id, new Date(Date.now() - 11 * 60_000)))).json,
      { error: ERROR_MESSAGES.preuveRequise, preuve: true }, 'preuve de plus de 10 minutes');
    assert.deepEqual((await geste(lou.id, 'role', { role: 'admin' })).json, { id: lou.id, role: 'admin' });
    assert.equal(profil(lou.id).role, 'admin');
    const [avis] = await mails(1);
    assert.deepEqual([avis.to, avis.subject], [[{ email: 'loup@exemple.fr' }], AVIS.roleAdmin.sujet]);
    assert.ok(!avis.textContent.includes('pas-moi'), 'geste d\'un admin : pas de « Ce n\'était pas moi »');
    const ligne = base.journal.find((l) => l.compte === lou.id && l.action === 'role-admin');
    assert.equal(ligne.auteur, chef.id);

    assert.deepEqual((await geste(lou.id, 'role', { role: 'utilisateur' })).json, { id: lou.id, role: 'utilisateur' });
    for (const { id } of base.users.filter((u) => u.role === 'admin' && u.id !== chef.id)) profil(id).role = 'utilisateur';
    assert.deepEqual((await geste(chef.id, 'role', { role: 'utilisateur' })).json, { error: ERROR_MESSAGES.dernierAdmin });
    assert.deepEqual((await geste(chef.id, 'etat', { etat: 'suspendu' })).json, { error: ERROR_MESSAGES.adminNonSuspendu });

    const sessionLou = await sessionDe('loup@exemple.fr', 'mot-de-passe-du-loup');
    assert.equal((await geste(lou.id, 'etat', { etat: 'gele' })).status, 400);
    assert.deepEqual((await geste(lou.id, 'etat', { etat: 'suspendu' })).json, { id: lou.id, etat: 'suspendu' });
    assert.deepEqual((await appeler('/api/auth/compte', { session: sessionLou })).json, { compte: null }, 'sessions fermées');
    const refus = await connexion('loup@exemple.fr', 'mot-de-passe-du-loup');
    assert.deepEqual([refus.status, refus.json], [403, { error: ERROR_MESSAGES.compteSuspendu }]);
    assert.equal((await connexion('loup@exemple.fr', 'mauvais-mot-de-passe')).status, 401, 'la suspension ne se lit qu\'avec le bon mot de passe');
    assert.deepEqual((await geste(lou.id, 'etat', { etat: 'actif' })).json, { id: lou.id, etat: 'actif' });
    assert.equal((await connexion('loup@exemple.fr', 'mot-de-passe-du-loup')).status, 200);
    assert.deepEqual(base.journal.filter((l) => l.compte === lou.id).map((l) => l.action), ['role-admin', 'role-utilisateur', 'compte-suspendu', 'compte-reactive']);

    assert.deepEqual((await geste(lou.id, 'verification', {})).json, { error: ERROR_MESSAGES.dejaVerifiee });
    assert.deepEqual((await geste(brut.id, 'verification', {})).json, { envoye: true });
    const envois = await mails(5);
    assert.deepEqual(envois.slice(1, 4).map((m) => m.subject), [AVIS.roleUtilisateur.sujet, AVIS.compteSuspendu.sujet, AVIS.compteReactive.sujet]);
    assert.deepEqual([envois[4].to, envois[4].subject], [[{ email: 'brut@exemple.fr' }], MAILS.verification('', '', '').sujet]);
    assert.equal((await geste(brut.id, 'verification', {})).status, 429, 'une minute d\'écart');
  });
});

test('commande admin : une adresse prouvée devient admin, journalisée « serveur » ; inconnue ou non vérifiée refusée', async () => {
  const { nommerAdmin } = await import('../src/services/comptes.js');
  assert.equal(await nommerAdmin('personne@exemple.fr'), 'inconnu');
  const futur = compte('Futur', 'mot-de-passe-du-futur');
  assert.equal(await nommerAdmin(' FUTUR@exemple.fr'), 'non-verifie');
  assert.equal(profil(futur.id).role, undefined);
  profil(futur.id).emailVerifieLe = new Date();
  assert.equal(await nommerAdmin('futur@exemple.fr'), 'nomme');
  assert.equal(profil(futur.id).role, 'admin');
  const ligne = base.journal.find((l) => l.compte === futur.id);
  assert.deepEqual([ligne.action, ligne.auteur, ligne.ip, ligne.appareil], ['role-admin', 'serveur', null, 'serveur']);
  assert.equal(await nommerAdmin('futur@exemple.fr'), 'deja');
  // Sans adresse, la commande s'arrête avant toute connexion à la base
  const { execFile } = await import('child_process');
  const sortie = await new Promise((resolve) => execFile(process.execPath, ['scripts/admin.js'], { cwd: new URL('..', import.meta.url), env: process.env, encoding: 'utf8' },
    (error, stdout, stderr) => resolve({ status: error?.code ?? 0, stderr })));
  assert.deepEqual([sortie.status, sortie.stderr.trim()], [1, 'Usage : npm run admin -- <e-mail>']);
});

test('sessions : chacune avec son appareil, sa création, sa dernière vue et la courante ; une fermée, ou toutes les autres', async () => {
  const { libelleAppareil } = await import('../src/services/comptes.js');
  for (const [ua, attendu] of [
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 Edg/128.0.0.0', 'Edge · Windows'],
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36', 'Chrome · Android'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15', 'Safari · macOS'],
    ['node', 'Appareil inconnu'], [undefined, 'Appareil inconnu']]) assert.equal(libelleAppareil(ua), attendu, ua);

  const ivo = compte('Ivo', 'mot-de-passe-d-ivo');
  const autre = compte('Autrui', 'mot-de-passe-d-autrui');
  const ouvrir = async (ua) => (await connexion('ivo@exemple.fr', 'mot-de-passe-d-ivo', { headers: { 'User-Agent': ua } })).json.session.jeton;
  const s1 = await ouvrir(CHROME);
  const s2 = await ouvrir('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1');
  const s3 = await ouvrir('Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0');
  const sAutre = await sessionDe('autrui@exemple.fr', 'mot-de-passe-d-autrui');
  sessionEnBase(s2).vuLe = new Date(Date.now() - UN_JOUR);
  sessionEnBase(s3).vuLe = new Date(Date.now() - 3600_000);

  const liste = (await appeler('/api/auth/sessions', { session: s1 })).json;
  assert.deepEqual(liste.map((s) => s.appareil), ['Chrome · Windows', 'Firefox · Linux', 'Safari · iOS'], 'la plus récemment vue d\'abord');
  assert.deepEqual(Object.keys(liste[0]).sort(), ['appareil', 'courante', 'creeLe', 'id', 'vuLe']);
  assert.deepEqual(liste.filter((s) => s.courante).map((s) => s.id), [sha256(s1)]);
  assert.ok(!JSON.stringify(liste).includes(s1), 'jamais le jeton lui-même');

  const fermer = (id, session = s1) => appeler(`/api/auth/sessions/${id}`, { method: 'DELETE', session });
  assert.deepEqual([(await fermer(sha256(sAutre))).status], [404], 'jamais la session d\'un autre compte');
  assert.ok(await appeler('/api/auth/compte', { session: sAutre }).then((r) => r.json.compte));
  assert.deepEqual((await fermer(sha256(s2))).json, { ferme: true });
  assert.deepEqual((await appeler('/api/auth/compte', { session: s2 })).json, { compte: null });
  assert.deepEqual((await poster('/api/auth/sessions/fermer-tout', s1)).json, { fermees: 1 });
  assert.deepEqual((await appeler('/api/auth/compte', { session: s3 })).json, { compte: null });
  assert.deepEqual((await appeler('/api/auth/sessions', { session: s1 })).json.map((s) => s.courante), [true]);
  assert.deepEqual((await fermer(sha256(s1))).json, { ferme: true, deconnexion: true }, 'la courante : déconnexion');
  assert.equal((await appeler('/api/auth/sessions', { session: s1 })).status, 401);
  assert.deepEqual(base.journal.filter((l) => l.compte === ivo.id).map((l) => l.action), ['session-fermee', 'sessions-fermees', 'session-fermee']);
  assert.ok(profil(autre.id));
});

// Illusion injoignable le temps d'un appel
async function sansIllusion(appel) {
  const url = config.illusion.url;
  config.illusion.url = 'http://127.0.0.1:1';
  try {
    return await appel();
  } finally {
    config.illusion.url = url;
  }
}

test('changement d\'adresse : lien d\'une heure à la nouvelle, Illusion renomme d\'abord, sinon rien ne change ; l\'ancienne peut annuler 7 jours', async () => {
  await avecBrevo(async (mails) => {
    const max = compte('Maxou', 'mot-de-passe-de-maxou', { emailVerifieLe: new Date() });
    const session = await sessionDe('maxou@exemple.fr', 'mot-de-passe-de-maxou');
    const demander = (body) => poster('/api/auth/email', session, body);
    assert.deepEqual((await demander({ nouvelle: 'pas-une-adresse' })).json, { error: ERROR_MESSAGES.emailInvalid });
    assert.deepEqual((await demander({ nouvelle: 'maxou@yopmail.com' })).json, { error: ERROR_MESSAGES.emailJetable });
    assert.deepEqual((await demander({ nouvelle: ' MAXOU@exemple.fr ' })).json, { error: ERROR_MESSAGES.emailIdentique });
    sessionEnBase(session).preuveLe = new Date(Date.now() - 11 * 60_000);
    assert.deepEqual((await demander({ nouvelle: 'neuve@exemple.fr' })).json, { error: ERROR_MESSAGES.preuveRequise, preuve: true });
    assert.deepEqual((await demander({ nouvelle: 'Neuve@Exemple.fr', motDePasse: 'mot-de-passe-de-maxou' })).json, { envoye: true, emailEnAttente: 'neuve@exemple.fr' });
    assert.equal((await appeler('/api/auth/compte', { session })).json.compte.emailEnAttente, 'neuve@exemple.fr');
    const [lien] = await mails(1);
    assert.deepEqual([lien.to, lien.subject], [[{ email: 'neuve@exemple.fr' }], MAILS.changementEmail('', '').sujet]);
    const jeton = /\/connexion#email=([A-Za-z0-9_-]{43})/.exec(lien.textContent)[1];
    assert.ok(Math.abs(base.jetons.find((j) => j._id === sha256(jeton)).expireLe - Date.now() - 3600_000) < 60_000, 'une heure');

    const confirmer = () => poster('/api/auth/email/confirmer', undefined, { jeton });
    const recues = illusion.recues.length;
    assert.deepEqual((await sansIllusion(confirmer)).json, { error: ERROR_MESSAGES.illusionUnavailable });
    illusion.statut = 500;
    assert.deepEqual((await confirmer()).json, { error: ERROR_MESSAGES.illusionRefus });
    illusion.statut = 200;
    assert.equal(profil(max.id).email, 'maxou@exemple.fr', 'Illusion sans suite : rien ne change');
    assert.deepEqual((await confirmer()).json, { confirme: true, email: 'neuve@exemple.fr' });
    const renomme = illusion.recues.at(-1);
    assert.equal(illusion.recues.length, recues + 2);
    assert.deepEqual([renomme.url, renomme.headers['x-ovrane-service'], renomme.headers['x-ovrane-utilisateur'], renomme.headers['x-ovrane-compte'], renomme.corps],
      ['/api/compte/renommer', 'secret-illusion-de-test', 'maxou@exemple.fr', max.id, { nouvelle: 'neuve@exemple.fr' }]);
    assert.deepEqual([profil(max.id).email, profil(max.id).emailEnAttente], ['neuve@exemple.fr', undefined]);
    assert.equal((await appeler('/api/auth/compte', { session })).json.compte.email, 'neuve@exemple.fr', 'les sessions restent ouvertes');
    assert.deepEqual((await confirmer()).json, { error: ERROR_MESSAGES.lienInvalide }, 'usage unique');
    assert.equal((await connexion('neuve@exemple.fr', 'mot-de-passe-de-maxou')).status, 200);

    const avis = (await mails(2))[1];
    assert.deepEqual([avis.to, avis.subject], [[{ email: 'maxou@exemple.fr' }], MAILS.emailChange('', '', '').sujet]);
    const annulation = /\/connexion#annuler-email=([A-Za-z0-9_-]{43})/.exec(avis.textContent)[1];
    assert.ok(Math.abs(base.jetons.find((j) => j._id === sha256(annulation)).expireLe - Date.now() - 7 * UN_JOUR) < 60_000, 'sept jours');
    const annuler = () => poster('/api/auth/email/annuler', undefined, { jeton: annulation });
    assert.equal((await sansIllusion(annuler)).status, 503);
    assert.deepEqual((await annuler()).json, { annule: true, deconnexion: true });
    assert.deepEqual([illusion.recues.at(-1).headers['x-ovrane-utilisateur'], illusion.recues.at(-1).corps], ['neuve@exemple.fr', { nouvelle: 'maxou@exemple.fr' }]);
    assert.equal(profil(max.id).email, 'maxou@exemple.fr');
    assert.deepEqual((await appeler('/api/auth/compte', { session })).json, { compte: null }, 'toutes les sessions fermées');
    assert.deepEqual(base.journal.filter((l) => l.compte === max.id).map((l) => l.action), ['email-change', 'email-annule']);
  });
});

test('changement d\'adresse : une adresse prise reçoit un avis sans que la réponse le dise ; un changement en attente s\'abandonne', async () => {
  await avecBrevo(async (mails) => {
    const alpha = compte('Alpha', 'mot-de-passe-d-alpha');
    compte('Beta', 'mot-de-passe-de-beta');
    const session = await sessionDe('alpha@exemple.fr', 'mot-de-passe-d-alpha');
    assert.deepEqual((await poster('/api/auth/email', session, { nouvelle: 'beta@exemple.fr' })).json, { envoye: true, emailEnAttente: 'beta@exemple.fr' });
    const [mail] = await mails(1);
    assert.deepEqual([mail.to, mail.subject], [[{ email: 'beta@exemple.fr' }], MAILS.emailDejaPris('').sujet]);
    assert.ok(!mail.textContent.includes('#email='), 'aucun lien vers une adresse prise');
    assert.equal(base.jetons.filter((j) => j.utilisateur === alpha.id && j.nature === 'email').length, 0);
    assert.deepEqual((await appeler('/api/auth/email', { method: 'DELETE', session })).json, { emailEnAttente: null });
    assert.equal((await appeler('/api/auth/compte', { session })).json.compte.emailEnAttente, null);
  });
});

test('« Ce n\'était pas moi » : chaque avis porte son lien, qui ferme toutes les sessions et envoie un lien de réinitialisation, une seule fois', async () => {
  await avecBrevo(async (mails) => {
    compte('Pia', 'mot-de-passe-de-pia');
    const autre = await sessionDe('pia@exemple.fr', 'mot-de-passe-de-pia');
    const change = await poster('/api/auth/mot-de-passe', await sessionDe('pia@exemple.fr', 'mot-de-passe-de-pia'), { actuel: 'mot-de-passe-de-pia', nouveau: 'nouveau-mot-de-pia' });
    const neuve = change.json.session.jeton;
    const [avis] = await mails(1);
    const jeton = /\/connexion#pas-moi=([A-Za-z0-9_-]{43})/.exec(avis.textContent)[1];
    assert.equal((await appeler('/api/auth/compte', { session: autre })).json.compte, null, 'le changement a déjà fermé les autres');
    assert.ok((await appeler('/api/auth/compte', { session: neuve })).json.compte);
    assert.deepEqual((await poster('/api/auth/pas-moi', undefined, { jeton })).json, { envoye: true, deconnexion: true });
    assert.deepEqual((await appeler('/api/auth/compte', { session: neuve })).json, { compte: null });
    const reinit = (await mails(2))[1];
    assert.deepEqual([reinit.to, reinit.subject], [[{ email: 'pia@exemple.fr' }], MAILS.reinitialisation('', '').sujet]);
    assert.deepEqual((await poster('/api/auth/pas-moi', undefined, { jeton })).json, { error: ERROR_MESSAGES.lienInvalide }, 'une seule fois');
  });
});

test('« Ce n\'était pas moi » : les fournisseurs rattachés ces 7 derniers jours sont détachés et journalisés ; sans aucun moyen restant, le lien suffit', async () => {
  await avecBrevo(async (mails) => {
    // Lien « Ce n'était pas moi » posé en base comme par un avis
    const lienPour = (utilisateur) => {
      const jeton = crypto.randomBytes(32).toString('base64url');
      base.jetons.push({ _id: sha256(jeton), nature: 'pas-moi', utilisateur, essais: 0, creeLe: new Date(), expireLe: new Date(Date.now() + UN_JOUR) });
      return jeton;
    };
    const ugo = compte('Ugo', 'mot-de-passe-d-ugo', { fournisseurs: { google: { sub: 'google-sub-ugo', lieLe: new Date(Date.now() - 2 * UN_JOUR) },
      microsoft: { sub: 'ms-sub-ugo', lieLe: new Date(Date.now() - 10 * UN_JOUR) } } });
    assert.deepEqual((await poster('/api/auth/pas-moi', undefined, { jeton: lienPour(ugo.id) })).json, { envoye: true, deconnexion: true });
    assert.deepEqual(Object.keys(profil(ugo.id).fournisseurs), ['microsoft'], 'rattaché il y a 10 jours : gardé');
    assert.deepEqual(base.journal.filter((l) => l.compte === ugo.id).map((l) => l.action), ['pas-moi', 'pas-moi-detache-google']);

    const vic = compte('Vic', 'inutile-mot-de-passe', { passwordHash: null, fournisseurs: { google: { sub: 'google-sub-vic', lieLe: new Date() } } });
    assert.deepEqual((await poster('/api/auth/pas-moi', undefined, { jeton: lienPour(vic.id) })).json, { envoye: true, deconnexion: true });
    assert.deepEqual([profil(vic.id).fournisseurs, profil(vic.id).passwordHash], [{}, null], 'ni mot de passe ni fournisseur');
    const envois = await mails(2);
    assert.deepEqual(envois.map((m) => m.to[0].email).sort(), ['ugo@exemple.fr', 'vic@exemple.fr']);
    assert.ok(envois.every((m) => m.subject === MAILS.reinitialisation('', '').sujet && /#reinit=/.test(m.textContent)), 'le lien de réinitialisation');
  });
});

test('suppression : Illusion d\'abord, sinon rien ne part ; puis le compte, ses sessions et ses jetons, et un e-mail ; le dernier admin reste', async () => {
  await avecBrevo(async (mails) => {
    const rex = compte('Rex', 'mot-de-passe-de-rex', { emailVerifieLe: new Date() });
    const session = await sessionDe('rex@exemple.fr', 'mot-de-passe-de-rex');
    const autre = await sessionDe('rex@exemple.fr', 'mot-de-passe-de-rex');
    base.jetons.push({ _id: 'jeton-de-rex', nature: 'pas-moi', utilisateur: rex.id, expireLe: new Date(Date.now() + UN_JOUR) });
    base.retours.push({ _id: 'retour-de-rex', compte: rex.id, sorte: 'aide', texte: 'Au secours', date: new Date() });
    const supprimer = (body) => poster('/api/auth/supprimer', session, body);
    assert.equal((await sansIllusion(supprimer)).status, 503);
    illusion.statut = 500;
    assert.equal((await supprimer()).status, 502);
    illusion.statut = 200;
    assert.ok(profil(rex.id), 'Illusion sans suite : le compte reste');
    sessionEnBase(session).preuveLe = new Date(Date.now() - 11 * 60_000);
    assert.deepEqual((await supprimer()).json, { error: ERROR_MESSAGES.preuveRequise, preuve: true });
    assert.deepEqual((await supprimer({ motDePasse: 'mot-de-passe-de-rex' })).json, { supprime: true, deconnexion: true });
    assert.deepEqual([illusion.recues.at(-1).url, illusion.recues.at(-1).headers['x-ovrane-utilisateur']], ['/api/compte/supprimer', 'rex@exemple.fr']);
    assert.equal(profil(rex.id), undefined);
    assert.ok(!base.sessions.some((s) => s.utilisateur === rex.id) && !base.jetons.some((j) => j.utilisateur === rex.id));
    assert.ok(!base.retours.some((r) => r.compte === rex.id), 'ses messages d\'aide partent avec lui');
    assert.equal((await appeler('/api/auth/compte', { session: autre })).json.compte, null);
    const [mail] = await mails(1);
    assert.deepEqual([mail.to, mail.subject], [[{ email: 'rex@exemple.fr' }], MAILS.compteSupprime('').sujet]);

    const { user: seul, session: sessionAdmin } = admin('Unique');
    for (const user of base.users) if (user.role === 'admin' && user.id !== seul.id) user.role = 'utilisateur';
    assert.deepEqual((await poster('/api/auth/supprimer', sessionAdmin)).json, { error: ERROR_MESSAGES.dernierAdmin });
  });
});

// Google et Microsoft simulés : découverte, clés publiques, échange du code
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const TENANT = '72f988bf-86f1-41af-91ab-2d7cd011db47';
const SIMULES = {
  google: { emetteur: 'https://accounts.google.com', decouverte: 'https://accounts.google.com/.well-known/openid-configuration',
    autorisation: 'https://accounts.google.com/o/oauth2/v2/auth', jeton: 'https://oauth2.googleapis.com/token', cles: 'https://www.googleapis.com/oauth2/v3/certs' },
  microsoft: { emetteur: 'https://login.microsoftonline.com/{tenantid}/v2.0', decouverte: 'https://login.microsoftonline.com/common/v2.0/.well-known/openid-configuration',
    autorisation: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', jeton: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    cles: 'https://login.microsoftonline.com/common/discovery/v2.0/keys' },
};
// Identité du prochain échange de code, nonce attendu, demandes reçues
const fournisseur = { identite: {}, nonce: '', recus: [], alterer: false };
const b64 = (objet) => Buffer.from(JSON.stringify(objet)).toString('base64url');
function jetonIdentite(claims) {
  const signe = `${b64({ alg: 'RS256', kid: 'cle-de-test', typ: 'JWT' })}.${b64(claims)}`;
  const signature = crypto.sign('sha256', Buffer.from(fournisseur.alterer ? `${signe}x` : signe), privateKey).toString('base64url');
  return `${signe}.${signature}`;
}
const json = (corps) => new Response(JSON.stringify(corps), { status: 200, headers: { 'Content-Type': 'application/json' } });
const fetchAvant = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const adresse = String(url?.url ?? url);
  for (const [nom, s] of Object.entries(SIMULES)) {
    if (adresse === s.decouverte) {
      return json({ issuer: s.emetteur, authorization_endpoint: s.autorisation, token_endpoint: s.jeton, jwks_uri: s.cles, response_types_supported: ['code'],
        subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'], code_challenge_methods_supported: ['S256'],
        ...(nom === 'google' ? { authorization_response_iss_parameter_supported: true } : {}) });
    }
    if (adresse === s.cles) return json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'cle-de-test', alg: 'RS256', use: 'sig' }] });
    if (adresse === s.jeton) {
      const corps = Object.fromEntries(new URLSearchParams(String(init.body)));
      fournisseur.recus.push({ nom, corps });
      const maintenant = Math.floor(Date.now() / 1000);
      const iss = nom === 'google' ? s.emetteur : `https://login.microsoftonline.com/${TENANT}/v2.0`;
      return json({ access_token: 'acces-de-test', token_type: 'Bearer', expires_in: 3600, id_token: jetonIdentite({ iss, aud: corps.client_id, iat: maintenant,
        exp: maintenant + 600, nonce: fournisseur.nonce, ...(nom === 'microsoft' ? { tid: TENANT } : {}), ...fournisseur.identite }) });
    }
  }
  return fetchAvant(url, init);
};
Object.assign(config.oauth, { google: { id: 'client-google', secret: 'secret-google' }, microsoft: { id: 'client-microsoft', secret: 'secret-microsoft' } });

// Début chez le fournisseur, puis son retour avec l'identité donnée
async function passerPar(nom, identite, { mode = 'connexion', conditions = false, session } = {}) {
  const debut = await poster('/api/auth/oauth/debut', session, { fournisseur: nom, mode, conditions });
  assert.equal(debut.status, 200, JSON.stringify(debut.json));
  const url = new URL(debut.json.url);
  Object.assign(fournisseur, { nonce: url.searchParams.get('nonce'), identite });
  const retour = await poster('/api/auth/oauth/retour', session, { fournisseur: nom, code: `code-${crypto.randomBytes(4).toString('hex')}`, state: url.searchParams.get('state') });
  return { url, retour };
}
const CONNEXION = ['activeUserId', 'appareil', 'compte', 'reply', 'session', 'userProfile', 'voix'];

test('Google et Microsoft : proposés selon leurs variables ; début avec PKCE S256, état et nonce gardés 10 minutes', async () => {
  const avant = structuredClone(config.oauth);
  try {
    Object.assign(config.oauth, { google: { id: 'client-google', secret: '' }, microsoft: { id: '', secret: '' } });
    assert.deepEqual((await appeler('/api/auth/oauth/fournisseurs')).json, []);
    config.oauth.google.secret = 'secret-google';
    assert.deepEqual((await appeler('/api/auth/oauth/fournisseurs')).json, ['google']);
    assert.deepEqual((await poster('/api/auth/oauth/debut', undefined, { fournisseur: 'microsoft', mode: 'connexion' })).json, { error: ERROR_MESSAGES.oauthInconnu });
  } finally {
    Object.assign(config.oauth, avant);
  }
  assert.deepEqual((await appeler('/api/auth/oauth/fournisseurs')).json, ['google', 'microsoft']);
  assert.equal((await poster('/api/auth/oauth/debut', undefined, { fournisseur: 'google', mode: 'autre' })).status, 400);
  assert.equal((await poster('/api/auth/oauth/debut', undefined, { fournisseur: 'google', mode: 'rattacher' })).status, 401, 'rattacher : session requise');

  const { url } = (await poster('/api/auth/oauth/debut', undefined, { fournisseur: 'google', mode: 'connexion' })).json;
  const demande = new URL(url);
  assert.equal(`${demande.origin}${demande.pathname}`, SIMULES.google.autorisation);
  const p = Object.fromEntries(demande.searchParams);
  assert.deepEqual([p.client_id, p.redirect_uri, p.response_type, p.scope, p.code_challenge_method], ['client-google', `${config.siteUrl}/auth/google/retour`, 'code',
    'openid email profile', 'S256']);
  assert.match(p.state, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(p.nonce && p.code_challenge);
  const etat = base.jetons.find((j) => j._id === sha256(p.state));
  assert.deepEqual([etat.nature, etat.donnees.fournisseur, etat.donnees.nonce, etat.donnees.conditions], ['oauth', 'google', p.nonce, false]);
  assert.ok(Math.abs(etat.expireLe - Date.now() - 10 * 60_000) < 5000, 'dix minutes');
  assert.equal(crypto.createHash('sha256').update(etat.donnees.verificateur).digest('base64url'), p.code_challenge);
});

test('Google : compte neuf déjà vérifié avec les conditions, sinon 409 ; connexion par le même compte ; état, nonce et signature vérifiés', async () => {
  const identite = { sub: 'google-sub-lea', email: 'Lea.Google@Exemple.fr', email_verified: true, name: 'Léa Martin' };
  const sans = (await passerPar('google', identite)).retour;
  assert.deepEqual([sans.status, sans.json], [409, { error: ERROR_MESSAGES.oauthSansCompte, erreur: ERROR_MESSAGES.oauthSansCompte }]);
  assert.ok(!base.users.some((u) => u.email === 'lea.google@exemple.fr'));

  const { url, retour } = await passerPar('google', identite, { conditions: true });
  assert.equal(retour.status, 200, JSON.stringify(retour.json));
  assert.deepEqual(Object.keys(retour.json).sort(), CONNEXION, 'comme une connexion');
  assert.deepEqual(retour.json.compte, { pseudo: 'Lea Martin', email: 'lea.google@exemple.fr', emailVerifie: true, role: 'utilisateur', etat: 'actif',
    deuxiemeFacteur: false, fournisseurs: ['google'], motDePasse: false, emailEnAttente: null });
  const lea = base.users.find((u) => u.email === 'lea.google@exemple.fr');
  assert.deepEqual([lea.passwordHash, lea.fournisseurs.google.sub, lea.verifierAvantLe], [null, 'google-sub-lea', undefined]);
  assert.ok(lea.conditionsAccepteesLe instanceof Date);
  assert.equal(lea.conditionsVersion, VERSION_CONDITIONS);
  const { corps } = fournisseur.recus.at(-1);
  assert.deepEqual([corps.grant_type, corps.redirect_uri, corps.client_id, corps.client_secret], ['authorization_code', `${config.siteUrl}/auth/google/retour`,
    'client-google', 'secret-google']);
  assert.equal(crypto.createHash('sha256').update(corps.code_verifier).digest('base64url'), url.searchParams.get('code_challenge'), 'PKCE');
  assert.ok(sessionEnBase(retour.json.session.jeton).preuveLe instanceof Date, 'une connexion par le fournisseur prouve la session');

  const encore = (await passerPar('google', identite)).retour;
  assert.deepEqual([encore.status, encore.json.activeUserId, encore.json.compte.email], [200, lea.id, 'lea.google@exemple.fr'], 'connexion directe');

  const rejouer = await poster('/api/auth/oauth/retour', undefined, { fournisseur: 'google', code: 'code-x', state: url.searchParams.get('state') });
  assert.deepEqual(rejouer.json, { error: ERROR_MESSAGES.oauthInvalide }, 'un état sert une fois');
  const debut = new URL((await poster('/api/auth/oauth/debut', undefined, { fournisseur: 'google', mode: 'connexion' })).json.url);
  assert.equal((await poster('/api/auth/oauth/retour', undefined, { fournisseur: 'microsoft', code: 'code-x', state: debut.searchParams.get('state') })).status, 400,
    'l\'état lie son fournisseur');
  fournisseur.alterer = true;
  try {
    assert.deepEqual((await passerPar('google', identite)).retour.json, { error: ERROR_MESSAGES.oauthInvalide }, 'signature fausse');
  } finally {
    fournisseur.alterer = false;
  }
  const debutNonce = new URL((await poster('/api/auth/oauth/debut', undefined, { fournisseur: 'google', mode: 'connexion' })).json.url);
  Object.assign(fournisseur, { nonce: 'un-autre-nonce', identite });
  assert.equal((await poster('/api/auth/oauth/retour', undefined, { fournisseur: 'google', code: 'code-y', state: debutNonce.searchParams.get('state') })).status, 400,
    'nonce vérifié');
});

test('Google : un pseudo quitté par un compte renommé garde son identifiant ; le compte neuf prend un suffixe', async () => {
  const ancien = crypto.createHash('sha256').update('name:zoe durand').digest('hex').slice(0, 16);
  base.users.push({ id: ancien, name: 'Zoe Renommee', nameNormalized: 'zoe renommee', email: 'zoe.ancienne@exemple.fr', emailVerifieLe: new Date() });
  const identite = { sub: 'google-sub-zoe', email: 'zoe.neuve@exemple.fr', email_verified: true, name: 'Zoé Durand' };
  const { retour } = await passerPar('google', identite, { conditions: true });
  assert.equal(retour.status, 200, JSON.stringify(retour.json));
  assert.match(retour.json.compte.pseudo, /^Zoe Durand \d{4}$/);
  assert.notEqual(retour.json.activeUserId, ancien);
});

test('adresse déjà inscrite : le mot de passe Ovrane, une fois, rattache le fournisseur ; avec la double authentification, par l\'étape du code', async () => {
  await avecBrevo(async (mails) => {
    const nina = compte('Nina', 'mot-de-passe-de-nina');
    const { retour } = await passerPar('google', { sub: 'google-sub-nina', email: 'nina@exemple.fr', email_verified: true, name: 'Nina' });
    assert.deepEqual(Object.keys(retour.json).sort(), ['email', 'lier']);
    assert.equal(retour.json.email, 'nina@exemple.fr');
    const lier = (motDePasse) => poster('/api/auth/oauth/lier', undefined, { jeton: retour.json.lier, motDePasse });
    assert.deepEqual((await lier('mauvais-mot-de-passe')).json, { error: ERROR_MESSAGES.invalidCredentials });
    assert.equal(profil(nina.id).fournisseurs, undefined, 'rien n\'est rattaché sans le mot de passe');
    const lie = await lier('mot-de-passe-de-nina');
    assert.deepEqual(Object.keys(lie.json).sort(), CONNEXION);
    assert.deepEqual([lie.json.compte.fournisseurs, lie.json.compte.emailVerifie], [['google'], true], 'adresse garantie : prouvée du même coup');
    assert.equal((await lier('mot-de-passe-de-nina')).status, 400, 'une seule fois');
    const [avis] = await mails(1);
    assert.equal(avis.subject, AVIS.fournisseurRattache('Google').sujet);
    assert.ok(base.journal.some((l) => l.compte === nina.id && l.action === 'rattache-google'));

    const oto = compte('Oto', 'mot-de-passe-d-oto');
    const { cle } = await activer2fa(await sessionDe('oto@exemple.fr', 'mot-de-passe-d-oto'));
    const liaison = (await passerPar('microsoft', { sub: 'ms-sub-oto', email: 'oto@exemple.fr', name: 'Oto' })).retour.json;
    const etape = (await poster('/api/auth/oauth/lier', undefined, { jeton: liaison.lier, motDePasse: 'mot-de-passe-d-oto' })).json;
    assert.deepEqual(Object.keys(etape).sort(), ['deuxiemeFacteur', 'etape']);
    assert.equal(profil(oto.id).fournisseurs, undefined, 'le rattachement attend le code');
    const fin = await poster('/api/auth/login/code', undefined, { etape: etape.etape, code: codeTotp(cle, pasActuel()) });
    assert.deepEqual([Object.keys(fin.json).sort(), fin.json.compte.fournisseurs], [CONNEXION, ['microsoft']]);
    const connexion2fa = (await passerPar('microsoft', { sub: 'ms-sub-oto', email: 'oto@exemple.fr', name: 'Oto' })).retour.json;
    assert.deepEqual(Object.keys(connexion2fa).sort(), ['deuxiemeFacteur', 'etape'], 'le fournisseur ne dispense pas du code');

    compte('Sansmdp', 'inutile-mot-de-passe', { passwordHash: null, fournisseurs: { google: { sub: 'google-sub-sansmdp' } } });
    const autre = (await passerPar('microsoft', { sub: 'ms-sub-sansmdp', email: 'sansmdp@exemple.fr', name: 'X' })).retour;
    assert.deepEqual([autre.status, autre.json], [409, { error: ERROR_MESSAGES.oauthAutreMethode }]);
  });
});

test('rattacher un fournisseur : la preuve des gestes sensibles, mot de passe (et code) ou session prouvée depuis moins de 10 minutes', async () => {
  compte('Remi', 'mot-de-passe-de-remi');
  const session = await sessionDe('remi@exemple.fr', 'mot-de-passe-de-remi');
  const debut = (body) => poster('/api/auth/oauth/debut', session, { fournisseur: 'google', mode: 'rattacher', ...body });
  assert.ok((await debut()).json.url, 'connecté à l\'instant');
  sessionEnBase(session).preuveLe = new Date(Date.now() - 11 * 60_000);
  assert.deepEqual((await debut()).json, { error: ERROR_MESSAGES.preuveRequise, preuve: true });
  assert.deepEqual((await debut({ motDePasse: 'mauvais-mot-de-passe' })).json, { error: ERROR_MESSAGES.preuveInvalide, preuve: true });
  assert.ok((await debut({ motDePasse: 'mot-de-passe-de-remi' })).json.url);
  assert.ok((await debut()).json.url, 'la session est reprouvée');
  assert.ok((await poster('/api/auth/oauth/debut', undefined, { fournisseur: 'google', mode: 'connexion' })).json.url, 'se connecter ne demande rien');
});

test('Microsoft : adresse non garantie, compte en attente et e-mail de vérification ; rattacher depuis le compte ; détacher, jamais le dernier moyen', async () => {
  await avecBrevo(async (mails) => {
    const { retour } = await passerPar('microsoft', { sub: 'ms-sub-paul', email: 'paul@entreprise.fr', name: 'Paul' }, { conditions: true });
    assert.equal(retour.status, 200, JSON.stringify(retour.json));
    assert.deepEqual([retour.json.compte.emailVerifie, retour.json.compte.fournisseurs], [false, ['microsoft']]);
    const paul = base.users.find((u) => u.email === 'paul@entreprise.fr');
    assert.ok(paul.verifierAvantLe instanceof Date, 'supprimé dans 7 jours sans preuve');
    assert.equal(paul.conditionsVersion, VERSION_CONDITIONS);
    const [mail] = await mails(1);
    assert.deepEqual([mail.to, mail.subject], [[{ email: 'paul@entreprise.fr' }], MAILS.verification('', '', '').sujet]);
    const session = retour.json.session.jeton;

    const rattache = (await passerPar('google', { sub: 'google-sub-paul', email: 'paul@gmail.com', email_verified: true, name: 'Paul' }, { mode: 'rattacher', session })).retour;
    assert.deepEqual(rattache.json, { rattache: true });
    assert.deepEqual(Object.keys(profil(paul.id).fournisseurs).sort(), ['google', 'microsoft']);
    const pris = (await passerPar('google', { sub: 'google-sub-lea', email: 'x@gmail.com', email_verified: true, name: 'X' }, { mode: 'rattacher', session })).retour;
    assert.deepEqual([pris.status, pris.json], [409, { error: ERROR_MESSAGES.oauthAutreCompte }], 'déjà rattaché à un autre compte');
    const debut = new URL((await poster('/api/auth/oauth/debut', session, { fournisseur: 'google', mode: 'rattacher' })).json.url);
    Object.assign(fournisseur, { nonce: debut.searchParams.get('nonce'), identite: { sub: 'google-sub-autre', email: 'y@gmail.com', email_verified: true } });
    const ailleurs = await poster('/api/auth/oauth/retour', sessionPour('cailleurs'), { fournisseur: 'google', code: 'code-z', state: debut.searchParams.get('state') });
    assert.deepEqual([ailleurs.status, ailleurs.json], [400, { error: ERROR_MESSAGES.oauthInvalide }], 'retour dans une autre session');

    const detacher = (nom) => appeler(`/api/auth/oauth/${nom}`, { method: 'DELETE', session });
    assert.equal((await detacher('apple')).status, 404);
    assert.deepEqual((await detacher('google')).json, { fournisseurs: ['microsoft'] });
    assert.deepEqual((await detacher('microsoft')).json, { error: ERROR_MESSAGES.dernierMoyen });
    assert.deepEqual(Object.keys(profil(paul.id).fournisseurs), ['microsoft']);
    assert.deepEqual(base.journal.filter((l) => l.compte === paul.id).map((l) => l.action), ['rattache-google', 'detache-google']);
  });
});

test('Ovrane.exe par le navigateur : code de 2 minutes gardé haché, lié au défi PKCE et au compte ; compte actif et adresse prouvée exigés', async () => {
  const { default: mongoose } = await import('mongoose');
  const { AutorisationLogiciel } = await import('../src/models/AutorisationLogiciel.js');
  assert.equal(AutorisationLogiciel.collection.collectionName, 'autorisations_logiciel');
  assert.equal(AutorisationLogiciel.schema.indexes().find(([champs]) => champs.expireLe === 1)?.[1].expireAfterSeconds, 0);

  const _id = new mongoose.Types.ObjectId();
  const lia = compte('Lia', 'mot-de-passe-de-lia', { _id, emailVerifieLe: new Date() });
  const session = sessionPour(lia.id);
  const challenge = crypto.createHash('sha256').update(crypto.randomBytes(48).toString('base64url')).digest('base64url');
  const autoriser = (body, s = session) => poster('/api/auth/logiciel/autoriser', s, body);
  assert.equal((await autoriser({ challenge, appareil: 'PC' }, null)).status, 401);
  for (const faux of ['court', `${challenge}x`, `${challenge.slice(0, 42)}=`, 42, undefined]) {
    assert.deepEqual((await autoriser({ challenge: faux, appareil: 'PC' })).json, { error: ERROR_MESSAGES.logicielInvalide }, String(faux));
  }
  const { code } = (await autoriser({ challenge, appareil: '  PC-Léa\u0007 ' })).json;
  assert.match(code, /^[A-Za-z0-9_-]{32}$/);
  const doc = base.autorisations.at(-1);
  assert.deepEqual(Object.keys(doc).sort(), ['appareil', 'challenge', 'codeHash', 'compte', 'creeLe', 'expireLe', 'utilise']);
  assert.deepEqual([doc.codeHash, doc.challenge, doc.compte, doc.appareil, doc.utilise], [sha256(code), challenge, _id, 'PC-Léa', false]);
  assert.equal(doc.expireLe - doc.creeLe, 120_000);
  assert.ok(!JSON.stringify(base.autorisations).includes(code), 'le code jamais en clair');
  assert.ok(base.journal.some((l) => l.compte === lia.id && l.action === 'logiciel-autorise'));

  delete profil(lia.id).emailVerifieLe;
  assert.deepEqual((await autoriser({ challenge, appareil: 'PC' })).json, { error: ERROR_MESSAGES.illusionEmailNonVerifie });
  Object.assign(profil(lia.id), { emailVerifieLe: new Date(), etat: 'suspendu' });
  assert.deepEqual((await autoriser({ challenge, appareil: 'PC' })).json, { error: ERROR_MESSAGES.compteSuspendu });
});
