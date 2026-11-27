// Compte d'une plateforme : mot de passe dans Ovrane, ou encore au serveur.
export type Identifiant = { site: string; identifiant: string; secret: boolean; actif: boolean; au_poste?: boolean };
export type Ligne = { uid: number; site: string; identifiant: string; actif: boolean; enregistre: boolean; au_poste: boolean };
export type Essai = { site: string; en_cours: boolean; ok: boolean | null; detail: string; identifiant: string; depuis_s: number; duree_s: number; teste_le: string; arret?: boolean };

export const AIDE_ORDRE = "Glisser pour changer l'ordre : une candidature essaie les plateformes dans cet ordre, puis le CV";
export const AIDE_ACTIF = "Éteint, le compte reste enregistré, mot de passe compris, mais n'est plus jamais essayé";
export const AIDE_TESTER = "Ouvre un navigateur, se connecte avec ce compte et dit si la session s'est ouverte. Rien n'est envoyé.";
export const AIDE_POSTE = "Se saisit dans le logiciel Ovrane, Réglages → Mots de passe des sites : il reste sur votre PC.";

let uid = 0;
export const lignesDe = (comptes: Identifiant[]): Ligne[] =>
  comptes.map((c) => ({ uid: ++uid, site: c.site, identifiant: c.identifiant ?? '', actif: c.actif !== false, enregistre: !!c.secret,
    au_poste: !!c.au_poste }));
export const ligneNeuve = (site: string, identifiant: string, actif: boolean): Ligne =>
  ({ uid: ++uid, site, identifiant, actif, enregistre: false, au_poste: false });
// Le domaine seul, sans « https:// », « www. » ni chemin : il couvre ses sous-domaines
export const domaine = (site: string) => site.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');

// Sans secret envoyé, le serveur garde celui de son coffre.
export const versEnvoi = (lignes: Ligne[]) => lignes.filter((l) => l.site.trim()).map((l) => ({
  site: l.site.trim(), identifiant: l.identifiant.trim(), actif: l.actif,
}));
