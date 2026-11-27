/** Ovrane.exe autorisé par le navigateur : Illusion lit et sert ce document */
import mongoose from 'mongoose';

const autorisationSchema = new mongoose.Schema({
  // sha256 hexadécimal du code rendu au navigateur, jamais le code lui-même
  codeHash: String,
  // base64url(sha256(vérificateur)) : seul le logiciel connaît le vérificateur
  challenge: String,
  // _id du compte dans users, tel quel
  compte: mongoose.Schema.Types.Mixed,
  appareil: String,
  creeLe: Date,
  expireLe: { type: Date, index: { expireAfterSeconds: 0 } },
  utilise: Boolean,
}, { collection: 'autorisations_logiciel', versionKey: false });

autorisationSchema.index({ codeHash: 1 }, { unique: true });

export const AutorisationLogiciel = mongoose.model('AutorisationLogiciel', autorisationSchema);
