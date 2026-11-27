/** Administration des comptes : rôle admin et double authentification exigés */
import { User } from '../models/User.js';
import { Session } from '../models/Session.js';
import { oublierComptes } from '../services/sessions.js';
import { demanderVerification, dernierEnvoi } from '../services/verification.js';
import { exigerPreuve, identifiant, journaliser, parPreuve, prevenir } from '../services/comptes.js';
import { calculBorne, requireSession, sendError } from '../http.js';
import { AVIS, ERROR_MESSAGES } from '../messages.js';
import * as log from '../log.js';

const PAR_PAGE = 50;

// Rôle relu en base à chaque requête : un accès retiré vaut aussitôt
async function exigerAdmin(req, res, next) {
  try {
    const admin = await User.findOne({ id: req.user.id }, { _id: 0, role: 1, etat: 1, 'deuxiemeFacteur.activeLe': 1 }).lean();
    if (admin?.role !== 'admin' || admin.etat === 'suspendu') return sendError(res, 403, ERROR_MESSAGES.adminRequis);
    if (!admin.deuxiemeFacteur?.activeLe) return sendError(res, 403, ERROR_MESSAGES.adminDeuxiemeFacteur);
    next();
  } catch (error) {
    next(error);
  }
}

// Compte visé, parmi les comptes seulement : jamais un visiteur
async function cible(req, res, next) {
  try {
    req.cible = await User.findOne({ id: req.params.id, email: { $exists: true } }, { _id: 0, id: 1, name: 1, email: 1, emailVerifieLe: 1, role: 1, etat: 1 }).lean();
    if (!req.cible) return sendError(res, 404, ERROR_MESSAGES.compteIntrouvable);
    next();
  } catch (error) {
    next(error);
  }
}

const roleDe = (user) => (user.role === 'admin' ? 'admin' : 'utilisateur');
const etatDe = (user) => (user.etat === 'suspendu' ? 'suspendu' : 'actif');

export function setupAdminRoutes(app) {
  const admin = [requireSession, exigerAdmin];
  // Geste sur un compte : preuve récente de l'admin, puis le compte visé
  const geste = [...admin, parPreuve, calculBorne, exigerPreuve, cible];

  // Comptes du plus récent au plus ancien, cherchés par pseudo ou adresse
  app.get('/api/admin/comptes', ...admin, async (req, res, next) => {
    try {
      const q = identifiant(req.query.q).slice(0, 100);
      const page = Math.max(1, Math.trunc(Number(req.query.page)) || 1);
      // Saisie prise à la lettre : jamais une expression à évaluer
      const motif = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const filtre = { email: { $exists: true }, ...(q ? { $or: [{ nameNormalized: { $regex: motif } }, { email: { $regex: motif } }] } : {}) };
      const [comptes, total] = await Promise.all([
        User.find(filtre, { _id: 0, id: 1, name: 1, email: 1, createdAt: 1, lastVisit: 1, emailVerifieLe: 1, 'deuxiemeFacteur.activeLe': 1, role: 1, etat: 1 })
          .sort({ createdAt: -1 }).skip((page - 1) * PAR_PAGE).limit(PAR_PAGE).lean(),
        User.countDocuments(filtre),
      ]);
      res.json({
        comptes: comptes.map((u) => ({ id: u.id, pseudo: u.name, email: u.email, creeLe: u.createdAt ?? null, derniereConnexion: u.lastVisit ?? null,
          emailVerifie: Boolean(u.emailVerifieLe), deuxiemeFacteur: Boolean(u.deuxiemeFacteur?.activeLe), role: roleDe(u), etat: etatDe(u) })),
        total,
      });
    } catch (error) {
      next(error);
    }
  });

  // Le dernier admin reste ; l'accès donné ou retiré vaut aussitôt partout
  app.post('/api/admin/comptes/:id/role', ...geste, async (req, res, next) => {
    try {
      const { role } = req.body || {};
      const { cible: compte } = req;
      if (!['admin', 'utilisateur'].includes(role)) return sendError(res, 400, ERROR_MESSAGES.badRequest);
      if (role === roleDe(compte)) return res.json({ id: compte.id, role });
      if (role === 'admin' && !compte.emailVerifieLe) return sendError(res, 400, ERROR_MESSAGES.adresseNonVerifiee);
      if (role === 'utilisateur' && (await User.countDocuments({ role: 'admin' })) <= 1) return sendError(res, 409, ERROR_MESSAGES.dernierAdmin);
      await User.updateOne({ id: compte.id }, { $set: { role } });
      oublierComptes();
      journaliser(req, compte.id, `role-${role}`, req.user.id);
      prevenir(compte, role === 'admin' ? AVIS.roleAdmin : AVIS.roleUtilisateur, false);
      res.json({ id: compte.id, role });
    } catch (error) {
      next(error);
    }
  });

  // Suspendu : connexion refusée, sessions fermées, données gardées
  app.post('/api/admin/comptes/:id/etat', ...geste, async (req, res, next) => {
    try {
      const { etat } = req.body || {};
      const { cible: compte } = req;
      if (!['actif', 'suspendu'].includes(etat)) return sendError(res, 400, ERROR_MESSAGES.badRequest);
      if (etat === etatDe(compte)) return res.json({ id: compte.id, etat });
      // Un admin se retire d'abord : le dernier ne disparaît jamais ainsi
      if (etat === 'suspendu' && compte.role === 'admin') return sendError(res, 409, ERROR_MESSAGES.adminNonSuspendu);
      await User.updateOne({ id: compte.id }, { $set: { etat } });
      if (etat === 'suspendu') await Session.deleteMany({ utilisateur: compte.id });
      oublierComptes();
      journaliser(req, compte.id, etat === 'suspendu' ? 'compte-suspendu' : 'compte-reactive', req.user.id);
      prevenir(compte, etat === 'suspendu' ? AVIS.compteSuspendu : AVIS.compteReactive, false);
      res.json({ id: compte.id, etat });
    } catch (error) {
      next(error);
    }
  });

  // Nouvel e-mail de vérification, une minute d'écart comme pour la personne
  app.post('/api/admin/comptes/:id/verification', ...admin, cible, async (req, res, next) => {
    try {
      const { cible: compte } = req;
      if (compte.emailVerifieLe) return sendError(res, 409, ERROR_MESSAGES.dejaVerifiee);
      if (Date.now() - (await dernierEnvoi(compte.id)) < 60_000) return sendError(res, 429, ERROR_MESSAGES.verificationTropTot);
      journaliser(req, compte.id, 'verification-renvoyee', req.user.id);
      res.json({ envoye: true });
      demanderVerification(compte).catch((error) => log.error('[ADMIN] vérification :', error.message));
    } catch (error) {
      next(error);
    }
  });
}
