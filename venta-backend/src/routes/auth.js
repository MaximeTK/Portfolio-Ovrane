/** Authentification : visiteur, inscription, connexion, oubli, compte */
import crypto from 'crypto';
import fs from 'fs';
import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { Passage } from '../models/Passage.js';
import { Session } from '../models/Session.js';
import { Jeton } from '../models/Jeton.js';
import { creerSession, empreinte, estJeton, lireSession, oublierComptes, revoquerSession } from '../services/sessions.js';
import { demanderReinitialisation, reinitialiser } from '../services/reinitialisation.js';
import { demanderVerification, dernierEnvoi, verifier, verifierCode } from '../services/verification.js';
import { PROFIL } from '../services/utilisateurs.js';
import { defiResolu, nouveauDefi } from '../services/defi.js';
import { appareilDe } from '../services/appareils.js';
import { codeValide, facteurValide } from '../services/deuxiemeFacteur.js';
import { accueil, bienvenue, compteVu, connecter, creerJeton, domaineJetable, emailValide, essayerJeton, exigerPreuve, identifiant, journaliser,
  lierFournisseur, neuf, ouvrirSession, parPreuve, prevenir, PROJECTION_COMPTE, SEPT_JOURS, sessionRecue, VERSION_CONDITIONS } from '../services/comptes.js';
import { calculBorne, sendError, limite, requireSession } from '../http.js';
import { AVIS, ERROR_MESSAGES } from '../messages.js';
import * as log from '../log.js';

const QUINZE_MINUTES = 15 * 60 * 1000;
const CINQ_MINUTES = 5 * 60 * 1000;
// Comparé quand le compte n'existe pas : la réponse prend le même temps
const HASH_FACTICE = '$2b$12$0L1gLi8C8ektlGfx8x6i3eeeWUWee6wpIA9Yn3PDcvG/i/M3lACEe';

// Mots de passe courants (SecLists, MIT), lus une fois, en minuscules
const COURANTS = new Set(fs.readFileSync(new URL('../mots-de-passe-courants.txt', import.meta.url), 'utf8')
  .split(/\r?\n/).filter((ligne) => ligne && !ligne.startsWith('#')));
// 12 caractères dont 5 différents (CNIL 2022-100) ; bcrypt ne lit que 72 octets
// Rend le message du refus, vide pour un mot de passe accepté
const motDePasseValide = (motDePasse) => {
  if (typeof motDePasse !== 'string' || motDePasse.length < 12 || Buffer.byteLength(motDePasse) > 72
    || new Set(motDePasse).size < 5) return ERROR_MESSAGES.passwordLength;
  return COURANTS.has(motDePasse.toLowerCase()) ? ERROR_MESSAGES.passwordCourant : '';
};
// Photo du compte : un carré réduit par le site, JPEG, PNG ou WebP
const PHOTO = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const PHOTO_MAX = 90 * 1024;
const SIGNATURES = { jpeg: [0xff, 0xd8, 0xff], png: [0x89, 0x50, 0x4e, 0x47] };
const imageValide = (octets, type) => (type === 'webp'
  ? octets.toString('latin1', 0, 4) === 'RIFF' && octets.toString('latin1', 8, 12) === 'WEBP'
  : SIGNATURES[type].every((octet, i) => octets[i] === octet));

async function reprendreVisiteur(req, res, next) {
  try {
    const session = await lireSession(sessionRecue(req));
    const courant = session && await User.findOne({ id: session.utilisateur }, PROFIL).lean();
    if (courant) return res.json(accueil(courant));

    // Migration de l'ancien localStorage : un visiteur aléatoire, jamais un compte
    const { ancienId } = req.body || {};
    const ancien = typeof ancienId === 'string' && /^v[0-9a-f]{24}$/.test(ancienId) && await User.findOneAndUpdate(
      { id: ancienId, name: null, email: null, passwordHash: null, migreLe: null },
      { $set: { migreLe: new Date() } },
      { returnDocument: 'after', projection: PROFIL },
    ).lean();
    if (ancien) return res.json({ ...accueil(ancien), session: await creerSession(ancien.id) });
    next();
  } catch (error) {
    next(error);
  }
}

