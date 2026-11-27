/** Authentification : visiteur, inscription, connexion, oubli, compte */
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { Passage } from '../models/Passage.js';
import { Session } from '../models/Session.js';
import { creerSession, empreinte, estJeton, lireSession, oublierComptes, revoquerSession } from '../services/sessions.js';
import { envoyerMail } from '../services/mails.js';
import { demanderReinitialisation, reinitialiser } from '../services/reinitialisation.js';
import { demanderVerification, verifier } from '../services/verification.js';
import { compterVisite, profilPublic, PROFIL } from '../services/utilisateurs.js';
import { signerVoix } from '../services/voix.js';
import { defiResolu, nouveauDefi } from '../services/defi.js';
import { appareilDe, marquerAppareil } from '../services/appareils.js';
import { codeValide } from '../services/deuxiemeFacteur.js';
import { sendError, egal, limite, requireSession } from '../http.js';
import { config } from '../config.js';
import { ERROR_MESSAGES, MAILS, MISC_MESSAGES } from '../messages.js';
import * as log from '../log.js';

const QUINZE_MINUTES = 15 * 60 * 1000;
// Comparé quand le compte n'existe pas : la réponse prend le même temps
const HASH_FACTICE = '$2b$12$0L1gLi8C8ektlGfx8x6i3eeeWUWee6wpIA9Yn3PDcvG/i/M3lACEe';

