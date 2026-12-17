'use client';

import './profil.css';
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { appeler } from '../../api';
import { repris, useGarder } from '../../stockage';
import { Fenetre, usePanneau, type ArbreDepart } from '../../dock/Dock';
import { BoutonFermer, Confirmer, Panneau, type Elements, type Onglet } from '../../dock/Panneau';

import type { ProprietesPage } from '../liste';
import { libelleDonnee, titreProfil, type ChampSchema } from './champs';
import { EditeurProfil, useEditeur, type EtatProfil, type Profil } from './editeur';
import { useUIStore } from '@/lib/uiStore';
import { useModeLogiciel } from '@/features/logiciel/contexte';
import { useEchap, useGeste } from '../commun';
import { Action } from '../../elements/Action';
import { BarreOutils } from '../../elements/BarreOutils';
import { ouvrable, useCoches } from '../../elements/Case';
import { ICONES } from '../../elements/icones';
import { useAvis, type Dire } from '../../elements/Avis';
import { message, nomProfil, sansJson } from '../../elements/format';
import { initialesDe } from '../../partage/FicheEntreprise';
import { CHAMP_VIERGE, ChampsDuProfil, champVersEnvoi, useFormChamp } from './FormChampProfil';
import { PageDock } from '../../activite/PageDock';
import { LIMITES } from '../../elements/Champ';

type ProfilDispo = { nom: string; chemin: string };
type Manque = { cle: string; libelle: string };
type Demandee = { cle: string; libelles?: string[]; sites?: string[] };
type Lu = { origine: Profil; etat: EtatProfil };
type Filtre = 'tous' | 'ok' | 'ac' | 'ko';
// Ce que dit un profil : son néon, sa teinte, ses champs à reprendre
type Bilan = { cle: Filtre; libelle: string; classe: string; eo: string; champs: { libelle: string; manque: boolean }[] };

const SANS_ETAT: EtatProfil = { manquants: [], a_completer: [] };
const VIDE: Profil = {};
// Le constructeur refuse un profil sans expérience : la carte le dit
const neuve = (): Profil => ({ experiences: [{}] });
const FILTRES: { cle: Filtre; libelle: string; classe: string }[] = [
  { cle: 'tous', libelle: 'Tous', classe: '' }, { cle: 'ok', libelle: 'Complets', classe: 'p-ok' },
  { cle: 'ac', libelle: 'À confirmer', classe: 'p-ac' }, { cle: 'ko', libelle: 'Non exploitables', classe: 'p-ko' },
];

// Champ obligatoire vide : inexploitable ; donnée déduite : à confirmer
function bilanDe(etat: EtatProfil, incomplet: Manque[], schema: ChampSchema[]): Bilan {
  const manquants = [...incomplet, ...etat.manquants.filter((m) => !incomplet.some((x) => x.cle === m.cle))];
  const champs = [...manquants.map((m) => ({ libelle: m.libelle, manque: true })), ...etat.a_completer.map((d) => ({ libelle: libelleDonnee(d.cle, schema), manque: false }))];
  if (manquants.length) return { cle: 'ko', libelle: 'Non exploitable', classe: 'p-ko', eo: 'ech', champs };
  if (etat.a_completer.length) return { cle: 'ac', libelle: 'À confirmer', classe: 'p-ac', eo: 'main', champs };
  return { cle: 'ok', libelle: 'Complet', classe: 'p-ok', eo: 'env', champs };
}

const TEL = '(max-width: 599px)';
const suivreTel = (f: () => void) => {
  const m = window.matchMedia(TEL);
  m.addEventListener('change', f);
  return () => m.removeEventListener('change', f);
};
// Téléphone : la fiche prend toute la largeur, la liste revient à sa fermeture
const ARBRE: ArbreDepart = (zone, style, { ecart }) => {
  const lp = parseFloat(style.getPropertyValue('--panneau')) || 440;
  return { dir: 'row', enfants: [{ id: 'profils' }, { id: 'panneau' }], parts: window.matchMedia(TEL).matches ? [0, zone.w] : [Math.max(zone.w - lp - ecart, 470), lp] };
};

