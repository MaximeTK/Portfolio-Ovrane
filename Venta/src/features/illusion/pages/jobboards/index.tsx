'use client';

import './jobboards.css';
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentPropsWithoutRef } from 'react';
import { appeler } from '../../api';
import { repris, useGarder } from '../../stockage';
import { Fenetre, usePanneau, type ArbreDepart } from '../../dock/Dock';
import { AuPied, BoutonFermer, Confirmer, Panneau, type Elements, type Onglet } from '../../dock/Panneau';
import { PageDock } from '../../activite/PageDock';
import { useSondage } from '../../activite/sondage';
import {
  AIDE_ACTIF, AIDE_MANUEL, AIDE_ORDRE, AIDE_POSTE, AIDE_SANS_PONT, AIDE_SE_CONNECTER, AIDE_TESTER, CONNEXIONS, domaine, ligneNeuve, lignesDe, versEnvoi,
  type Connexion, type Essai, type Identifiant, type Ligne,
} from '../reglages/comptes';
import { ABSENT } from '@/features/logiciel/pont';
import { egal, useFormParametres } from '../reglages/useFormParametres';
import { useEchap, useEnvoiPose, useGeste, useLecture, useParametresOuverts } from '../commun';
import type { ProprietesPage } from '../liste';
import { initialesDe, sansProtocole } from '../../partage/FicheEntreprise';
import { LienIllusion } from '../../partage/LienIllusion';
import { Action, ActionSupprimer } from '../../elements/Action';
import { useAvis, type Dire } from '../../elements/Avis';
import { BarreOutils } from '../../elements/BarreOutils';
import { ouvrable, useCoches } from '../../elements/Case';
import { ChampListe, ChampSaisie, LIMITES, OptionsModele, SectionFiche } from '../../elements/Champ';
import { deplacer, moitieAvant } from '../../elements/glisser';
import { useOuvreur } from '../../elements/Groupes';
import { ICONES } from '../../elements/icones';
import { ChoixCherche, type OptionChoix } from '../../elements/Menu';
import { jourMois, lienSur, message, quand } from '../../elements/format';

// /veille/jobboards rend les miens, ni ceux des autres ni ceux d'Illusion
type MonJobboard = { url: string; nom: string; actif: boolean };
type Parametres = Record<string, unknown> & { identifiants: Identifiant[] };

const TEL = '(max-width: 599px)';
const suivreTel = (f: () => void) => {
  const m = window.matchMedia(TEL);
  m.addEventListener('change', f);
  return () => m.removeEventListener('change', f);
};
// La liste | la fiche ; au téléphone, la fiche prend toute la largeur
const ARBRE: ArbreDepart = (zone, style, { ecart, fixe }) => {
  const lp = parseFloat(style.getPropertyValue('--panneau')) || 440;
  const tel = fixe && window.matchMedia(TEL).matches;
  return { dir: 'row', enfants: [{ id: 'jobboards' }, { id: 'panneau' }], parts: tel ? [0, zone.w] : [Math.max(zone.w - lp - ecart, 470), lp] };
};
// Deux champs par ajout : le dialogue part bas, le dock l'agrandit au besoin
const DIALOGUE = { flot: [460, 320] as [number, number] };
// Le pont du logiciel arrive après la page ; hors du logiciel, il manque
const suivrePont = (f: () => void) => {
  window.addEventListener('pywebviewready', f);
  return () => window.removeEventListener('pywebviewready', f);
};
type Rendu = { ok: boolean; erreur?: string };
// Le coffre de ce PC, en écriture seule : jamais le serveur
const rangerMot = (site: string, mot: string): Promise<Rendu> =>
  window.pywebview?.api?.ranger_mot_de_passe?.(site, mot).catch(() => ({ ok: false, erreur: ABSENT })) ?? Promise.resolve({ ok: false, erreur: AIDE_SANS_PONT });

export default function PageJobboards({ compte }: ProprietesPage) {
  // Sans minimum au téléphone : la liste s'efface derrière la fiche ouverte
  const tel = useSyncExternalStore(suivreTel, () => window.matchMedia(TEL).matches, () => false);
  return (
    <PageDock id="jobboards" principal="jobboards" arbre={ARBRE} panneau={null}
      fenetres={{ jobboards: { mini: [tel ? 0 : 470, 220] }, 'panneau-2': DIALOGUE, 'panneau-3': DIALOGUE, 'panneau-4': DIALOGUE, 'panneau-5': DIALOGUE, 'panneau-6': DIALOGUE }}>
      <Jobboards admin={compte.admin} />
    </PageDock>
  );
}

// Enregistre seul ce que `cle` résume, dès qu'aucun envoi n'est en cours
function useAuto(cle: string, occupe: boolean, enregistrer: () => unknown) {
  const envoye = useRef(cle);
  const courant = useRef(enregistrer);
  useEffect(() => {
    courant.current = enregistrer;
  });
  useEffect(() => {
    if (occupe || cle === envoye.current) return;
    envoye.current = cle;
    courant.current();
  }, [cle, occupe]);
}

// Comptes des plateformes : lus, testés, enregistrés seuls à chaque changement
function useComptes(dire: Dire) {
  const depart = repris<Parametres | null>('jobboards:lus', null);
  const [lignes, setLignes] = useState<Ligne[]>(() => (depart ? lignesDe(depart.identifiants ?? []) : []));
  const surErreur = useCallback((e: string) => {
    if (e) dire(e, true);
  }, [dire]);
  const { lus, setLus } = useFormParametres({
    depart, champs: [], surErreur,
    // Mêmes clés pour les sites déjà là : pas de remontage ni de second glitch
    surLu: (p) => setLignes((ls) => lignesDe(p.identifiants ?? []).map((n) => ({ ...n, uid: ls.find((l) => l.site === n.site)?.uid ?? n.uid }))),
  });
  const [essais, setEssais] = useState(() => repris<Record<string, Essai>>('jobboards:essais', {}));
  const [testEnCours, setTestEnCours] = useState(() => repris('jobboards:testEnCours', ''));
  // Les comptes dont ce PC n'a pas le mot de passe, dits par le serveur
  const [recuperables, setRecuperables] = useState(() => repris<string[]>('jobboards:recuperables', []));
  // Ceux qui restent à récupérer : la page quittée puis rouverte reprend la file
  const [file, setFile] = useState(() => repris<string[]>('jobboards:file', []));
  useGarder('jobboards', { essais, testEnCours, recuperables, file });
  useGarder('jobboards', { lus }, true);
  const { occupe, geste } = useGeste((t) => dire(`Enregistrement refusé : ${t}`, true));

  // Verdicts des tests suivis toutes les 2 s tant qu'un test tourne.
  const lu = useRef(0);
  const [ecoule, setEcoule] = useState(0);
  const lireTests = useCallback(async () => {
    try {
      const vu = await appeler<{ essais: Record<string, Essai>; occupe: string; recuperables?: string[] }>('/vues/reglages/tests');
      setEssais(vu.essais);
      setTestEnCours(vu.occupe);
      setRecuperables(vu.recuperables ?? []);
      lu.current = Date.now();
      setEcoule(0);
    } catch {
      setTestEnCours('');
    }
  }, []);
  useEffect(() => {
    void lireTests();
  }, [lireTests]);
  useSondage(lireTests, 2000, testEnCours !== '');
  // Le chrono avance à la seconde entre deux lectures du serveur
  useEffect(() => {
    if (!testEnCours) return;
    const t = window.setInterval(() => setEcoule(Math.floor((Date.now() - lu.current) / 1000)), 250);
    return () => window.clearInterval(t);
  }, [testEnCours]);
  const vus = Object.fromEntries(Object.entries(essais).map(([s, e]) => [s, e.en_cours ? { ...e, depuis_s: (e.depuis_s ?? 0) + ecoule } : e]));

  // Lancer ou arrêter le test d'un site, puis relire les verdicts
  const agir = (quoi: 'tester' | 'arreter') => async (site: string) => {
    try {
      await appeler(`/identifiants/${encodeURIComponent(site)}/${quoi}`, { methode: 'POST' });
    } catch (e) {
      dire(message(e), true);
    }
    await lireTests();
  };

  // Un compte après l'autre : le suivant part quand le serveur est au repos
  const [enVol, setEnVol] = useState(false);
  useEffect(() => {
    if (!file.length || testEnCours || enVol) return;
    const [site, ...reste] = file;
    setFile(reste);
    setEnVol(true);
    void (async () => {
      try {
        await appeler(`/identifiants/${encodeURIComponent(site)}/recuperer`, { methode: 'POST' });
      } catch (e) {
        dire(message(e), true);
      }
      await lireTests();
      setEnVol(false);
    })();
  }, [file, testEnCours, enVol, dire, lireTests]);
  const recupere = file.length > 0 || enVol || (!!testEnCours && essais[testEnCours]?.sorte === 'recuperation');
  // Arrêter : le compte en cours s'arrête, les suivants ne partent pas
  const arreterRecuperation = () => {
    setFile([]);
    if (testEnCours) void agir('arreter')(testEnCours);
  };

  const enregistrer = () => {
    const envoi = versEnvoi(lignes);
    const sites = envoi.map((c) => c.site);
    const double = sites.find((s, i) => sites.indexOf(s) !== i);
    if (double) return dire(`${double} a déjà sa ligne.`, true);
    if (!lus || egal(envoi, versEnvoi(lignesDe(lus.identifiants ?? [])))) return;
    return geste(async () => {
      const p = await appeler<Parametres>('/parametres', { methode: 'PUT', corps: { identifiants: envoi } });
      setLus(p);
      // Un lien coupé ou rétabli change les verdicts : ils se relisent
      void lireTests();
      // Le coffre suit sans refaire les lignes : la saisie en cours garde sa place
      setLignes((ls) => ls.map((l) => {
        const c = p.identifiants.find((i) => i.site === l.site.trim());
        return c ? { ...l, enregistre: !!c.secret, ajoute_le: c.ajoute_le ?? l.ajoute_le } : l;
      }));
    });
  };
  useAuto(JSON.stringify(versEnvoi(lignes)), occupe, enregistrer);
  return {
    lus, lignes, setLignes, essais: vus, testEnCours, tester: agir('tester'), arreter: agir('arreter'),
    recuperables, recupere, recuperer: setFile, arreterRecuperation,
  };
}