// Un nouveau visiteur paie une preuve de travail ; le refus porte le défi
async function exigerDefi(req, res, next) {
  try {
    const { defi, solution } = req.body || {};
    if (await defiResolu(defi, solution)) return next();
    res.status(403).json({ error: ERROR_MESSAGES.defiRequis, ...nouveauDefi() });
  } catch (error) {
    next(error);
  }
}

// Compte visé par son adresse seule, lu une fois pour limite et vérification
async function compteVise(req, res, next) {
  try {
    const ident = identifiant(req.body?.identifier);
    req.compte = ident ? await User.findOne({ email: ident }, { _id: 0, id: 1, passwordHash: 1, deuxiemeFacteur: 1, etat: 1 }).lean() : null;
    next();
  } catch (error) {
    next(error);
  }
}

async function creerVisiteur(req, res, next) {
  try {
    // Né avec sa session : son identifiant ne s'échange jamais contre un autre
    const user = { id: `v${crypto.randomBytes(12).toString('hex')}`, migreLe: new Date(), ...neuf() };
    await User.create(user);
    res.json({ ...bienvenue(user), session: await creerSession(user.id) });
  } catch (error) {
    next(error);
  }
}

export function setupAuthRoutes(app) {
  const parIp = limite(QUINZE_MINUTES, 10);
  // 10 échecs par compte, ou par adresse sans compte, sauf d'un appareil connu
  const parIdentifiant = limite(QUINZE_MINUTES, 10, (req) => req.compte?.id ?? identifiant(req.body?.identifier), {
    skip: (req) => appareilDe(req.get('x-ovrane-appareil'), req.compte),
    skipSuccessfulRequests: true,
  });
  // Codes ratés à l'étape : 10 par compte, quelles que soient l'étape et l'IP
  const parCompteCode = limite(QUINZE_MINUTES, 10, (req) => req.etape?.utilisateur ?? 'etape-invalide', { skipSuccessfulRequests: true });
  const etapeVisee = async (req, res, next) => {
    try {
      req.etape = await essayerJeton('etape', req.body?.etape);
      next();
    } catch (error) {
      next(error);
    }
  };

  // Seule la création compte dans la limite des visiteurs, défi résolu
  app.post('/api/auth/visitor', reprendreVisiteur, exigerDefi, limite(60 * 60 * 1000, 10), creerVisiteur);

  app.post('/api/auth/register', parIp, async (req, res, next) => {
    try {
      const { email, password, conditions, nom } = req.body || {};
      if (!email || !password) return sendError(res, 400, ERROR_MESSAGES.fieldsRequired);
      if (conditions !== true) return sendError(res, 400, ERROR_MESSAGES.conditionsRequises);
      const emailNorm = identifiant(email);
      if (!emailValide(emailNorm)) return sendError(res, 400, ERROR_MESSAGES.emailInvalid);
      if (domaineJetable(emailNorm)) return sendError(res, 400, ERROR_MESSAGES.emailJetable);
      const refus = motDePasseValide(password);
      if (refus) return sendError(res, 400, refus);
      // Preuve de travail des visiteurs, à plat ou sous « defi »
      const preuve = req.body.defi?.constructor === Object ? req.body.defi : req.body;
      if (!(await defiResolu(preuve.defi, preuve.solution))) return res.status(403).json({ error: ERROR_MESSAGES.defiRequis, ...nouveauDefi() });

      // Haché avant la recherche : une adresse prise ne répond pas plus vite
      const passwordHash = await bcrypt.hash(password, 12);
      if (await User.exists({ email: emailNorm })) return sendError(res, 409, ERROR_MESSAGES.accountTaken);
      // Pseudo du nom donné ou de l'adresse, sans accents ; pris, 4 chiffres en suffixe
      const propre = (texte) => texte.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9\s\-_]/g, '')
        .replace(/\s+/g, ' ').trim().slice(0, 20).trim();
      const depart = propre(typeof nom === 'string' ? nom : '') || propre(String(email).trim().split('@')[0]) || 'Ovrane';
      // L'identifiant naît du pseudo : ni un pseudo pris, ni un identifiant déjà né
      const idDe = (pseudo) => crypto.createHash('sha256').update(`name:${identifiant(pseudo)}`).digest('hex').slice(0, 16);
      let name = depart;
      for (let essai = 0; essai < 5 && await User.exists({ $or: [{ nameNormalized: identifiant(name) }, { id: idDe(name) }] }); essai += 1) {
        name = `${depart} ${crypto.randomInt(1000, 10000)}`;
      }
      const nameNormalized = identifiant(name);
      const id = idDe(name);
      const maintenant = new Date();
      const user = { name, nameNormalized, id, email: emailNorm, passwordHash, ...neuf(), conditionsAccepteesLe: maintenant,
        conditionsVersion: VERSION_CONDITIONS, verifierAvantLe: new Date(maintenant.getTime() + SEPT_JOURS) };
      await User.create(user);
      res.json({ ...bienvenue(user), ...await ouvrirSession(req, id, passwordHash), compte: compteVu(user) });
      // Après la réponse : l'adresse se prouve par le lien, avant d'ouvrir Illusion
      demanderVerification({ id, name, email: emailNorm }).catch((error) => log.error('[AUTH] vérification :', error.message));
    } catch (error) {
      if (error.code === 11000) return sendError(res, 409, ERROR_MESSAGES.accountTaken);
      next(error);
    }
  });

  app.post('/api/auth/login', parIp, calculBorne, compteVise, parIdentifiant, async (req, res, next) => {
    try {
      const { identifier, password } = req.body || {};
      if (!identifier || !password) return sendError(res, 400, ERROR_MESSAGES.loginRequired);

      const { compte } = req;
      const motDePasse = String(password);
      const facteur = Boolean(compte?.deuxiemeFacteur?.activeLe);
      const valide = await bcrypt.compare(motDePasse, compte?.passwordHash || HASH_FACTICE);
      // Ancien client : le code collé à la fin du mot de passe
      const colle = !valide && facteur && Boolean(compte.passwordHash) && /\d{6}$/.test(motDePasse)
        && await bcrypt.compare(motDePasse.slice(0, -6), compte.passwordHash) && await codeValide(compte, motDePasse.slice(-6));
      if (!compte?.passwordHash || !(valide || colle)) {
        log.warn('[AUTH] Échec de connexion :', compte ? `compte ${compte.id}` : 'identifiant inconnu');
        return sendError(res, 401, ERROR_MESSAGES.invalidCredentials);
      }
      if (compte.etat === 'suspendu') return sendError(res, 403, ERROR_MESSAGES.compteSuspendu);
      // Second facteur actif : le code a son étape, cinq minutes et cinq essais
      if (facteur && !colle) return res.json({ deuxiemeFacteur: true, etape: await creerJeton('etape', compte.id, CINQ_MINUTES) });
      res.json(await connecter(req, compte));
    } catch (error) {
      next(error);
    }
  });

  // Seconde étape : code de l'application ou code de secours
  app.post('/api/auth/login/code', parIp, etapeVisee, parCompteCode, async (req, res, next) => {
    try {
      const { etape } = req;
      const compte = etape && await User.findOne({ id: etape.utilisateur }, { _id: 0, id: 1, name: 1, email: 1, emailVerifieLe: 1, passwordHash: 1,
        deuxiemeFacteur: 1, etat: 1 }).lean();
      if (!compte) return sendError(res, 401, ERROR_MESSAGES.etapeInvalide);
      if (!(await facteurValide(compte, req.body?.code))) return sendError(res, 401, ERROR_MESSAGES.codeIncorrect);
      await Jeton.deleteOne({ _id: etape._id });
      if (compte.etat === 'suspendu') return sendError(res, 403, ERROR_MESSAGES.compteSuspendu);
      // Un rattachement de fournisseur attendait ce code
      const lien = etape.donnees?.lier;
      if (lien && !(await lierFournisseur(req, compte, lien.fournisseur, lien))) return sendError(res, 409, ERROR_MESSAGES.oauthAutreCompte);
      res.json(await connecter(req, compte));
    } catch (error) {
      next(error);
    }
  });

  // Laissez-passer du logiciel, une minute et un seul usage, contre une session
  app.post('/api/auth/passage', parIp, async (req, res, next) => {
    try {
      const { passage } = req.body || {};
      const demande = estJeton(passage) && await Passage.findOneAndDelete({ _id: empreinte(passage), expireLe: { $gt: new Date() } }).lean();
      const compte = demande && await User.findOne({ id: demande.utilisateur }, { _id: 0, id: 1, passwordHash: 1, etat: 1 }).lean();
      if (!compte) return sendError(res, 401, ERROR_MESSAGES.passageInvalide);
      if (compte.etat === 'suspendu') return sendError(res, 403, ERROR_MESSAGES.compteSuspendu);
      // Un passage ne prouve aucune saisie récente : session sans preuve
      res.json({ connecte: true, ...await ouvrirSession(req, compte.id, compte.passwordHash, { libelle: 'Ovrane.exe', preuve: false }) });
    } catch (error) {
      next(error);
    }
  });

  // Même réponse aussitôt, compte existant ou non ; envoi après la réponse
  const parEmail = limite(60 * 60 * 1000, 3, (req) => identifiant(req.body?.email));
  app.post('/api/auth/oubli', parIp, parEmail, (req, res) => {
    const email = identifiant(req.body?.email);
    res.json({ envoye: true });
    if (emailValide(email)) demanderReinitialisation(email).catch((error) => log.error('[AUTH] mot de passe oublié :', error.message));
  });

  app.post('/api/auth/reinitialiser', parIp, async (req, res, next) => {
    try {
      const { jeton, password } = req.body || {};
      const refus = motDePasseValide(password);
      if (refus) return sendError(res, 400, refus);
      if (!(await reinitialiser(jeton, password, req))) return sendError(res, 400, ERROR_MESSAGES.reinitInvalide);
      res.json({ reinitialise: true });
    } catch (error) {
      next(error);
    }
  });

  // Compte de la session, null pour un visiteur
  app.get('/api/auth/compte', async (req, res, next) => {
    try {
      const session = await lireSession(sessionRecue(req));
      const user = session && await User.findOne({ id: session.utilisateur }, PROJECTION_COMPTE).lean();
      res.json({ compte: user?.email ? compteVu(user) : null });
    } catch (error) {
      next(error);
    }
  });

  // Nouveaux lien et code : 3 envois par heure, une minute d'écart
  const parCompte = limite(60 * 60 * 1000, 3, (req) => req.user.id);
  app.post('/api/auth/verification', requireSession, parCompte, async (req, res, next) => {
    try {
      const user = await User.findOne({ id: req.user.id }, { _id: 0, id: 1, name: 1, email: 1, emailVerifieLe: 1 }).lean();
      if (!user?.email) return sendError(res, 400, ERROR_MESSAGES.illusionAccountRequired);
      if (!user.emailVerifieLe && Date.now() - (await dernierEnvoi(user.id)) < 60_000) return sendError(res, 429, ERROR_MESSAGES.verificationTropTot);
      res.json({ envoye: true });
      if (!user.emailVerifieLe) demanderVerification(user).catch((error) => log.error('[AUTH] vérification :', error.message));
    } catch (error) {
      next(error);
    }
  });

  // Code à 6 chiffres de l'e-mail, saisi depuis la session du compte
  app.post('/api/auth/verifier-code', parIp, requireSession, async (req, res, next) => {
    try {
      const user = await User.findOne({ id: req.user.id }, PROJECTION_COMPTE).lean();
      if (!user?.email) return sendError(res, 400, ERROR_MESSAGES.illusionAccountRequired);
      if (!user.emailVerifieLe && !(await verifierCode(user.id, req.body?.code))) return sendError(res, 400, ERROR_MESSAGES.codeInvalide);
      res.json({ compte: compteVu({ ...user, emailVerifieLe: user.emailVerifieLe ?? new Date() }) });
    } catch (error) {
      next(error);
    }
  });

  // Preuve récente, sessions fermées, une neuve ; « actuel » vaut motDePasse
  app.post('/api/auth/mot-de-passe', requireSession, calculBorne, parPreuve, exigerPreuve, async (req, res, next) => {
    try {
      const { nouveau } = req.body || {};
      const refus = motDePasseValide(nouveau);
      if (refus) return sendError(res, 400, refus);
      const { compte } = req;
      const passwordHash = await bcrypt.hash(nouveau, 12);
      await User.updateOne({ id: compte.id }, { $set: { passwordHash, motDePasseChangeLe: new Date() } });
      await Session.deleteMany({ utilisateur: compte.id });
      oublierComptes();
      log.info('[AUTH] Mot de passe changé depuis le compte :', compte.id);
      journaliser(req, compte.id, 'mot-de-passe-change');
      res.json({ change: true, ...await ouvrirSession(req, compte.id, passwordHash) });
      prevenir(compte, AVIS.motDePasseChange);
    } catch (error) {
      next(error);
    }
  });

  // Pseudo et photo du compte, vingt changements par heure en tout
  const parCompteHeure = limite(60 * 60 * 1000, 20, (req) => req.user.id);
  app.post('/api/auth/pseudo', requireSession, parCompteHeure, async (req, res, next) => {
    try {
      const name = String(req.body?.pseudo ?? '').trim();
      if (!/^[a-zA-Z0-9\s\-_]{1,25}$/.test(name)) return sendError(res, 400, ERROR_MESSAGES.pseudoInvalid);
      const nameNormalized = identifiant(name);
      const autre = await User.findOne({ nameNormalized }, { _id: 0, id: 1 }).lean();
      if (autre && autre.id !== req.user.id) return sendError(res, 409, ERROR_MESSAGES.pseudoPris);
      const { matchedCount } = await User.updateOne({ id: req.user.id, email: { $exists: true } }, { $set: { name, nameNormalized } });
      if (!matchedCount) return sendError(res, 400, ERROR_MESSAGES.illusionAccountRequired);
      res.json({ pseudo: name });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/photo', requireSession, parCompteHeure, async (req, res, next) => {
    try {
      const { photo } = req.body || {};
      const m = typeof photo === 'string' && photo.length <= PHOTO_MAX ? PHOTO.exec(photo) : null;
      if (photo !== null && !(m && imageValide(Buffer.from(m[2], 'base64'), m[1]))) return sendError(res, 400, ERROR_MESSAGES.photoInvalide);
      const maj = photo === null ? { $unset: { photo: 1 } } : { $set: { photo } };
      const { matchedCount } = await User.updateOne({ id: req.user.id, email: { $exists: true } }, maj);
      if (!matchedCount) return sendError(res, 400, ERROR_MESSAGES.illusionAccountRequired);
      res.json({ photo });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/verifier', parIp, async (req, res, next) => {
    try {
      if (!(await verifier(req.body?.jeton))) return sendError(res, 400, ERROR_MESSAGES.verificationInvalide);
      res.json({ verifie: true });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/logout', async (req, res, next) => {
    try {
      await revoquerSession(sessionRecue(req));
      res.json({ deconnexion: true });
    } catch (error) {
      next(error);
    }
  });
}
