// Compte d'une plateforme : Ovrane s'y connecte, la personne, ou un compte lié.
export type Connexion = 'ovrane' | 'premiere' | 'manuel' | 'parent';
export type Identifiant = {
  site: string; identifiant: string; secret: boolean; actif: boolean; au_poste?: boolean; connexion?: Connexion; parent?: string; masque?: boolean;
  ajoute_le?: string;
};
export type Ligne = {
  uid: number; site: string; identifiant: string; actif: boolean; enregistre: boolean; au_poste: boolean; connexion: Connexion; parent: string; masque: boolean;
  ajoute_le: string;
};
export type Essai = {
  site: string; en_cours: boolean; ok: boolean | null; detail: string; identifiant: string; depuis_s: number; duree_s: number; teste_le: string; arret?: boolean;
  sorte?: 'test' | 'recuperation'; etapes?: string[];
};

export const AIDE_ORDRE = "Glisser pour changer l'ordre : une candidature essaie les plateformes dans cet ordre, puis le CV";
export const AIDE_ACTIF = "Éteint, le compte reste enregistré, mot de passe compris, mais n'est plus jamais essayé";
export const AIDE_TESTER = "Ouvre un navigateur, se connecte avec ce compte et dit si la session s'est ouverte. Rien n'est envoyé.";
export const AIDE_POSTE = "Se saisit dans le logiciel Ovrane, Réglages → Mots de passe des sites : il reste sur votre PC.";
export const AIDE_SANS_PONT = 'Les mots de passe se rangent et se retirent dans le logiciel Ovrane à jour, sur ce PC';
export const AIDE_SE_CONNECTER = "Ouvre le site dans la fenêtre d'Ovrane : vous vous y connectez, la session reste pour les candidatures.";
export const AIDE_MANUEL = "Vous vous connectez à chaque candidature : rien n'est gardé, rien à tester.";
export const CONNEXIONS: [Connexion, string][] = [
  ['ovrane', 'Mot de passe dans Ovrane'], ['premiere', 'Je me connecte la première fois'], ['manuel', 'Je me connecte à chaque fois'],
  ['parent', 'Rattaché à un autre compte'],
];

let uid = 0;
export const lignesDe = (comptes: Identifiant[]): Ligne[] =>
  comptes.map((c) => ({ uid: ++uid, site: c.site, identifiant: c.identifiant ?? '', actif: c.actif !== false, enregistre: !!c.secret,
    au_poste: !!c.au_poste, connexion: c.connexion ?? 'ovrane', parent: c.parent ?? '', masque: !!c.masque, ajoute_le: c.ajoute_le ?? '' }));
export const ligneNeuve = (site: string, identifiant: string, actif: boolean, connexion: Connexion, au_poste: boolean, parent: string): Ligne =>
  ({ uid: ++uid, site, identifiant, actif, enregistre: false, au_poste, connexion, parent, masque: false, ajoute_le: '' });
// Le domaine seul, sans « https:// », « www. » ni chemin : il couvre ses sous-domaines
export const domaine = (site: string) => site.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');

// Sans secret envoyé, le serveur garde le sien ; la date d'ajout aussi.
export const versEnvoi = (lignes: Ligne[]) => lignes.filter((l) => l.site.trim()).map((l) => ({
  site: l.site.trim(), identifiant: l.identifiant.trim(), actif: l.actif, connexion: l.connexion, parent: l.parent, masque: l.masque,
}));