// Une ligne de Mes jobboards : `origine` vient du serveur, null pour une neuve
type LigneJb = { uid: number; url: string; nom: string; actif: boolean; origine: MonJobboard | null };
let uidJb = 0;
const lignesJb = (liste: MonJobboard[]): LigneJb[] => liste.map((j) => ({ uid: ++uidJb, url: j.url, nom: j.nom, actif: j.actif !== false, origine: j }));
// Neuve avec une adresse, ou changée depuis sa lecture
const changee = (l: LigneJb) => !!l.url.trim() && (!l.origine || l.url.trim() !== l.origine.url || l.nom.trim() !== l.origine.nom || l.actif !== l.origine.actif);
// Même adresse pour le serveur : sans « / » final ni casse
const meme = (a: string, b: string) => a.trim().replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase();

// Mes jobboards : lus une fois, chaque changement enregistré seul
function useMesJobboards(dire: Dire) {
  // Relue : une ligne déjà là garde sa clé, comme dans les comptes
  const { lu, setLu, erreur, relire } = useLecture<MonJobboard[]>('jobboards', 'liste', '/veille/jobboards',
    (liste) => setLignes((ls) => lignesJb(liste).map((n) => ({ ...n, uid: ls.find((l) => l.origine?.url === n.url)?.uid ?? n.uid }))));
  const { occupe, geste } = useGeste((t) => dire(`Enregistrement refusé : ${t}`, true));
  const [lignes, setLignes] = useState<LigneJb[]>(() => lignesJb(lu ?? []));
  useEffect(() => {
    void relire();
  }, [relire]);
  useEffect(() => {
    if (erreur) dire(erreur, true);
  }, [erreur, dire]);

  // Allumé ou éteint pour moi seul ; une adresse ou un nom changé remplace l'ancien
  const enregistrer = () => {
    const aEcrire = lignes.filter(changee);
    if (!aEcrire.length) return;
    return geste(async () => {
      let liste = lu ?? [];
      for (const l of aEcrire) {
        const url = l.url.trim();
        if (l.origine && url === l.origine.url && l.nom.trim() === l.origine.nom) {
          liste = await appeler<MonJobboard[]>('/veille/jobboards/actif', { methode: 'PUT', corps: { url, actif: l.actif } });
          continue;
        }
        if (l.origine) await appeler(`/veille/jobboards?url=${encodeURIComponent(l.origine.url)}`, { methode: 'DELETE' });
        liste = await appeler<MonJobboard[]>('/veille/jobboards', { methode: 'POST', corps: { url, nom: l.nom.trim(), actif: l.actif } });
      }
      setLu(liste);
      // Une ligne écrite prend la forme rendue ; retouchée entre-temps, elle garde la sienne
      setLignes((ls) => ls.map((l) => {
        const ecrite = aEcrire.find((x) => x.uid === l.uid);
        const j = ecrite && liste.find((x) => meme(ecrite.url, x.url));
        if (!j) return l;
        return l === ecrite ? { ...l, url: j.url, nom: j.nom, actif: j.actif, origine: j } : { ...l, origine: j };
      }));
    });
  };
  useAuto(JSON.stringify(lignes.map((l) => [l.url.trim(), l.nom.trim(), l.actif])), occupe, enregistrer);
  // Les lignes retirées quittent la liste tout de suite, le serveur suit
  const supprimer = (uids: number[]) => {
    const enBase = lignes.filter((l) => uids.includes(l.uid) && l.origine);
    setLignes((ls) => ls.filter((l) => !uids.includes(l.uid)));
    if (!enBase.length) return;
    return geste(async () => {
      let liste = lu ?? [];
      for (const l of enBase) liste = await appeler<MonJobboard[]>(`/veille/jobboards?url=${encodeURIComponent(l.origine!.url)}`, { methode: 'DELETE' });
      setLu(liste);
      dire(`${enBase.length} jobboard(s) retiré(s) de votre veille.`);
    });
  };
  return { lu, lignes, setLignes, erreur, supprimer };
}

// Compte ouvert par Ovrane pour une candidature : jamais son mot de passe
type CompteCree = { id: string; site: string; adresse: string; cree_le: string; entreprise: string; masque?: boolean };

// Comptes créés par Ovrane : lus une fois, masqués ou remontrés, jamais effacés
function useComptesCrees(dire: Dire) {
  const { lu, setLu, erreur, relire } = useLecture<{ comptes: CompteCree[] }>('jobboards', 'crees', '/comptes-crees');
  useEffect(() => {
    void relire();
  }, [relire]);
  useEffect(() => {
    if (erreur) dire(erreur, true);
  }, [erreur, dire]);
  const masquer = async (id: string, masque: boolean) => {
    try {
      await appeler(`/comptes-crees/${encodeURIComponent(id)}`, { methode: 'PUT', corps: { masque } });
      setLu((l) => l && { comptes: l.comptes.map((x) => (x.id === id ? { ...x, masque } : x)) });
    } catch (e) {
      dire(message(e), true);
    }
  };
  return { lu, erreur, masquer };
}