export default function PageProfil({ compte, recherche }: ProprietesPage) {
  const params = new URLSearchParams(recherche);
  const depart = compte.admin && params.get('champ') !== null ? 'champ' : params.get('nouveau') ? 'nouveau' : null;
  // Sans minimum sur téléphone : les profils s'effacent derrière la fiche ouverte
  const tel = useSyncExternalStore(suivreTel, () => window.matchMedia(TEL).matches, () => false);
  return (
    <PageDock id="profil" principal="profils" panneau={depart} arbre={ARBRE}
      fenetres={{ profils: { mini: [tel ? 0 : 470, 300], pref: [760, 420], flot: [900, 600] }, panneau: { flot: [480, 640] } }}>
      <Profils admin={compte.admin} depart={depart} fiche={params.get('fiche')} champ={params.get('champ')} libelle={params.get('libelle')} />
    </PageDock>
  );
}

function Profils({ admin, depart, fiche, champ, libelle }: { admin: boolean; depart: string | null; fiche: string | null; champ: string | null; libelle: string | null }) {
  const { onglet, objet, ouvrir, fermer } = usePanneau();
  // Un lien vers un panneau l'ouvre aussi sur une section déjà visitée
  useEffect(() => {
    if (depart) ouvrir(depart);
  }, [depart, ouvrir]);
  // Profils, leurs états, recherche et filtre gardés d'une visite à l'autre
  const [profils, setProfils] = useState(() => repris<ProfilDispo[] | null>('profil:profils', null));
  const [incomplets, setIncomplets] = useState(() => repris<Record<string, Manque[]>>('profil:incomplets', {}));
  const [etats, setEtats] = useState(() => repris<Record<string, EtatProfil>>('profil:etats', {}));
  const [schema, setSchema] = useState(() => repris<ChampSchema[]>('profil:schema', []));
  // Profils déjà lus : en changer ne relit rien, un geste les relit
  const [lus, setLus] = useState(() => repris<Record<string, Lu>>('profil:lus', {}));
  const [saisie, setSaisie] = useState(() => repris('profil:saisie', ''));
  const [filtre, setFiltre] = useState(() => repris<Filtre>('profil:filtre', 'tous'));
  useGarder('profil', { etats, saisie, filtre });
  useGarder('profil', { profils, incomplets, schema, lus }, true);
  const { dire, vue } = useAvis('avis', true);
  // Le logiciel n'a pas la page Compte du site : sa déconnexion est dans Réglages
  const logiciel = useModeLogiciel();
  const [selection, setSelection] = useState<Set<string>>(() => new Set());
  const [confirmer, setConfirmer] = useState(false);
  // Alertes d'un profil inexploitable refermées le temps de la visite
  const [fermees, setFermees] = useState<Set<string>>(() => new Set());
  const { occupe, geste } = useGeste((t) => dire(t, true));
  const montre = onglet === 'profil' ? objet : null;

  const relireListe = useCallback(async () => {
    const [liste, inc, sch] = await Promise.all([
      appeler<ProfilDispo[]>('/profils-candidature'),
      appeler<{ profils: Record<string, Manque[]> }>('/profils-incomplets').catch(() => ({ profils: {} })),
      // Sans base partagée ni manque à dire, l'éditeur s'ouvre comme avant
      appeler<{ champs: ChampSchema[] }>('/schema-profil').catch(() => ({ champs: [] })),
    ]);
    // L'état de chaque profil : son néon, ses champs à reprendre, son filtre
    const etatsLus = await Promise.all(liste.map((p) => appeler<EtatProfil>(`/profils-candidature/${encodeURIComponent(p.nom)}/etat`).catch(() => SANS_ETAT)));
    setProfils(liste);
    setIncomplets(inc.profils ?? {});
    setEtats(Object.fromEntries(liste.map((p, i) => [p.nom, etatsLus[i]])));
    setSchema((avant) => (JSON.stringify(avant) === JSON.stringify(sch.champs) ? avant : sch.champs));
    return liste;
  }, []);

  // Un profil et son état, relus : ses fiches ouvertes se remettent à jour
  const lire = useCallback(async (nom: string) => {
    try {
      const [lu, etat] = await Promise.all([
        appeler<{ contenu: string }>(`/profils-candidature/${encodeURIComponent(nom)}`),
        appeler<EtatProfil>(`/profils-candidature/${encodeURIComponent(nom)}/etat`).catch(() => SANS_ETAT),
      ]);
      const origine: Profil = JSON.parse(lu.contenu);
      setLus((l) => ({ ...l, [nom]: { origine, etat } }));
      setEtats((e) => ({ ...e, [nom]: etat }));
    } catch (e) {
      dire(message(e), true);
    }
  }, [dire]);
  const relire = useCallback(async (nom: string) => {
    await relireListe();
    await lire(nom);
  }, [relireListe, lire]);
  const oublier = useCallback(async (noms: string[]) => {
    setLus((l) => Object.fromEntries(Object.entries(l).filter(([nom]) => !noms.includes(nom))));
    await relireListe();
  }, [relireListe]);

  // Le profil demandé par l'adresse s'ouvre ; chaque visite relit la fiche ouverte
  const visite = useRef({ montre, lus });
  useEffect(() => {
    let vivant = true;
    relireListe().then((liste) => {
      if (!vivant) return;
      // Un lien d'avant porte encore « .json » : le nom nu désigne le profil
      const voulu = fiche ? nomProfil(fiche) : '';
      const existe = (n: string | null) => !!n && liste.some((p) => p.nom === n);
      if (voulu && !existe(voulu)) dire(`${voulu} : introuvable.`, true);
      if (existe(voulu)) ouvrir('profil', voulu);
      const nom = existe(voulu) ? voulu : visite.current.montre;
      // Jamais lu, la fiche le lit elle-même en s'ouvrant
      if (nom && existe(nom) && visite.current.lus[nom]) void lire(nom);
    }).catch((e) => vivant && dire(message(e), true));
    return () => {
      vivant = false;
    };
  }, [fiche, relireListe, lire, ouvrir, dire]);

  // Échap ferme la confirmation, sinon le panneau
  useEchap(() => {
    if (confirmer) setConfirmer(false);
    else if (onglet) fermer();
  });

  const bilans: Record<string, Bilan> = Object.fromEntries((profils ?? []).map((p) => [p.nom, bilanDe(etats[p.nom] ?? SANS_ETAT, incomplets[p.nom] ?? [], schema)]));
  const cherche = saisie.trim().toLowerCase();
  const trouves = (profils ?? []).filter((p) => !cherche || sansJson(p.nom).toLowerCase().includes(cherche));
  const visibles = trouves.filter((p) => filtre === 'tous' || bilans[p.nom].cle === filtre);
  const alertes = filtre === 'ko' ? [] : (profils ?? []).filter((p) => bilans[p.nom].cle === 'ko' && p.nom !== montre && !fermees.has(p.nom));
  const suggestions = (profils ?? []).map((p) => sansJson(p.nom));
  const { cocher } = useCoches(selection, setSelection, visibles.map((p) => p.nom));
  const n = selection.size;

  // Une sélection supprimée profil après profil ; ceux qui résistent restent cochés
  const supprimerSelection = () => {
    const reste = new Set(selection);
    return geste(async () => {
      for (const nom of selection) {
        await appeler(`/profils-candidature/${encodeURIComponent(nom)}`, { methode: 'DELETE' });
        reste.delete(nom);
      }
      dire(`${n} profil${n > 1 ? 's' : ''} supprimé${n > 1 ? 's' : ''}.`);
    }, async () => {
      const partis = [...selection].filter((nom) => !reste.has(nom));
      setSelection(reste);
      setConfirmer(false);
      if (montre && partis.includes(montre)) fermer();
      await oublier(partis);
    });
  };

  const nouveau = useNouveau({ schema, dire, apres: async (nom) => {
    await relire(nom);
    ouvrir('profil', nom);
  } });
  const nouveauChamp = useNouveauChamp({ admin, champ, libelle, schema, dire, apres: async () => {
    await relireListe();
    if (montre) await lire(montre);
  } });

  // Précédent ou suivant : le profil voisin dans la liste montrée
  const voisin = (nom: string, pas: number) => {
    const i = visibles.findIndex((p) => p.nom === nom);
    const v = i < 0 ? undefined : visibles[i + pas];
    if (v) ouvrir('profil', v.nom);
  };
  const elements: Elements = {
    profil: (nom) => (profils?.some((p) => p.nom === nom) ? {
      cle: 'profil', titre: titreProfil(nom), label: `Profil · ${sansJson(nom)}`,
      pastille: { initiales: initialesDe(titreProfil(nom)), classe: bilans[nom].classe },
      corps: <FicheProfil nom={nom} lu={lus[nom]} bilan={bilans[nom]} schema={schema} dire={dire} lire={lire} relire={relire}
        voisin={(pas) => voisin(nom, pas)} oublier={() => oublier([nom])} />,
    } : null),
  };
  const onglets: Onglet[] = [
    // Leur groupe à eux : la barre d'une fiche ne montre que la fiche
    { cle: 'nouveau', titre: 'Nouveau profil', label: 'Nouveau profil de candidature', groupe: 'nouveau', corps: nouveau.corps, pied: nouveau.pied },
    ...(admin ? [{ cle: 'champ', titre: 'Nouveau champ', label: 'Ajouter un champ au profil', admin: true, groupe: 'nouveau', corps: nouveauChamp.corps, pied: nouveauChamp.pied }] : []),
  ];

  return (
    <>
      <Fenetre id="profils" as="div" className="profils-page" aria-label="Profils de candidature" titrePrise="Glisser pour détacher les profils">
        <BarreOutils recherche={{ section: 'profil', suggestions, valeur: saisie, changer: setSaisie, placeholder: 'Titre, identifiant…', 'aria-label': 'Rechercher dans les profils' }}
          ajout={{ libelle: 'Nouveau profil', title: 'Créer un profil de candidature', 'aria-expanded': onglet === 'nouveau', onClick: () => (onglet === 'nouveau' ? fermer() : ouvrir('nouveau')) }}>
          {admin && (
            <Action icone={ICONES.reglages} allume={onglet === 'champ'} aria-pressed={onglet === 'champ'} title="Administration" aria-label="Administration"
              onClick={() => (onglet === 'champ' ? fermer() : ouvrir('champ'))} />
          )}
          {!logiciel && <Action icone={ICONES.compte} title="Pseudo, e-mail et déconnexion" aria-label="Compte" onClick={() => useUIStore.getState().setPage('connexion')} />}
        </BarreOutils>
        <div className="onglets-fe filtres-p" role="tablist" aria-label="États des profils">
          {FILTRES.map((f) => (
            <button key={f.cle} type="button" role="tab" aria-selected={filtre === f.cle} className="onglet-fe" onClick={() => setFiltre(f.cle)}>
              {f.classe && <span className={`trait ${f.classe}`} aria-hidden="true" />}
              {f.libelle}
              <b>{f.cle === 'tous' ? trouves.length : trouves.filter((p) => bilans[p.nom].cle === f.cle).length}</b>
            </button>
          ))}
        </div>
        {n > 0 && (
          <div className="bande-sel" role="group" aria-label="Sélection">
            <span className="bs-n">{n} sélectionné{n > 1 ? 's' : ''}</span>
            <Action rouge icone={ICONES.supprimer} aria-haspopup="dialog" disabled={occupe} onClick={() => setConfirmer(true)}>Supprimer</Action>
            <BoutonFermer titre="Tout désélectionner" onClick={() => setSelection(new Set())} />
          </div>
        )}
        {confirmer && n > 0 && (
          <Confirmer question={`Supprimer ${n} profil${n > 1 ? 's' : ''} ?`} detail="Ils sont effacés ; les CV qui en sortaient ne seront plus fabriqués." action="Supprimer"
            occupe={occupe} onAnnuler={() => setConfirmer(false)} onConfirmer={supprimerSelection} />
        )}
        <div className="liste-p">
          {alertes.map((p) => (
            <div key={p.nom} className="alerte-p p-ko" role="group" aria-label={`${titreProfil(p.nom)} : profil incomplet, aucune candidature ne part avec lui`}>
              <span className="hexa carre" aria-hidden="true">{initialesDe(titreProfil(p.nom))}</span>
              <span className="al-nom">{titreProfil(p.nom)}</span>
              <span className="al-champs">{bilans[p.nom].champs.filter((c) => c.manque).map((c) => <span key={c.libelle} className="puce-p manque">{c.libelle}</span>)}</span>
              <Action iconeApres={ICONES.fleche} plein onClick={() => ouvrir('profil', p.nom)}>Compléter</Action>
              <BoutonFermer titre="Masquer l'alerte" onClick={() => setFermees((f) => new Set(f).add(p.nom))} />
            </div>
          ))}
          <div className="cartes-p">
            {visibles.map((p) => {
              const b = bilans[p.nom];
              const coche = selection.has(p.nom);
              const titre = titreProfil(p.nom);
              return (
                <div key={p.nom} role="button" aria-label={titre} className={`carte-p${b.champs.length ? ' a-champs' : ''}${coche ? ' coche' : ''}${montre === p.nom ? ' ouverte' : ''}`}
                  {...ouvrable('profil', p.nom, () => ouvrir('profil', p.nom))}>
                  <button type="button" role="checkbox" aria-checked={coche} className={`hexa ${b.classe}`} title="Sélectionner" aria-label={`Sélectionner ${titre}`}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      cocher([p.nom], !coche);
                    }}>
                    <span className="h-ini">{initialesDe(titre)}</span>{ICONES.coche}
                  </button>
                  <span className="cp-id"><span className="cp-nom" title={titre}>{titre}</span><span className="cp-slug mono" title={sansJson(p.nom)}>{sansJson(p.nom)}</span></span>
                  {b.champs.length > 0 && (
                    <span className="cp-champs">{b.champs.map((c) => <span key={c.libelle} className={`puce-p ${c.manque ? 'manque' : 'attente'}`}>{c.libelle}</span>)}</span>
                  )}
                  <span className={`eo ${b.eo} col-etat`}>{b.libelle}</span>
                </div>
              );
            })}
          </div>
          {!visibles.length && <p className="vide-liste">{profils ? 'Aucun profil' : 'Lecture des profils…'}</p>}
        </div>
        {vue}
      </Fenetre>
      <Panneau elements={elements} onglets={onglets} />
    </>
  );
}

