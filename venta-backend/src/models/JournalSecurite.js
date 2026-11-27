/** Journal de sécurité des comptes : quoi, par qui, d'où ; gardé un an */
import mongoose from 'mongoose';

const journalSchema = new mongoose.Schema({
  compte: String,
  action: String,
  // Compte qui agit, ou « serveur » pour une commande lancée sur la machine
  auteur: String,
  ip: String,
  appareil: String,
  date: { type: Date, index: { expireAfterSeconds: 365 * 24 * 3600 } },
}, { collection: 'journal_securite', versionKey: false });

journalSchema.index({ compte: 1, date: -1 });

export const JournalSecurite = mongoose.model('JournalSecurite', journalSchema);
