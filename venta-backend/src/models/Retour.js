/** Aide et commentaires envoyés depuis Illusion ; gardés un an */
import mongoose from 'mongoose';

const retourSchema = new mongoose.Schema({
  compte: String,
  email: String,
  sorte: { type: String, enum: ['aide', 'commentaire'] },
  texte: String,
  // La page d'Illusion ouverte à l'envoi
  page: String,
  date: { type: Date, index: { expireAfterSeconds: 365 * 24 * 3600 } },
}, { collection: 'retours', versionKey: false });

export const Retour = mongoose.model('Retour', retourSchema);
