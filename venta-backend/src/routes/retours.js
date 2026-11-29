/** Aide et commentaires du menu du compte : rangés, puis envoyés aux admins */
import { Retour } from '../models/Retour.js';
import { User } from '../models/User.js';
import { envoyerMail } from '../services/mails.js';
import { limite, requireSession, sendError } from '../http.js';
import { config } from '../config.js';
import { ERROR_MESSAGES, MAILS } from '../messages.js';
import * as log from '../log.js';

const SORTES = ['aide', 'commentaire'];
const TEXTE_MAX = 4000;

// Chaque admin le reçoit ; sans Brevo réglé, rien ne part et rien ne se dit
async function prevenirAdmins(retour, pseudo) {
  if (!config.mails.brevoKey || !config.mails.expediteur) return;
  const admins = await User.find({ role: 'admin', email: { $exists: true } }, { _id: 0, email: 1 }).lean();
  await Promise.all(admins.map((admin) => envoyerMail(admin.email, MAILS.retour({ ...retour, pseudo }))));
}

export function setupRetoursRoutes(app) {
  // Dix par heure et par compte, refus compris
  const parCompte = limite(60 * 60 * 1000, 10, (req) => req.user.id);
  app.post('/api/retours', requireSession, parCompte, async (req, res, next) => {
    try {
      const { sorte, texte, page } = req.body || {};
      const message = typeof texte === 'string' ? texte.trim() : '';
      if (!SORTES.includes(sorte) || !message || message.length > TEXTE_MAX) return sendError(res, 400, ERROR_MESSAGES.retourInvalide);
      const compte = await User.findOne({ id: req.user.id }, { _id: 0, id: 1, name: 1, email: 1 }).lean();
      if (!compte?.email) return sendError(res, 400, ERROR_MESSAGES.illusionAccountRequired);
      // La page n'est qu'un nom de page d'Illusion, rien d'autre
      const retour = { compte: compte.id, email: compte.email, sorte, texte: message, page: typeof page === 'string' && /^[\w-]{1,64}$/.test(page) ? page : '',
        date: new Date() };
      await Retour.create(retour);
      res.json({ envoye: true });
      prevenirAdmins(retour, compte.name).catch((error) => log.error('[RETOURS] envoi aux admins :', error.message));
    } catch (error) {
      next(error);
    }
  });
}