// Fiche d'un profil, une par fenêtre : son en-tête, ses gestes, son éditeur
function FicheProfil({ nom, lu, bilan, schema, dire, lire, relire, voisin, oublier }: {
  nom: string; lu: Lu | undefined; bilan: Bilan; schema: ChampSchema[]; dire: Dire;
  lire: (nom: string) => Promise<void>; relire: (nom: string) => Promise<void>; voisin: (pas: number) => void; oublier: () => Promise<void>;
}) {
  const { ouvrir, fermer } = usePanneau();
  const editeur = useEditeur(lu?.origine ?? VIDE, schema);
  // La saisie telle que lue, reprise à chaque relecture du profil
  const [lue, setLue] = useState(editeur.saisie);
  if (lue.gen !== editeur.saisie.gen) setLue(editeur.saisie);
  const [confirmation, setConfirmation] = useState<'supprimer' | 'dupliquer' | null>(null);
  const [nomCopie, setNomCopie] = useState('');
  const { occupe, geste } = useGeste((t) => dire(t, true));
  const id = useId();
  const titre = titreProfil(nom);
  // Jamais lu : la fiche le lit en s'ouvrant
  useEffect(() => {
    if (!lu) void lire(nom);
  }, [lu, nom, lire]);

  // Son préfixe reste ici : les trois gestes partagent un seul `echec`
  const enregistrer = () => geste(async () => {
    try {
      const r = await appeler<{ workflows: number }>(`/profils-candidature/${encodeURIComponent(nom)}`,
        { methode: 'PUT', corps: { contenu: JSON.stringify(editeur.lire(), null, 2) } });
      // Les réponses que le changement remet en cause seront refaites
      dire(r.workflows ? `${titre} enregistré — ${r.workflows} réponse(s) du workflow des sites marquée(s) à refaire ou rétablie(s).` : `${titre} enregistré.`);
      await relire(nom);
    } catch (e) {
      dire(`Enregistrement refusé : ${message(e)}`, true);
    }
  });

  const supprimer = () => geste(async () => {
    await appeler(`/profils-candidature/${encodeURIComponent(nom)}`, { methode: 'DELETE' });
    dire(`${titre} supprimé.`);
    setConfirmation(null);
    fermer();
    await oublier();
  });

  // Copie à son propre titre et identifiant : le serveur refuse un titre pris
  const dupliquer = () => {
    if (!nomCopie.trim()) return dire('Donnez un nom à la copie.', true);
    return geste(async () => {
      const copie = await appeler<ProfilDispo & { workflows: number }>(`/profils-candidature/${encodeURIComponent(nom)}/dupliquer`,
        { methode: 'POST', corps: { nom: nomCopie.trim() } });
      dire(`${titreProfil(copie.nom)} créé depuis ${titre}${copie.workflows ? ` — ${copie.workflows} réponse(s) du workflow des sites reprise(s)` : ''}.`);
      setNomCopie('');
      setConfirmation(null);
      await relire(copie.nom);
      ouvrir('profil', copie.nom);
    });
  };

  // Donnée déduite par JADE rangée dans le profil, qui se rouvre à jour
  const completer = async (cle: string, valeur: string) => {
    if (!valeur) {
      dire('Donnez la valeur à garder.', true);
      return false;
    }
    try {
      await appeler(`/profils-candidature/${encodeURIComponent(nom)}/donnee`, { methode: 'POST', corps: { cle, valeur } });
      dire(`${libelleDonnee(cle, schema)} rangé dans ${titre}.`);
      await relire(nom);
      return true;
    } catch (e) {
      dire(message(e), true);
      return false;
    }
  };

  return (
    <div className="fiche-profil">
      {confirmation === 'supprimer' && (
        <Confirmer question={`Supprimer ${titre} ?`} detail="Le profil est effacé ; le CV qui en sortait ne sera plus fabriqué." action="Supprimer"
          occupe={occupe} onAnnuler={() => setConfirmation(null)} onConfirmer={supprimer} />
      )}
      <div className={`fe-tete ${bilan.classe}`}>
        <div className="fe-titre">
          <h3 title={titre}>{titre}</h3>
          <div className="fe-meta"><span className="mono fp-slug" title={sansJson(nom)}>{sansJson(nom)}</span><span className={`eo ${bilan.eo}`}>{bilan.libelle}</span></div>
        </div>
        <div className="fe-nav">
          <button type="button" className="f-btn fe-haut" title="Précédent" aria-label="Profil précédent" onClick={() => voisin(-1)}>{ICONES.suite}</button>
          <button type="button" className="f-btn" title="Suivant" aria-label="Profil suivant" onClick={() => voisin(1)}>{ICONES.suite}</button>
        </div>
      </div>
      <div className="fp-actions" role="group" aria-label="Gestes du profil">
        <Action icone={ICONES.dupliquer} txt allume={confirmation === 'dupliquer'} aria-expanded={confirmation === 'dupliquer'}
          title="Une copie à son propre nom et à son propre identifiant, réponses du workflow des sites comprises."
          onClick={() => setConfirmation((c) => (c === 'dupliquer' ? null : 'dupliquer'))}>Dupliquer</Action>
        <Action rouge icone={ICONES.supprimer} txt aria-haspopup="dialog" title="Supprimer le profil" onClick={() => setConfirmation('supprimer')}>Supprimer</Action>
        <Action plein className="enregistrer" disabled={occupe || !lu || editeur.saisie === lue || JSON.stringify(editeur.saisie) === JSON.stringify(lue)}
          onClick={enregistrer}>Enregistrer</Action>
      </div>
      {confirmation === 'dupliquer' && (
        <div className="confirmer copie" role="dialog" aria-label={`Dupliquer ${titre}`} title="La copie part du profil enregistré, sous un nom neuf ; les réponses apprises des sites la suivent.">
          <label htmlFor={`${id}-copie`} className="lib-champ">Nom de la copie</label>
          <input id={`${id}-copie`} className="saisie" type="text" maxLength={LIMITES.ligne} placeholder="Dev" value={nomCopie} autoFocus onChange={(e) => setNomCopie(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !occupe) dupliquer();
              // Échap replie la copie, pas la fiche
              if (e.key === 'Escape') {
                e.preventDefault();
                setConfirmation(null);
              }
            }} />
          <Action onClick={() => setConfirmation(null)}>Annuler</Action>
          <Action iconeApres={ICONES.fleche} plein disabled={occupe} onClick={dupliquer}>Dupliquer</Action>
        </div>
      )}
      {lu ? <EditeurProfil key={nom} e={editeur} nom={nom} etat={lu.etat} completer={completer} ouvertes={['identite', 'presentation']} prefixe={`ed${id}`} />
        : <p className="texte-f fp-attente" aria-busy>Lecture du profil…</p>}
    </div>
  );
}

