/** Jetons à usage unique des comptes : sha256 seul gardé, expire à expireLe */
import mongoose from 'mongoose';

const jetonSchema = new mongoose.Schema({
  _id: String,
  // etape, oauth, oauth-lier, email, annuler-email ou pas-moi
  nature: String,
  utilisateur: String,
  // Ce que porte le jeton : adresses, fournisseur, vérificateur PKCE…
  donnees: mongoose.Schema.Types.Mixed,
  essais: { type: Number, default: 0 },
  creeLe: Date,
  expireLe: { type: Date, index: { expireAfterSeconds: 0 } },
}, { collection: 'jetons', versionKey: false });

// Jetons d'un compte, effacés avec lui ou par nature
jetonSchema.index({ utilisateur: 1, nature: 1 });

export const Jeton = mongoose.model('Jeton', jetonSchema);