// Verdict du dernier test d'un compte, et sa teinte
type Verdict = 'ok' | 'ko' | 'jamais';
const VERDICTS: { cle: Verdict; groupe: string; onglet: string; eo: string }[] = [
  { cle: 'ok', groupe: 'Session ouverte', onglet: 'Ouvertes', eo: 'env' },
  { cle: 'ko', groupe: 'En échec', onglet: 'En échec', eo: 'ech' },
  { cle: 'jamais', groupe: 'Jamais testé', onglet: 'Jamais testés', eo: 'inad' },
];
const verdict = (e?: Essai): Verdict => (e?.ok === true ? 'ok' : e?.ok === false ? 'ko' : 'jamais');
// Une récupération se dit comme un test : en cours, réussie ou ratée
const statut = (e?: Essai) => {
  const r = e?.sorte === 'recuperation';
  if (e?.en_cours) return `${r ? 'Récupération' : 'Test'} en cours… ${e.depuis_s ?? 0} s`;
  if (e?.ok === true) return r ? 'Mot de passe récupéré' : 'Session ouverte';
  return e?.ok === false ? (r ? 'La récupération a échoué' : 'La connexion a échoué') : 'Jamais testé';
};
// Sans accents ni casse : « welcome » trouve « Welcome »
const plat = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

type Vue = 'tous' | Verdict | 'eteints' | 'crees' | 'masques' | 'mes';
type Suppression = { quoi: 'comptes' | 'mes'; uids: number[] } | null;
// Retrait : les mots de passe partent, sites et adresses restent
const RETRAIT = {
  un: ["Retirer ce compte d'Ovrane ?", "Son mot de passe sera supprimé de ce PC ; le site et l'adresse restent dans vos comptes."],
  plusieurs: ["Retirer ces comptes d'Ovrane ?", 'Leurs mots de passe seront supprimés de ce PC ; les sites et les adresses restent dans vos comptes.'],
};