// Un profil neuf n'existe qu'à l'enregistrement : l'abandon ne laisse rien
function useNouveau({ schema, dire, apres }: { schema: ChampSchema[]; dire: Dire; apres: (nom: string) => Promise<void> }) {
  const { fermer } = usePanneau();
  const [origine, setOrigine] = useState(neuve);
  const [nom, setNom] = useState('');
  const { occupe, geste } = useGeste((t) => dire(t, true));
  const editeur = useEditeur(origine, schema);
  const vider = () => {
    setOrigine(neuve());
    setNom('');
  };
  const creer = () => {
    if (!nom.trim()) return dire('Donnez un nom au profil.', true);
    return geste(async () => {
      // Seule la création attribue l'identifiant qui rend le nom unique
      const cree = await appeler<ProfilDispo>('/profils-candidature', { methode: 'POST', corps: { nom: nom.trim() } });
      await appeler(`/profils-candidature/${encodeURIComponent(cree.nom)}`, { methode: 'PUT', corps: { contenu: JSON.stringify(editeur.lire(), null, 2) } });
      dire(`${cree.nom} créé.`);
      vider();
      // La fiche du profil créé prend la place du formulaire
      await apres(cree.nom);
    });
  };
  return {
    corps: <EditeurProfil key={editeur.saisie.gen} e={editeur} nom="" nomNeuf={nom} setNomNeuf={setNom} etat={SANS_ETAT} ouvertes={['identite']} prefixe="neuf" />,
    pied: (
      <>
        <Action onClick={() => {
          vider();
          fermer();
        }}>Annuler</Action>
        <Action iconeApres={ICONES.fleche} plein disabled={occupe} onClick={creer}>Créer le profil</Action>
      </>
    ),
  };
}

