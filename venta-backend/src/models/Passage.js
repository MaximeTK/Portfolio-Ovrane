/** Laissez-passer du logiciel, écrit par Illusion : sha256 seul, expire à expireLe */
import mongoose from 'mongoose';

const passageSchema = new mongoose.Schema({
  _id: String,
  utilisateur: String,
  creeLe: Date,
  expireLe: { type: Date, index: { expireAfterSeconds: 0 } },
}, { collection: 'passages', versionKey: false });

export const Passage = mongoose.model('Passage', passageSchema);