function Jobboards({ admin }: { admin: boolean }) {
  const { onglet, objet, ouvrir, fermer, estOuvert } = usePanneau();
  const ouvreur = useOuvreur();
  const { dire, vue: avis } = useAvis('avis', true);
  const c = useComptes(dire);
  const m = useMesJobboards(dire);
  const cr = useComptesCrees(dire);
  // Onglet, recherche et brouillons des ajouts gardés d'une visite à l'autre
  const [vue, setVue] = useState<Vue>(() => repris('jobboards:vue', 'tous'));
  const [saisie, setSaisie] = useState(() => repris('jobboards:saisie', ''));
  const [neufCompte, setNeufCompte] = useState(() => repris('jobboards:neufCompte', { site: '', identifiant: '', connexion: '' as '' | Connexion, parent: '' }));
  const [neufJb, setNeufJb] = useState(() => repris('jobboards:neufJb', { nom: '', url: '' }));
  useGarder('jobboards', { vue, saisie, neufCompte, neufJb });
  // Le mot de passe tapé ne se garde nulle part, brouillon compris
  const [mdp, setMdp] = useState('');
  const rangeur = useSyncExternalStore(suivrePont, () => typeof window.pywebview?.api?.ranger_mot_de_passe === 'function', () => false);
  const retireur = useSyncExternalStore(suivrePont, () => typeof window.pywebview?.api?.retirer_mot_de_passe === 'function', () => false);
  // Les comptes où se rattacher : ni rattachés eux-mêmes, ni sans site
  const lies: OptionChoix[] = c.lignes.filter((l) => l.connexion !== 'parent' && l.site.trim()).map((l) => ({ valeur: l.site, nom: l.site }));
  // Sans le pont, rien ne se garde ; sans autre compte, rien où se rattacher
  const voulue = neufCompte.connexion;
  const connexionNeuve: Connexion = voulue && (voulue !== 'ovrane' || rangeur) && (voulue !== 'parent' || lies.length > 0) ? voulue : rangeur ? 'ovrane' : 'premiere';
  const [choixComptes, setChoixComptes] = useState<Set<number>>(new Set());
  const [choixMes, setChoixMes] = useState<Set<number>>(new Set());
  const [suppression, setSuppression] = useState<Suppression>(null);
  const [aRecuperer, setARecuperer] = useState(false);
  // Un site ou une adresse renommés gardent leur fiche le temps qu'elle les suive
  const renomme = useRef<Record<string, number>>({});
  const vol = useRef<number | null>(null);

  // Échap ferme la confirmation, sinon le panneau
  useEchap(() => {
    if (suppression) setSuppression(null);
    else if (onglet) fermer();
  });

  const q = plat(saisie.trim());
  const trouve = (...t: string[]) => !q || plat(t.join(' ')).includes(q);
  const tousComptes = c.lignes.filter((l) => trouve(l.site, l.identifiant));
  const mes = m.lignes.filter((l) => trouve(l.nom, l.url));
  const tousCrees = (cr.lu?.comptes ?? []).filter((x) => trouve(x.site, x.adresse, x.entreprise));
  // Une ligne masquée ne vit plus que dans l'onglet Masqués : jamais effacée
  const surMasques = vue === 'masques';
  const comptes = tousComptes.filter((l) => l.masque === surMasques);
  const crees = tousCrees.filter((x) => !!x.masque === surMasques);
  const verdictDe = (l: Ligne) => verdict(c.essais[l.site]);
  const montre = (l: Ligne) => vue === 'tous' || surMasques || (vue === 'eteints' ? !l.actif : verdictDe(l) === vue);
  const groupes = VERDICTS.map((v) => ({ ...v, lignes: comptes.filter((l) => verdictDe(l) === v.cle && montre(l)) })).filter((g) => g.lignes.length);
  const creesVus = vue === 'tous' || vue === 'crees' || surMasques ? crees : [];
  const visiblesC = tousComptes.filter((l) => !l.masque);
  const nCrees = tousCrees.filter((x) => !x.masque).length;
  const onglets = [
    { cle: 'tous', libelle: 'Tous', classe: '', n: visiblesC.length + nCrees },
    ...VERDICTS.map((v) => ({ cle: v.cle, libelle: v.onglet, classe: `j-${v.cle}`, n: visiblesC.filter((l) => verdictDe(l) === v.cle).length })),
    { cle: 'eteints', libelle: 'Éteints', classe: 'eca', n: visiblesC.filter((l) => !l.actif).length },
    { cle: 'crees', libelle: 'Créés par Ovrane', classe: 'j-crees', n: nCrees },
    { cle: 'masques', libelle: 'Masqués', classe: '', n: tousComptes.length - visiblesC.length + tousCrees.length - nCrees },
    { cle: 'mes', libelle: 'Mes jobboards', classe: '', n: mes.length },
  ];
  const surMes = vue === 'mes';
  const choix = surMes ? choixMes : choixComptes;
  const visibles = surMes ? mes.map((l) => l.uid) : groupes.flatMap((g) => g.lignes.map((l) => l.uid));
  const { toutes, cocher } = useCoches(choix, surMes ? setChoixMes : setChoixComptes, visibles);
  const n = choix.size;

  const poserCompte = (id: number, champ: Partial<Ligne>) => c.setLignes((ls) => ls.map((l) => (l.uid === id ? { ...l, ...champ } : l)));
  const poserJb = (id: number, champ: Partial<LigneJb>) => m.setLignes((ls) => ls.map((l) => (l.uid === id ? { ...l, ...champ } : l)));
  // La fiche suit le nouveau nom ; l'ancien la retrouve tant qu'elle le montre
  const renommerSite = (l: Ligne, saisi: string) => {
    const site = domaine(saisi);
    if (!site || site === l.site) return false;
    if (c.lignes.some((x) => x.site === site)) {
      dire(`${site} a déjà sa ligne.`, true);
      return false;
    }
    renomme.current[l.site] = l.uid;
    // Ses comptes rattachés suivent le nouveau nom
    c.setLignes((ls) => ls.map((x) => (x.uid === l.uid ? { ...x, site } : x.connexion === 'parent' && x.parent === l.site ? { ...x, parent: site } : x)));
    ouvrir('compte', site);
  };
  const changerAdresse = (l: LigneJb, saisie: string) => {
    const url = saisie.trim();
    if (!url || url === l.url) return false;
    renomme.current[l.url] = l.uid;
    poserJb(l.uid, { url });
    ouvrir('jobboard', url);
  };

  // Le coffre de ce PC perd leurs mots de passe ; les lignes restent
  const retirer = async (uids: number[]) => {
    const api = window.pywebview?.api;
    if (!api?.retirer_mot_de_passe) return dire(AIDE_SANS_PONT, true);
    const vises = c.lignes.filter((l) => uids.includes(l.uid));
    const rendus = await Promise.all(vises.map((l) => api.retirer_mot_de_passe!(l.site).catch((): Rendu => ({ ok: false, erreur: ABSENT }))));
    const faits = vises.filter((_, i) => rendus[i].ok).map((l) => l.uid);
    // Supprimé, un compte coupe ceux qui s'y rattachent : ils passent en échec
    const partis = vises.filter((l) => faits.includes(l.uid)).map((l) => l.site);
    c.setLignes((ls) => ls.map((l) => (faits.includes(l.uid) ? { ...l, au_poste: false } : l.connexion === 'parent' && partis.includes(l.parent) ? { ...l, parent: '' } : l)));
    setChoixComptes((s) => new Set([...s].filter((u) => !faits.includes(u))));
    const rate = rendus.find((r) => !r.ok);
    dire(rate ? rate.erreur || ABSENT : faits.length > 1 ? `${faits.length} mots de passe supprimés de ce PC.` : 'Mot de passe supprimé de ce PC.', !!rate);
  };
  // Les jobboards quittent la liste tout de suite ; leur fiche ouverte se ferme
  const supprimer = async ({ quoi, uids }: NonNullable<Suppression>) => {
    if (quoi === 'comptes') await retirer(uids);
    else {
      const ouverte = m.lignes.find((l) => onglet === 'jobboard' && objet !== null && meme(objet, l.url));
      void m.supprimer(uids);
      setChoixMes((s) => new Set([...s].filter((u) => !uids.includes(u))));
      if (ouverte && uids.includes(ouverte.uid)) fermer();
    }
    setSuppression(null);
  };
  // Masquée, une ligne reste au serveur et se retrouve dans l'onglet Masqués
  const masquerComptes = (uids: number[], masque: boolean) => {
    c.setLignes((ls) => ls.map((l) => (uids.includes(l.uid) ? { ...l, masque } : l)));
    setChoixComptes((s) => new Set([...s].filter((u) => !uids.includes(u))));
  };

  const ajouterCompte = async () => {
    const site = domaine(neufCompte.site);
    if (!site) return;
    if (c.lignes.some((l) => l.site === site)) return dire(`${site} a déjà sa ligne.`, true);
    // « ovrane » : rangé d'abord, sinon rien ne s'ajoute
    const range = connexionNeuve === 'ovrane' ? await rangerMot(site, mdp) : null;
    if (range && !range.ok) return dire(range.erreur || AIDE_SANS_PONT, true);
    c.setLignes((ls) => [...ls, ligneNeuve(site, neufCompte.identifiant.trim(), true, connexionNeuve, !!range, connexionNeuve === 'parent' ? neufCompte.parent : '')]);
    setMdp('');
    setNeufCompte((x) => ({ ...x, site: '', identifiant: '', parent: '' }));
    setVue('tous');
    fermer();
  };
  // Tapé dans la fiche : le coffre de ce PC le garde, la ligne le dit
  const rangerDansFiche = async (l: Ligne, mot: string) => {
    const range = await rangerMot(l.site, mot);
    if (!range.ok) return dire(range.erreur || AIDE_SANS_PONT, true);
    poserCompte(l.uid, { au_poste: true });
    dire('Mot de passe rangé sur ce PC.');
  };
  const ajouterJobboard = () => {
    const url = neufJb.url.trim();
    if (!url) return;
    m.setLignes((ls) => [...ls, { uid: ++uidJb, url, nom: neufJb.nom.trim(), actif: true, origine: null }]);
    setNeufJb({ nom: '', url: '' });
    fermer();
  };

  // Glisser une carte sur une autre : l'ordre des essais des plateformes
  const survoler = (e: React.DragEvent<HTMLElement>, cible: Ligne) => {
    const quoi = vol.current;
    if (quoi === null) return;
    e.preventDefault();
    // La moitié visée se lit pendant l'évènement : après, sa cible n'existe plus
    const dessus = moitieAvant(e, e.currentTarget.offsetWidth < (e.currentTarget.parentElement?.clientWidth ?? 0) * 0.7);
    c.setLignes((ls) => deplacer(ls, ls.find((l) => l.uid === quoi)!, ls.find((l) => l.uid === cible.uid)!, dessus));
  };

  const elements: Elements = {
    compte: (site) => {
      const l = c.lignes.find((x) => x.site === site) ?? (site === objet ? c.lignes.find((x) => x.uid === renomme.current[site]) : undefined);
      if (!l) return null;
      const v = verdict(c.essais[l.site]);
      return {
        cle: 'compte', titre: `Compte · ${l.site}`, label: `Compte ${l.site}`,
        pastille: { initiales: initialesDe(l.site), classe: `j-${v}` },
        corps: <FicheCompte l={l} essai={c.essais[l.site]} enCours={c.testEnCours} tester={c.tester} arreter={c.arreter} poser={(champ) => poserCompte(l.uid, champ)}
          renommer={(s) => renommerSite(l, s)} rangeur={rangeur} ranger={(mot) => rangerDansFiche(l, mot)}
          retireur={retireur} retirer={() => setSuppression({ quoi: 'comptes', uids: [l.uid] })}
          lies={lies.filter((o) => o.valeur !== l.site)} enfants={c.lignes.some((x) => x.connexion === 'parent' && x.parent === l.site)} />,
      };
    },
    jobboard: (url) => {
      const l = m.lignes.find((x) => meme(url, x.url)) ?? (url === objet ? m.lignes.find((x) => x.uid === renomme.current[url]) : undefined);
      if (!l) return null;
      const nom = l.nom || sansProtocole(l.url);
      return {
        cle: 'jobboard', titre: `Jobboard · ${nom}`, label: `Jobboard ${nom}`,
        pastille: { initiales: initialesDe(nom), classe: 'j-mes' },
        corps: <FicheJobboard l={l} poser={(champ) => poserJb(l.uid, champ)} changerAdresse={(u) => changerAdresse(l, u)}
          supprimer={() => setSuppression({ quoi: 'mes', uids: [l.uid] })} />,
      };
    },
  };
  // Les ajouts, en dialogue : chacun dans sa fenêtre, sans onglet voisin
  const ajouts: Onglet[] = [
    {
      cle: 'nouveau-compte', titre: 'Ajouter un compte', label: 'Ajouter un compte', groupe: 'nouveau-compte', pied: true,
      corps: <FormAjout pret={!!domaine(neufCompte.site) && (connexionNeuve !== 'ovrane' || !!mdp) && (connexionNeuve !== 'parent' || lies.some((o) => o.valeur === neufCompte.parent))}
        ajouter={ajouterCompte} champs={(id) => (
        <>
          <ChampSaisie id={`${id}-site`} libelle="Site" required autoComplete="off" placeholder="linkedin.com" value={neufCompte.site} onChange={(e) => setNeufCompte((x) => ({ ...x, site: e.target.value }))} />
          <ChampSaisie id={`${id}-ident`} libelle="Identifiant" autoComplete="off" placeholder="identifiant ou e-mail" value={neufCompte.identifiant} onChange={(e) => setNeufCompte((x) => ({ ...x, identifiant: e.target.value }))} />
          <ChampListe id={`${id}-connexion`} libelle="Connexion" value={connexionNeuve} onChange={(e) => setNeufCompte((x) => ({ ...x, connexion: e.target.value as Connexion }))}>
            {CONNEXIONS.map(([v, nom]) => (
              <option key={v} value={v} disabled={(v === 'ovrane' && !rangeur) || (v === 'parent' && !lies.length)} title={v === 'ovrane' && !rangeur ? AIDE_SANS_PONT : undefined}>{nom}</option>
            ))}
          </ChampListe>
          {connexionNeuve === 'ovrane' && (
            <ChampSaisie id={`${id}-mdp`} libelle="Mot de passe" type="password" required autoComplete="new-password" value={mdp} onChange={(e) => setMdp(e.target.value)} />
          )}
          {connexionNeuve === 'parent' && (
            <ChoixCherche id={`${id}-parent`} libelle="Compte lié" valeur={neufCompte.parent} options={lies} choisir={(v) => setNeufCompte((x) => ({ ...x, parent: v }))} />
          )}
          <div className="jb-mentions">
            <p>{"Aucun mot de passe n'est lu, transmis ou enregistré hors de votre ordinateur, tout est chiffré localement, vous ne serez jamais forcé d'utiliser votre vrai compte pour utiliser Ovrane."}</p>
            <p>Nous recommandons de toujours utiliser un compte secondaire jetable ou de laisser Ovrane créer les comptes automatiquement, via un mail défini dans vos paramètres ou bien via le mail @ovrane.net fourni lors de votre inscription.</p>
          </div>
        </>
      )} />,
    },
    {
      cle: 'nouveau-jobboard', titre: 'Ajouter un jobboard', label: 'Ajouter un jobboard', groupe: 'nouveau-jobboard', pied: true,
      corps: <FormAjout pret={!!neufJb.url.trim()} ajouter={ajouterJobboard} champs={(id) => (
        <>
          <ChampSaisie id={`${id}-nom`} libelle="Nom" autoComplete="off" value={neufJb.nom} onChange={(e) => setNeufJb((x) => ({ ...x, nom: e.target.value }))} />
          <ChampSaisie id={`${id}-url`} libelle="Adresse" required type="url" autoComplete="off" placeholder="https://…/offres" value={neufJb.url} onChange={(e) => setNeufJb((x) => ({ ...x, url: e.target.value }))} />
        </>
      )} />,
    },
  ];

  // L'admin règle le test de connexion : son modèle, donc sa clé, ses tours, son délai
  const ongletAdmin: Onglet = {
    cle: 'admin', titre: 'Admin', label: 'Administration de la page Jobboards', admin: true, groupe: 'admin', pied: true,
    corps: <AdminTest actif={estOuvert('admin')} />,
  };

  const ajout = surMes ? 'nouveau-jobboard' : 'nouveau-compte';
  const suggestions = [...c.lignes.flatMap((l) => [l.site, l.identifiant]), ...m.lignes.flatMap((l) => [l.nom, sansProtocole(l.url)])].filter(Boolean);
  return (
    <>
      <Fenetre id="jobboards" as="main" className="tableau" aria-label="Jobboards" titrePrise="Glisser pour détacher les jobboards">
        <BarreOutils recherche={{ section: 'jobboards', suggestions, valeur: saisie, changer: setSaisie, placeholder: 'Jobboard, identifiant…', 'aria-label': 'Rechercher dans les jobboards' }}
          ajout={{ libelle: surMes ? 'Ajouter un jobboard' : 'Ajouter un compte', title: surMes ? 'Ajouter un jobboard' : 'Ajouter un compte', 'aria-haspopup': 'dialog', 'aria-expanded': estOuvert(ajout), ...ouvreur(ajout) }}>
          {!surMes && (c.recupere ? (
            <Action txt icone={ICONES.arret} title="Arrêter la récupération des comptes" onClick={c.arreterRecuperation}>Arrêter</Action>
          ) : c.recuperables.length > 0 && (
            <Action txt icone={ICONES.reprendre} title="Récupérer mes comptes" aria-haspopup="dialog" onClick={() => setARecuperer(true)}>Récupérer mes comptes</Action>
          ))}
          {admin && (
            <Action icone={ICONES.reglages} allume={onglet === 'admin'} aria-pressed={onglet === 'admin'} title="Administration" aria-label="Administration"
              onClick={() => (onglet === 'admin' ? fermer() : ouvrir('admin'))} />
          )}
        </BarreOutils>
        <div className="onglets-fe jb-etats" role="tablist" aria-label="Comptes et jobboards">
          {onglets.map((o) => (
            <button key={o.cle} type="button" role="tab" aria-selected={vue === o.cle} className={`onglet-fe${o.cle === 'mes' ? ' jb-sep' : ''}`} onClick={() => setVue(o.cle as Vue)}>
              {o.classe && <span className={`trait ${o.classe}`} aria-hidden="true" />}
              {o.libelle}
              <b>{o.n}</b>
            </button>
          ))}
        </div>
        {n > 0 && (
          <div className="bande-sel" role="group" aria-label="Sélection">
            <span className="bs-n">{n} sélectionné{n > 1 ? 's' : ''}</span>
            {!toutes && <Action className="bs-tout" onClick={() => cocher(visibles, true)}>Tout sélectionner</Action>}
            {surMes ? (
              <ActionSupprimer n={n} title={`Supprimer ${n} jobboard(s)`} aria-haspopup="dialog" onClick={() => setSuppression({ quoi: 'mes', uids: [...choix] })} />
            ) : (
              <>
                <Action icone={ICONES.oeil} onClick={() => masquerComptes([...choix], !surMasques)}>{surMasques ? 'Afficher' : 'Masquer'}</Action>
                <Action rouge icone={ICONES.supprimer} disabled={!retireur} title={retireur ? `Retirer ${n} compte(s) d'Ovrane` : AIDE_SANS_PONT} aria-haspopup="dialog"
                  onClick={() => setSuppression({ quoi: 'comptes', uids: [...choix] })}><span><span className="txt">Retirer </span>({n})</span></Action>
              </>
            )}
            <BoutonFermer titre="Tout désélectionner" onClick={() => (surMes ? setChoixMes : setChoixComptes)(new Set())} />
          </div>
        )}
        {suppression && (
          <Confirmer question={suppression.quoi === 'comptes' ? RETRAIT[suppression.uids.length > 1 ? 'plusieurs' : 'un'][0] : `Supprimer ${suppression.uids.length > 1 ? `${suppression.uids.length} jobboards` : 'ce jobboard'} ?`}
            detail={suppression.quoi === 'comptes' ? RETRAIT[suppression.uids.length > 1 ? 'plusieurs' : 'un'][1] : 'Ils ne seront plus fouillés pour vous.'}
            action={suppression.quoi === 'comptes' ? 'Retirer' : 'Supprimer'} onAnnuler={() => setSuppression(null)} onConfirmer={() => supprimer(suppression)} />
        )}
        {aRecuperer && (
          <Confirmer question={c.recuperables.length > 1 ? `Récupérer ces ${c.recuperables.length} comptes ?` : 'Récupérer ce compte ?'}
            detail={`Ovrane demande un nouveau mot de passe ${c.recuperables.length > 1 ? 'aux sites' : 'au site'} et le range sur ce PC ; l'ancien ne servira plus.`}
            action="Récupérer" onAnnuler={() => setARecuperer(false)} onConfirmer={() => {
              c.recuperer(c.recuperables);
              setARecuperer(false);
            }} />
        )}
        <div className="defile jb-defile">
          {surMes ? (
            <div className="jb-mes">
              {mes.map((l) => {
                const coche = choixMes.has(l.uid);
                const nom = l.nom || sansProtocole(l.url);
                return (
                  <div key={l.uid} role="button" aria-label={nom} className={`jb-m j-mes${coche ? ' coche' : ''}${l.actif ? '' : ' eteint'}${onglet === 'jobboard' && objet !== null && meme(objet, l.url) ? ' ouverte' : ''}`}
                    {...ouvrable('jobboard', l.url, () => ouvrir('jobboard', l.url))}>
                    <button type="button" role="checkbox" aria-checked={coche} className="hexa j-mes" title="Sélectionner" aria-label={`Sélectionner ${nom}`} onClick={(e) => {
                      e.stopPropagation();
                      cocher([l.uid], !coche);
                    }}>
                      <span className="h-ini">{initialesDe(nom)}</span>{ICONES.coche}
                    </button>
                    <span className="jb-id"><span className="jb-nom" title={nom}>{nom}</span><span className="jb-dom mono" title={l.url}>{sansProtocole(l.url)}</span></span>
                    <label className="inter seul" title="Fouillé pour moi" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label={`Jobboard ${nom} actif`} checked={l.actif} onChange={(e) => poserJb(l.uid, { actif: e.target.checked })} />
                    </label>
                    <Action icone={ICONES.sortie} title="Ouvrir" aria-label={`Ouvrir ${nom}`} disabled={!lienSur(l.url)} onClick={(e) => {
                      e.stopPropagation();
                      window.open(lienSur(l.url), '_blank', 'noopener,noreferrer');
                    }} />
                  </div>
                );
              })}
              {!mes.length && <p className="vide-liste">{m.erreur || (m.lu ? 'Aucun jobboard' : 'Lecture des jobboards…')}</p>}
            </div>
          ) : (
            <>
              {groupes.map((g) => (
                <section key={g.cle} className="jb-groupe" aria-label={g.groupe}>
                  <h3 className={`jb-g-tete j-${g.cle}`}><i className="jb-voy" aria-hidden="true" /><span className="jb-cap">{g.groupe}</span><b>{g.lignes.length}</b></h3>
                  <div className="jb-grille">
                    {g.lignes.map((l) => {
                      const e = c.essais[l.site];
                      const coche = choixComptes.has(l.uid);
                      return (
                        <div key={l.uid} role="button" aria-label={l.site} title={AIDE_ORDRE} draggable
                          className={`jb-c j-${g.cle}${coche ? ' coche' : ''}${l.actif ? '' : ' eteint'}${e?.en_cours ? ' cours' : ''}${onglet === 'compte' && objet === l.site ? ' ouverte' : ''}`}
                          {...ouvrable('compte', l.site, () => ouvrir('compte', l.site))}
                          onDragStart={(ev) => {
                            vol.current = l.uid;
                            ev.dataTransfer.effectAllowed = 'move';
                            // Firefox n'ouvre un glissement que si des données sont posées
                            ev.dataTransfer.setData('text/plain', '');
                          }}
                          onDragOver={(ev) => survoler(ev, l)}
                          onDragEnd={() => {
                            vol.current = null;
                          }}>
                          <button type="button" role="checkbox" aria-checked={coche} className={`hexa j-${g.cle}`} title="Sélectionner" aria-label={`Sélectionner ${l.site}`} onClick={(ev) => {
                            ev.stopPropagation();
                            cocher([l.uid], !coche);
                          }}>
                            <span className="h-ini">{initialesDe(l.site)}</span>{ICONES.coche}
                          </button>
                          <span className="jb-id"><span className="jb-nom" title={l.site}>{l.site}</span></span>
                          <label className="inter seul" title={AIDE_ACTIF} onClick={(ev) => ev.stopPropagation()}>
                            <input type="checkbox" aria-label={`Compte ${l.site} actif`} checked={l.actif} onChange={(ev) => poserCompte(l.uid, { actif: ev.target.checked })} />
                          </label>
                          <span className="jb-mil">
                            <span className="jb-ident mono" title={l.identifiant}>{l.identifiant || '—'}</span>
                            {e?.ok === false && !e.en_cours && e.detail && <span className="jb-motif" title={e.detail}>{e.detail}</span>}
                          </span>
                          <span className="jb-etat">
                            <i className="jb-voy" aria-hidden="true" />
                            {e?.en_cours ? <span>{e.sorte === 'recuperation' ? 'Récupération en cours' : 'Test en cours'}</span> : e?.teste_le && e.ok !== null
                              ? <span className="mono">{quand(e.teste_le).slice(0, 5)}<span className="jb-heure">{quand(e.teste_le).slice(5)}</span></span>
                              : <span>{e?.ok === false ? 'En échec' : 'Jamais testé'}</span>}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
              {creesVus.length > 0 && (
                <section className="jb-groupe" aria-label="Créés par Ovrane">
                  <h3 className="jb-g-tete j-crees"><i className="jb-voy" aria-hidden="true" /><span className="jb-cap">Créés par Ovrane</span><b>{creesVus.length}</b></h3>
                  <div className="jb-grille">
                    {creesVus.map((x) => {
                      // Sa récupération se dit sur sa ligne, comme un test ; arrêtée, plus rien
                      const r = c.essais[x.site];
                      const e = r?.sorte === 'recuperation' && (r.en_cours || r.ok !== null) ? r : undefined;
                      return (
                        <div key={x.id} className={`jb-c j-crees${e?.en_cours ? ' cours' : ''}`}>
                          <span className="hexa" aria-hidden="true">{initialesDe(x.site)}</span>
                          <span className="jb-id"><span className="jb-nom" title={x.site}>{x.site}</span><span className="jb-ident mono" title={x.adresse}>{x.adresse}</span></span>
                          <span className="jb-etat">
                            {e ? <><i className={`jb-voy j-${verdict(e)}`} aria-hidden="true" /><span title={e.ok === false ? e.detail : statut(e)}>{e.en_cours ? 'Récupération…' : e.ok ? 'Récupéré' : 'Échec'}</span></>
                              : <span className="mono">{jourMois(x.cree_le)}</span>}
                            {x.entreprise && <span className="jb-dom" title={x.entreprise}>{x.entreprise}</span>}
                          </span>
                          <Action className="jb-copier" icone={ICONES.dupliquer} title="Copier l'adresse" aria-label={`Copier l'adresse ${x.adresse}`}
                            onClick={() => void navigator.clipboard.writeText(x.adresse).then(() => dire('Adresse copiée.'), () => dire('Copie refusée par le navigateur.', true))} />
                          <Action className="jb-oublier" icone={ICONES.oeil} title={x.masque ? 'Afficher' : 'Masquer'} aria-label={`${x.masque ? 'Afficher' : 'Masquer'} le compte ${x.site}`}
                            onClick={() => void cr.masquer(x.id, !x.masque)} />
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
              {!groupes.length && !creesVus.length && (
                <p className="vide-liste">{vue === 'crees' ? cr.erreur || (cr.lu ? 'Aucun compte créé par Ovrane' : 'Lecture des comptes…') : surMasques ? 'Aucun compte masqué' : c.lus ? 'Aucun compte' : 'Lecture des comptes…'}</p>
              )}
            </>
          )}
        </div>
        {avis}
      </Fenetre>
      <Panneau elements={elements} onglets={admin ? [ongletAdmin, ...ajouts] : ajouts} />
    </>
  );
}

// Un ajout en dialogue : ses champs, puis Annuler et Ajouter au pied de sa fenêtre
function FormAjout({ pret, ajouter, champs }: { pret: boolean; ajouter: () => void; champs: (id: string) => React.ReactNode }) {
  const { fermer } = usePanneau();
  // Le panneau garde une copie cachée de l'onglet : chaque copie a ses propres id
  const id = useId();
  return (
    <form id={id} className="jb-form" onSubmit={(e) => {
      e.preventDefault();
      ajouter();
    }}>
      {champs(id)}
      <AuPied>
        <Action onClick={fermer}>Annuler</Action>
        <Action plein type="submit" form={id} iconeApres={ICONES.plus} disabled={!pret}>Ajouter</Action>
      </AuPied>
    </form>
  );
}

// Réglages du serveur pour le test ; un modèle du catalogue porte sa clé
type ReglagesTest = Record<string, unknown> & { modeles: { nom: string; modele?: string; cle_api?: boolean }[]; candidature_modele: string };
const CHAMPS_TEST = ['jobboards_modele', 'jobboards_tours', 'jobboards_timeout_secondes'];

// Admin : le modèle du test, la clé qui part avec lui, ses tours et son délai
function AdminTest({ actif }: { actif: boolean }) {
  const id = useId();
  const [lus, setLus] = useState<ReglagesTest | null>(null);
  const [valeurs, setValeurs] = useState<Record<string, unknown>>({});
  const [erreur, setErreur] = useState('');
  const { geste } = useGeste(setErreur);
  useParametresOuverts<ReglagesTest>(actif, (p) => {
    setLus(p);
    setValeurs(p);
  }, setErreur);
  const changes = lus ? CHAMPS_TEST.filter((c) => valeurs[c] !== lus[c]) : [];
  const poser = (cle: string, v: unknown) => setValeurs((x) => ({ ...x, [cle]: v }));
  const nombre = (cle: string) => (e: React.ChangeEvent<HTMLInputElement>) => poser(cle, e.target.value === '' ? '' : Number(e.target.value));
  const choisi = String(valeurs.jobboards_modele ?? '');
  // Celui qui part vraiment : le choisi s'il est au catalogue, sinon celui de la candidature
  const parti = lus?.modeles.find((m) => m.nom === (lus.modeles.some((x) => x.nom === choisi) ? choisi : lus.candidature_modele));
  // Chaque changement s'enregistre seul ; un nombre vide ou hors bornes attend
  const tours = Number(valeurs.jobboards_tours);
  const delai = valeurs.jobboards_timeout_secondes;
  const pret = valeurs.jobboards_tours !== '' && tours >= 1 && tours <= 100
    && delai !== '' && Number(delai) >= 60;
  const corps = Object.fromEntries(changes.map((c) => [c, valeurs[c]]));
  useEnvoiPose(pret && changes.length ? JSON.stringify(corps) : '', () => geste(async () => {
    const r = await appeler<ReglagesTest>('/parametres', { methode: 'PUT', corps });
    setLus(r);
    // Ce qui a changé pendant l'envoi garde sa saisie
    setValeurs((v) => ({ ...r, ...Object.fromEntries(CHAMPS_TEST
      .filter((c) => v[c] !== valeurs[c]).map((c) => [c, v[c]])) }));
  }));
  return (
    <form id={id} className="jb-admin" aria-label="Test de connexion" onSubmit={(e) => e.preventDefault()}>
      {erreur && <p className="avis-fiche erreur" role="alert">{erreur}</p>}
      {lus && (
        <SectionFiche titre="Test de connexion">
          <ChampListe id={`${id}-modele`} libelle="Modèle" value={choisi} onChange={(e) => poser('jobboards_modele', e.target.value)}>
            <OptionsModele modeles={lus.modeles} vide={`— celui de la candidature${lus.candidature_modele ? ` · ${lus.candidature_modele}` : ''} —`} valeur={choisi} />
          </ChampListe>
          <div className="jb-cle">
            <span className="jb-garde">{parti?.cle_api ? `Clé de ${parti.nom}` : 'Aucune clé'}</span>
            <LienIllusion vers="parametres-serveur" className="action" title="Les modèles et leurs clés">Modèles du serveur<span className="ico">{ICONES.fleche}</span></LienIllusion>
          </div>
          <ChampSaisie id={`${id}-tours`} libelle="Tours de modèle" type="number" min={1} max={100} value={String(valeurs.jobboards_tours ?? '')} onChange={nombre('jobboards_tours')} />
          <ChampSaisie id={`${id}-delai`} libelle="Délai (s)" type="number" min={60} value={String(valeurs.jobboards_timeout_secondes ?? '')} onChange={nombre('jobboards_timeout_secondes')} />
        </SectionFiche>
      )}
    </form>
  );
}

// En-tête d'une fiche : titre et sous-titre, voisines, croix
function TeteFiche({ sorte, objet, classe, titre, sous }: { sorte: string; objet: string; classe: string; titre: string; sous: React.ReactNode }) {
  const { ouvrir } = usePanneau();
  // Précédente ou suivante : la voisine dans la liste montrée
  const voisine = (pas: number) => {
    const lignes = [...document.querySelectorAll<HTMLElement>(`[data-fen=jobboards] [data-ouvre="${sorte}"][data-objet]`)];
    const i = lignes.findIndex((l) => l.dataset.objet === objet);
    const l = i < 0 ? undefined : lignes[i + pas];
    if (!l?.dataset.objet) return;
    l.scrollIntoView({ block: 'nearest' });
    ouvrir(sorte, l.dataset.objet);
  };
  return (
    <div className={`fe-tete ${classe}`}>
      <div className="fe-titre">
        <h3 title={titre}>{titre}</h3>
        <div className="fe-meta">{sous}</div>
      </div>
      <div className="fe-nav">
        <button type="button" className="f-btn fe-haut" title="Précédente" aria-label="Fiche précédente" onClick={() => voisine(-1)}>{ICONES.suite}</button>
        <button type="button" className="f-btn" title="Suivante" aria-label="Fiche suivante" onClick={() => voisine(1)}>{ICONES.suite}</button>
      </div>
    </div>
  );
}

// Valeur corrigée sur place, posée en quittant le champ ; refusée, elle revient
function Valeur({ valeur, poser, ...input }: Omit<ComponentPropsWithoutRef<'input'>, 'value'> & { valeur: string; poser: (v: string) => boolean | void }) {
  const [saisie, setSaisie] = useState(valeur);
  useEffect(() => setSaisie(valeur), [valeur]);
  return (
    <input className="jb-val" maxLength={LIMITES.adresse} value={saisie} onChange={(e) => setSaisie(e.target.value)} onBlur={() => {
      if (saisie.trim() !== valeur && poser(saisie) === false) setSaisie(valeur);
    }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape' && saisie !== valeur) {
          e.preventDefault();
          setSaisie(valeur);
        }
      }} {...input} />
  );
}

// Fiche d'un compte : sa session, son compte, puis le retrait et le masquage
function FicheCompte({ l, essai, enCours, tester, arreter, poser, renommer, rangeur, ranger, retireur, retirer, lies, enfants }: {
  l: Ligne; essai?: Essai; enCours: string; tester: (site: string) => void; arreter: (site: string) => void; poser: (champ: Partial<Ligne>) => void;
  renommer: (site: string) => boolean | void; rangeur: boolean; ranger: (mot: string) => Promise<void>; retireur: boolean; retirer: () => void;
  lies: OptionChoix[]; enfants: boolean;
}) {
  // Rattaché : la liste des comptes remplace le mot de passe ; le lien part au choix
  const [lier, setLier] = useState(false);
  const mode = lier ? 'parent' : l.connexion;
  const id = useId();
  const v = verdict(essai);
  const teste = essai?.teste_le && essai.ok !== null ? `${quand(essai.teste_le)}${essai.duree_s ? ` · ${essai.duree_s} s` : ''}` : '';
  const garde = l.au_poste ? 'Sur ce poste' : l.enregistre ? 'Coffre' : '';
  // Tapé ici, il part au coffre de ce PC en quittant le champ, puis s'efface
  const [mot, setMot] = useState('');
  const poserMot = () => {
    if (!mot) return;
    void ranger(mot);
    setMot('');
  };
  return (
    <div className={`jb-fiche j-${v}`}>
      <TeteFiche sorte="compte" objet={l.site} classe={`j-${v}`} titre={l.site}
        sous={<span className={`eo ${VERDICTS.find((x) => x.cle === v)!.eo}`}>{statut(essai)}</span>} />
      <div className="jb-corps">
        <section className={`jb-session${essai?.en_cours ? ' cours' : ''}`} aria-label="Dernier test">
          <span className="jb-s-voy" aria-hidden="true"><i className="jb-voy" /></span>
          <span className="jb-s-txt" role="status"><b>{statut(essai)}</b>{teste && <span className="mono">{teste}</span>}</span>
          {v === 'ko' && !essai?.en_cours && essai?.detail && <p className="jb-s-motif">{essai.detail}</p>}
          {essai?.en_cours ? (
            <Action className="jb-tester" icone={ICONES.arret} disabled={essai.arret} onClick={() => arreter(l.site)}>
              {essai.sorte === 'recuperation' ? (essai.arret ? 'Arrêt de la récupération…' : 'Arrêter la récupération') : essai.arret ? 'Arrêt du test…' : 'Arrêter le test'}
            </Action>
          ) : l.connexion === 'manuel' ? (
            <Action className="jb-tester" icone={ICONES.marche} disabled title={AIDE_MANUEL}>Tester la connexion</Action>
          ) : (
            <Action className="jb-tester" icone={ICONES.marche} disabled={enCours !== ''} title={enCours ? `Test en cours : ${enCours}` : l.connexion === 'premiere' ? AIDE_SE_CONNECTER : AIDE_TESTER}
              onClick={() => tester(l.site)}>{l.connexion === 'premiere' ? 'Se connecter' : 'Tester la connexion'}</Action>
          )}
        </section>
        <section className="jb-bloc" aria-label="Compte">
          <h3 className="jb-cap">Compte</h3>
          <ul className="liste-f">
            <li><span className="lib-champ">Identifiant</span><Valeur className="jb-val mono" aria-label={`Identifiant · ${l.site}`} placeholder="identifiant ou e-mail" valeur={l.identifiant} poser={(v2) => poser({ identifiant: v2.trim() })} /></li>
            <li><span className="lib-champ">Connexion</span>
              <select className="saisie jb-choix" aria-label={`Connexion · ${l.site}`} value={mode} onChange={(e) => {
                const choisi = e.target.value as Connexion;
                setLier(choisi === 'parent' && l.connexion !== 'parent');
                if (choisi !== 'parent') poser({ connexion: choisi, parent: '' });
              }}>
                {CONNEXIONS.map(([c, nom]) => (
                  <option key={c} value={c} disabled={c === 'parent' && l.connexion !== 'parent' && (enfants || !lies.length)}
                    title={c === 'parent' && enfants ? 'Des comptes y sont rattachés' : undefined}>{nom}</option>
                ))}
              </select>
            </li>
            {mode === 'parent' && (
              <li><span className="lib-champ">Compte lié</span>
                <ChoixCherche nu id={`${id}-parent`} libelle={`Compte lié · ${l.site}`} valeur={l.parent} options={lies} choisir={(p) => {
                  setLier(false);
                  poser({ connexion: 'parent', parent: p });
                }} />
              </li>
            )}
            {mode !== 'parent' && (l.connexion === 'ovrane' || garde) && (
              <li title={rangeur ? undefined : AIDE_POSTE}><span className="lib-champ">Mot de passe</span>
                {rangeur && l.connexion === 'ovrane' ? (
                  <input className="jb-val mono" type="password" autoComplete="new-password" maxLength={LIMITES.ligne} aria-label={`Mot de passe · ${l.site}`}
                    placeholder={garde ? '••••••••' : 'mot de passe'} value={mot} onChange={(e) => setMot(e.target.value)} onBlur={poserMot}
                    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
                ) : garde && <span className="d mono" aria-label="Enregistré">••••••••</span>}
                <span className={`jb-garde${garde ? '' : ' d'}`}>{garde || 'Aucun'}</span>
              </li>
            )}
            <li><span className="lib-champ">Site</span><Valeur aria-label="Site" placeholder="linkedin.com" valeur={l.site} poser={renommer} /></li>
            <li><span className="lib-champ">Actif</span><label className="inter seul" title={AIDE_ACTIF}><input type="checkbox" aria-label={`Compte ${l.site} actif`} checked={l.actif} onChange={(e) => poser({ actif: e.target.checked })} /></label></li>
            {l.ajoute_le && <li><span className="lib-champ">Ajouté le</span><span className="d mono">{jourMois(l.ajoute_le)}</span></li>}
          </ul>
        </section>
        <div className="jb-pied">
          <Action className="jb-suppr" icone={ICONES.supprimer} disabled={!retireur} title={retireur ? undefined : AIDE_SANS_PONT} aria-haspopup="dialog" onClick={retirer}>{"Retirer d'Ovrane"}</Action>
          <Action className="jb-masquer" icone={ICONES.oeil} onClick={() => poser({ masque: !l.masque })}>{l.masque ? 'Afficher le compte' : 'Masquer le compte'}</Action>
        </div>
      </div>
    </div>
  );
}

// Fiche d'un de mes jobboards : nom, adresse, actif, puis le retrait
function FicheJobboard({ l, poser, changerAdresse, supprimer }: { l: LigneJb; poser: (champ: Partial<LigneJb>) => void; changerAdresse: (url: string) => boolean | void; supprimer: () => void }) {
  const nom = l.nom || sansProtocole(l.url);
  return (
    <div className="jb-fiche j-mes">
      <TeteFiche sorte="jobboard" objet={l.url} classe="j-mes" titre={nom}
        sous={<><span className="mono jb-meta">{sansProtocole(l.url)}</span><span className={`eo ${l.actif ? 'env' : 'eca'}`}>{l.actif ? 'Actif' : 'Éteint'}</span></>} />
      <div className="jb-corps">
        <section className="jb-bloc" aria-label="Jobboard">
          <h3 className="jb-cap">Jobboard</h3>
          <ul className="liste-f">
            <li><span className="lib-champ">Nom</span><Valeur aria-label="Nom du jobboard" placeholder="nom" valeur={l.nom} poser={(v) => poser({ nom: v.trim() })} /></li>
            <li><span className="lib-champ">Adresse</span><Valeur className="jb-val mono" type="url" aria-label="Adresse du jobboard" placeholder="https://…/offres" valeur={l.url} poser={changerAdresse} /></li>
            <li><span className="lib-champ">Actif</span><label className="inter seul" title="Fouillé pour moi"><input type="checkbox" aria-label={`Jobboard ${nom} actif`} checked={l.actif} onChange={(e) => poser({ actif: e.target.checked })} /></label></li>
          </ul>
          <Action className="jb-ouvrir" iconeApres={ICONES.sortie} disabled={!lienSur(l.url)} onClick={() => window.open(lienSur(l.url), '_blank', 'noopener,noreferrer')}>Ouvrir le jobboard</Action>
        </section>
        <div className="jb-pied"><Action className="jb-suppr" icone={ICONES.supprimer} onClick={supprimer}>Supprimer le jobboard</Action></div>
      </div>
    </div>
  );
}