// Champ créé ou rendu obligatoire par un admin ; ?champ=<clé> le préremplit
function useNouveauChamp({ admin, champ, libelle, schema, dire, apres }: {
  admin: boolean; champ: string | null; libelle: string | null; schema: ChampSchema[]; dire: Dire; apres: () => Promise<void>;
}) {
  const { onglet, fermer } = usePanneau();
  const { f, setF, poser } = useFormChamp(() => ({ ...CHAMP_VIERGE, cle: champ ?? '', libelle: libelle ?? '' }));
  const [sites, setSites] = useState<string[]>([]);
  const { occupe, geste } = useGeste((t) => dire(t, true));
  // Une donnée demandée par les formulaires donne son libellé et ses sites
  useEffect(() => {
    if (!admin || onglet !== 'champ' || !f.cle.trim()) return setSites([]);
    let vivant = true;
    appeler<{ donnees: Demandee[] }>('/donnees-demandees').then(({ donnees }) => {
      if (!vivant) return;
      const d = donnees.find((x) => x.cle === f.cle.trim());
      setSites(d?.sites ?? []);
      const vu = d?.libelles?.[0];
      if (vu) setF((v) => (v.libelle ? v : { ...v, libelle: vu }));
    }).catch(() => vivant && setSites([]));
    return () => {
      vivant = false;
    };
  }, [admin, onglet, f.cle]);
  const valider = () => geste(async () => {
    const fait = await appeler<{ libelle: string }>('/schema-profil', { methode: 'POST', corps: champVersEnvoi(f) });
    dire(`« ${fait.libelle} » ajouté au profil de tous.`);
    setF(CHAMP_VIERGE);
    fermer();
    await apres();
  });
  const entree = (e: React.KeyboardEvent) => e.key === 'Enter' && !occupe && valider();
  return {
    corps: (
      <div className="champ-profil" title="Une clé déjà au profil le rend obligatoire ; une nouvelle l'y ajoute pour tous.">
        <ChampsDuProfil f={f} poser={poser} entree={entree} cles={schema} aideChoix={<>Séparés par des virgules.{sites.length > 0 && ` Demandée par ${sites.join(', ')}, depuis Workflows · Vérification.`}</>} />
      </div>
    ),
    pied: (
      <>
        <Action onClick={fermer}>Annuler</Action>
        <Action iconeApres={ICONES.fleche} plein disabled={occupe} onClick={valider}>Valider</Action>
      </>
    ),
  };
}