const identifiant = (valeur) => String(valeur ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
// 12 caractères dont 5 différents (CNIL 2022-100) ; bcrypt ne lit que 72 octets
const motDePasseValide = (motDePasse) => typeof motDePasse === 'string' && motDePasse.length >= 12
  && Buffer.byteLength(motDePasse) <= 72 && new Set(motDePasse).size >= 5;
// Longueur bornée avant la regex, quadratique sur une longue suite de points
const emailValide = (email) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const sessionRecue = (req) => req.get('x-ovrane-session');
// Photo du compte : un carré réduit par le site, JPEG, PNG ou WebP
const PHOTO = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const PHOTO_MAX = 90 * 1024;
const SIGNATURES = { jpeg: [0xff, 0xd8, 0xff], png: [0x89, 0x50, 0x4e, 0x47] };
const imageValide = (octets, type) => (type === 'webp'
  ? octets.toString('latin1', 0, 4) === 'RIFF' && octets.toString('latin1', 8, 12) === 'WEBP'
  : SIGNATURES[type].every((octet, i) => octets[i] === octet));
// L'accueil part signé : la voix du serveur ne lit que ses propres textes
const dit = (reply) => ({ reply, voix: signerVoix(reply) });
const accueil = (user) => ({ ...dit(MISC_MESSAGES.welcomeBack(user.name)), userProfile: profilPublic(user, false), activeUserId: user.id });
const bienvenue = (user) => ({ ...dit(MISC_MESSAGES.welcomeNew(user.name)), userProfile: profilPublic(user), activeUserId: user.id });
// Compteurs et listes d'un profil neuf, visite d'arrivée comptée
const neuf = () => ({ visitCount: 1, lastVisit: new Date(), ipHashes: [], visitedLinks: [], preferences: {}, messageCount: 0, conversations: [] });

// Nouvelle session, marque d'appareil ; celle reçue est révoquée (rotation)
async function ouvrirSession(req, utilisateur, passwordHash) {
  await revoquerSession(sessionRecue(req));
  return { session: await creerSession(utilisateur), appareil: marquerAppareil(utilisateur, passwordHash) };
}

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

// Compte visé par la connexion, cherché une fois pour limite et vérification
async function compteVise(req, res, next) {
  try {
    const ident = identifiant(req.body?.identifier);
    req.compte = ident ? await User.findOne({ $or: [{ nameNormalized: ident }, { email: ident }] },
      { _id: 0, id: 1, passwordHash: 1, deuxiemeFacteur: 1 }).lean() : null;
    next();
  } catch (error) {
    next(error);
  }
}

// bcryptjs calcule sur le fil principal : deux connexions à la fois au plus
let calculs = 0;
function calculBorne(req, res, next) {
  if (calculs >= 2) return sendError(res, 429, ERROR_MESSAGES.tooManyRequests);
  calculs += 1;
  res.on('close', () => {
    calculs -= 1;
  });
  next();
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
  // 10 échecs par compte, pseudo ou e-mail, sauf depuis un appareil déjà connu
  const parIdentifiant = limite(QUINZE_MINUTES, 10, (req) => req.compte?.id ?? identifiant(req.body?.identifier), {
    skip: (req) => appareilDe(req.get('x-ovrane-appareil'), req.compte),
    skipSuccessfulRequests: true,
  });

  // Seule la création compte dans la limite des visiteurs, défi résolu
  app.post('/api/auth/visitor', reprendreVisiteur, exigerDefi, limite(60 * 60 * 1000, 10), creerVisiteur);

  app.post('/api/auth/register', parIp, async (req, res, next) => {
    try {
      const { pseudo, email, password, inviteCode } = req.body || {};
      if (!pseudo || !email || !password || !inviteCode) return sendError(res, 400, ERROR_MESSAGES.fieldsRequired);
      if (!config.inviteCode || !egal(String(inviteCode).trim(), config.inviteCode)) return sendError(res, 403, ERROR_MESSAGES.inviteInvalid);
      const emailNorm = identifiant(email);
      if (!emailValide(emailNorm)) return sendError(res, 400, ERROR_MESSAGES.emailInvalid);
      if (!motDePasseValide(password)) return sendError(res, 400, ERROR_MESSAGES.passwordLength);
      const name = String(pseudo).trim();
      if (!/^[a-zA-Z0-9\s\-_]{1,25}$/.test(name)) return sendError(res, 400, ERROR_MESSAGES.pseudoInvalid);

      const nameNormalized = identifiant(name);
      // Haché avant la recherche : un pseudo ou un email pris ne répond pas plus vite
      const passwordHash = await bcrypt.hash(password, 12);
      if (await User.exists({ $or: [{ nameNormalized }, { email: emailNorm }] })) return sendError(res, 409, ERROR_MESSAGES.accountTaken);

      const id = crypto.createHash('sha256').update(`name:${nameNormalized}`).digest('hex').slice(0, 16);
      const user = { name, nameNormalized, id, email: emailNorm, passwordHash, ...neuf() };
      await User.create(user);
      res.json({ ...bienvenue(user), ...await ouvrirSession(req, id, passwordHash) });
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
      // Second facteur enrôlé : les six derniers caractères portent le code
      const code = compte?.deuxiemeFacteur?.activeLe ? String(password).slice(-6) : null;
      const motDePasse = code === null ? String(password) : String(password).slice(0, -6);
      const valide = await bcrypt.compare(motDePasse, compte?.passwordHash || HASH_FACTICE);
      if (!compte?.passwordHash || !valide || (code !== null && !(await codeValide(compte, code)))) {
        log.warn('[AUTH] Échec de connexion :', compte ? `compte ${compte.id}` : 'identifiant inconnu');
        return sendError(res, 401, ERROR_MESSAGES.invalidCredentials);
      }

      const user = await compterVisite(compte.id);
      res.json({ ...accueil(user), ...await ouvrirSession(req, user.id, compte.passwordHash) });
    } catch (error) {
      next(error);
    }
  });

  // Laissez-passer du logiciel, une minute et un seul usage, contre une session
  app.post('/api/auth/passage', parIp, async (req, res, next) => {
    try {
      const { passage } = req.body || {};
      const demande = estJeton(passage) && await Passage.findOneAndDelete({ _id: empreinte(passage), expireLe: { $gt: new Date() } }).lean();
      const compte = demande && await User.findOne({ id: demande.utilisateur }, { _id: 0, id: 1, passwordHash: 1 }).lean();
      if (!compte) return sendError(res, 401, ERROR_MESSAGES.passageInvalide);
      res.json({ connecte: true, ...await ouvrirSession(req, compte.id, compte.passwordHash) });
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
      if (!motDePasseValide(password)) return sendError(res, 400, ERROR_MESSAGES.passwordLength);
      if (!(await reinitialiser(jeton, password))) return sendError(res, 400, ERROR_MESSAGES.reinitInvalide);
      res.json({ reinitialise: true });
    } catch (error) {
      next(error);
    }
  });

  // Compte de la session, null pour un visiteur
  app.get('/api/auth/compte', async (req, res, next) => {
    try {
      const session = await lireSession(sessionRecue(req));
      const user = session && await User.findOne({ id: session.utilisateur }, { _id: 0, name: 1, email: 1, emailVerifieLe: 1, photo: 1 }).lean();
      res.json({ compte: user?.email ? { pseudo: user.name, email: user.email, emailVerifie: Boolean(user.emailVerifieLe),
        ...(user.photo ? { photo: user.photo } : {}) } : null });
    } catch (error) {
      next(error);
    }
  });

  // Nouveau lien pour l'adresse de la session, 3 par heure ; sinon déjà vérifiée
  const parCompte = limite(60 * 60 * 1000, 3, (req) => req.user.id);
  app.post('/api/auth/verification', requireSession, parCompte, async (req, res, next) => {
    try {
      const user = await User.findOne({ id: req.user.id }, { _id: 0, id: 1, name: 1, email: 1, emailVerifieLe: 1 }).lean();
      if (!user?.email) return sendError(res, 400, ERROR_MESSAGES.illusionAccountRequired);
      res.json({ envoye: true });
      if (!user.emailVerifieLe) demanderVerification(user).catch((error) => log.error('[AUTH] vérification :', error.message));
    } catch (error) {
      next(error);
    }
  });

  // Depuis le compte : l'actuel prouvé, toutes les sessions fermées, une neuve
  const parChangement = limite(QUINZE_MINUTES, 5, (req) => req.user.id, { skipSuccessfulRequests: true });
  app.post('/api/auth/mot-de-passe', requireSession, calculBorne, parChangement, async (req, res, next) => {
    try {
      const { actuel, nouveau } = req.body || {};
      if (!motDePasseValide(nouveau)) return sendError(res, 400, ERROR_MESSAGES.passwordLength);
      const compte = await User.findOne({ id: req.user.id }, { _id: 0, id: 1, name: 1, email: 1, passwordHash: 1, deuxiemeFacteur: 1 }).lean();
      if (!compte?.passwordHash) return sendError(res, 400, ERROR_MESSAGES.illusionAccountRequired);
      // Second facteur enrôlé : comme à la connexion, le code suit le mot de passe
      const code = compte.deuxiemeFacteur?.activeLe ? String(actuel ?? '').slice(-6) : null;
      const motDePasse = code === null ? String(actuel ?? '') : String(actuel).slice(0, -6);
      if (!(await bcrypt.compare(motDePasse, compte.passwordHash)) || (code !== null && !(await codeValide(compte, code)))) {
        return sendError(res, 401, ERROR_MESSAGES.motDePasseActuel);
      }
      const passwordHash = await bcrypt.hash(nouveau, 12);
      await User.updateOne({ id: compte.id }, { $set: { passwordHash, motDePasseChangeLe: new Date() } });
      await Session.deleteMany({ utilisateur: compte.id });
      oublierComptes();
      log.info('[AUTH] Mot de passe changé depuis le compte :', compte.id);
      res.json({ change: true, ...await ouvrirSession(req, compte.id, passwordHash) });
      envoyerMail(compte.email, MAILS.motDePasseChange(compte.name)).catch((error) => log.error('[AUTH] avis de changement :', error.message));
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
