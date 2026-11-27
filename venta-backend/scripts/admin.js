/** Donne le rôle admin à un compte dont l'adresse est prouvée, journalisé */
import dns from 'dns';
import mongoose from 'mongoose';
import { config } from '../src/config.js';
import { nommerAdmin } from '../src/services/comptes.js';

const email = (process.argv[2] ?? '').trim().toLowerCase();
if (!email) {
  console.error('Usage : npm run admin -- <e-mail>');
  process.exit(1);
}

const ISSUES = {
  nomme: `${email} est admin : l'administration s'ouvre avec sa double authentification.`,
  deja: `${email} est déjà admin.`,
  'non-verifie': 'Adresse non vérifiée : le rôle admin attend la preuve de l\'adresse.',
  inconnu: 'Aucun compte pour cette adresse.',
};

// Sous Windows, Node peut ignorer le DNS du réseau et faire échouer le SRV
if (dns.getServers().every((serveur) => serveur === '127.0.0.1' || serveur === '::1')) dns.setServers(['1.1.1.1', '8.8.8.8']);
await mongoose.connect(config.mongodbUri, { dbName: config.mongodbDb });
try {
  const issue = await nommerAdmin(email);
  if (issue === 'nomme' || issue === 'deja') console.log(ISSUES[issue]);
  else {
    console.error(ISSUES[issue]);
    process.exitCode = 1;
  }
} finally {
  await mongoose.disconnect();
}
