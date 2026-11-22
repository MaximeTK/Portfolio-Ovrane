'use client';

import '../reglages/reglages.css';
import './jobboards.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { appeler } from '../../api';
import { repris, useGarder } from '../../stockage';
import { Fenetre, LARGEUR_ACTIVITE, usePanneau, type ArbreDepart } from '../../dock/Dock';
import { ECART } from '../../dock/moteur';
import { Confirmer, Panneau, type Onglet } from '../../dock/Panneau';
import { PageDock } from '../../activite/PageDock';
import { useSondage } from '../../activite/sondage';
import { FILTRES, TableComptes, ligneNeuve, lignesDe, ongletTester, versEnvoi, type Essai, type Identifiant, type Ligne } from '../reglages/comptes';
import { egal, useFormParametres } from '../reglages/useFormParametres';
import { useEchap, useGeste, useLecture } from '../commun';
import { Action, ActionSupprimer } from '../../elements/Action';
import { useAvis } from '../../elements/Avis';
import { Case, useCoches } from '../../elements/Case';
import { MenuFiltre } from '../../elements/Menu';
import { ICONES } from '../../elements/icones';
import { lienSur, message } from '../../elements/format';

// /veille/jobboards rend les miens, ni ceux des autres ni ceux d'Illusion
type MonJobboard = { url: string; nom: string; actif: boolean };
type Parametres = Record<string, unknown> & { identifiants: Identifiant[] };

// Activité | comptes et jobboards à parts égales | panneau du test, fermé
const ARBRE: ArbreDepart = (zone, style) => {
  const lp = parseFloat(style.getPropertyValue('--panneau')) || 440;
  const reste = zone.w - LARGEUR_ACTIVITE - 2 * ECART;
  return {
    dir: 'row', enfants: [{ id: 'activite' }, { dir: 'row', enfants: [{ id: 'jobboards' }, { id: 'mes-jobboards' }], parts: [1, 1] }, { id: 'panneau' }],
    parts: [LARGEUR_ACTIVITE, Math.max(reste - lp, 1), lp],
  };
};

export default function PageJobboards() {
  return (
    <PageDock id="jobboards" principal="jobboards" arbre={ARBRE} fenetres={{ jobboards: { mini: [360, 220] }, 'mes-jobboards': { mini: [320, 220] } }} panneau={null}>
      <Comptes />
      <MesJobboards />
    </PageDock>
  );
}

// Une case part tout de suite ; un champ de texte attend qu'on le quitte
const texte = (el: EventTarget | null) => el instanceof HTMLInputElement && el.type !== 'checkbox';

// Enregistre seul ce que `cle` résume, une fois la saisie en cours quittée
function useAuto(cle: string, occupe: boolean, enregistrer: () => unknown) {
  const [saisie, setSaisie] = useState(false);
  const envoye = useRef(cle);
  const courant = useRef(enregistrer);
  useEffect(() => {
    courant.current = enregistrer;
  });
  useEffect(() => {
    if (occupe || cle === envoye.current || (saisie && texte(document.activeElement))) return;
    envoye.current = cle;
    courant.current();
  }, [cle, occupe, saisie]);
  return {
    onFocus: (e: React.FocusEvent) => setSaisie(texte(e.target)),
    onBlur: (e: React.FocusEvent) => {
      if (!texte(e.relatedTarget) || !e.currentTarget.contains(e.relatedTarget as Node)) setSaisie(false);
    },
  };
}

// Comptes des plateformes : tableau, tests et suppression, enregistrés seuls
function Comptes() {
  const { onglet, ouvrir, estOuvert, fermer } = usePanneau();
  // Réglages, filtre et tests gardés d'une visite à l'autre
  const depart = repris<Parametres | null>('jobboards:lus', null);
  const { dire, vue } = useAvis('avis', true);
  const [lignes, setLignes] = useState<Ligne[]>(() => (depart ? lignesDe(depart.identifiants ?? []) : []));
  const [selection, setSelection] = useState<Set<number>>(new Set());
  const surErreur = useCallback((e: string) => {
    if (e) dire(e, true);
  }, [dire]);
  const { lus, setLus } = useFormParametres({
    depart, champs: [], surErreur,
    surLu: (p) => {
      // Mêmes clés pour les sites déjà là : pas de remontage ni de second glitch
      setLignes((ls) => lignesDe(p.identifiants ?? []).map((n) => ({ ...n, uid: ls.find((l) => l.site === n.site)?.uid ?? n.uid })));
      setSelection(new Set());
    },
  });
  const [filtre, setFiltre] = useState(() => repris('jobboards:filtre', 'tous'));
  const [essais, setEssais] = useState(() => repris<Record<string, Essai>>('jobboards:essais', {}));
  const [testEnCours, setTestEnCours] = useState(() => repris('jobboards:testEnCours', ''));
  const [teste, setTeste] = useState(() => repris('jobboards:teste', ''));
  useGarder('jobboards', { lus, filtre, essais, testEnCours, teste });
  const [confirmation, setConfirmation] = useState(false);
  const { occupe, geste } = useGeste((t) => dire(`Enregistrement refusé : ${t}`, true));

  // Verdicts des tests suivis toutes les 2 s tant qu'un test tourne.
  const lireTests = useCallback(async () => {
    try {
      const vu = await appeler<{ essais: Record<string, Essai>; occupe: string }>('/vues/reglages/tests');
      setEssais(vu.essais);
      setTestEnCours(vu.occupe);
    } catch {
      setTestEnCours('');
    }
  }, []);
  useEffect(() => {
    void lireTests();
  }, [lireTests]);
  useSondage(lireTests, 2000, testEnCours !== '');

  const tester = async (site: string) => {
    setTeste(site);
    ouvrir('tester');
    try {
      await appeler(`/identifiants/${encodeURIComponent(site)}/tester`, { methode: 'POST' });
    } catch (e) {
      dire(message(e), true);
    }
    await lireTests();
  };

  // Échap ferme la confirmation, sinon le panneau
  useEchap(() => {
    if (confirmation) setConfirmation(false);
    else if (onglet) fermer();
  });

  const enregistrer = () => {
    const envoi = versEnvoi(lignes);
    const sites = envoi.map((c) => c.site);
    const double = sites.find((s, i) => sites.indexOf(s) !== i);
    if (double) return dire(`${double} a déjà sa ligne.`, true);
    if (!lus || egal(envoi, versEnvoi(lignesDe(lus.identifiants ?? [])))) return;
    return geste(async () => {
      const p = await appeler<Parametres>('/parametres', { methode: 'PUT', corps: { identifiants: envoi } });
      setLus(p);
      // Le coffre suit sans refaire les lignes : la saisie en cours garde sa place
      setLignes((ls) => ls.map((l) => {
        const c = p.identifiants.find((i) => i.site === l.site.trim());
        return c ? { ...l, enregistre: !!c.secret } : l;
      }));
    });
  };
  const auto = useAuto(JSON.stringify(versEnvoi(lignes)), occupe, enregistrer);
  // Une ligne vide en bas des comptes, à remplir sur place
  const ajouterSite = () => {
    setFiltre('tous');
    setLignes((ls) => [...ls, ligneNeuve('', '', true)]);
  };

  const coches = lignes.filter((l) => selection.has(l.uid));
  const garde = FILTRES.find((f) => f.cle === filtre)!;
  // Le panneau ne sert plus qu'au test d'un compte
  const onglets: Onglet[] = [...(teste ? [ongletTester({ site: teste, essai: essais[teste], ligne: lignes.find((l) => l.site === teste), occupe: testEnCours !== '', tester, fermer })] : [])]
    .filter((o) => estOuvert(o.cle));

  return (
    <>
      <Fenetre id="jobboards" as="main" className={onglet ? 'resserre' : undefined} aria-label="Comptes des plateformes" titrePrise="Glisser pour détacher les comptes">
        <div className="outils">
          <p className="filtre titre-groupe"><span>Comptes des plateformes</span></p>
          <MenuFiltre lib="État" titre="État des comptes" classeMenu="menu-etat" icone={ICONES.chevron_reglages} valeur={`${garde.libelle} · ${lignes.filter((l) => garde.garde(l, essais[l.site])).length}`}
            choix={FILTRES.map((f) => ({ cle: f.cle, libelle: f.libelle, n: lignes.filter((l) => f.garde(l, essais[l.site])).length }))}
            courant={filtre} actif={filtre !== 'tous'} choisir={setFiltre} />
          <span className="espace" />
          <div className="actions" role="group" aria-label="Actions des comptes">
            {coches.length > 0 && (
              <ActionSupprimer n={coches.length} title={`Supprimer ${coches.length} site(s)`} onClick={() => setConfirmation(true)} />
            )}
          </div>
        </div>
        {confirmation && (
          <Confirmer question={`Supprimer ${coches.length} site(s) ?`} detail="Leurs mots de passe quittent le coffre." action="Supprimer"
            occupe={occupe} onAnnuler={() => setConfirmation(false)} onConfirmer={() => {
              // Les comptes cochés quittent le tableau tout de suite, le serveur suit
              setLignes((ls) => ls.filter((l) => !coches.includes(l)));
              setSelection(new Set());
              setConfirmation(false);
            }} />
        )}
        <div className="defile" {...auto}>
          {lus ? (
            <>
              <TableComptes lignes={lignes} setLignes={setLignes} essais={essais} filtre={filtre} selection={selection} setSelection={setSelection}
                teste={onglet === 'tester' ? teste : null} tester={tester} />
              <div className="sous-tab">
                <Action iconeApres={ICONES.plus} plein onClick={ajouterSite}>Ajouter un site</Action>
              </div>
            </>
          ) : <p className="aide-groupe">Lecture des réglages…</p>}
        </div>
        {vue}
      </Fenetre>
      <Panneau onglets={onglets} />
    </>
  );
}

// Une ligne de Mes jobboards : `origine` vient du serveur, null pour une neuve
type LigneJb = { uid: number; url: string; nom: string; actif: boolean; origine: MonJobboard | null };
let uidJb = 0;
const lignesJb = (liste: MonJobboard[]): LigneJb[] => liste.map((j) => ({ uid: ++uidJb, url: j.url, nom: j.nom, actif: j.actif !== false, origine: j }));
// Neuve avec une adresse, ou changée depuis sa lecture
const changee = (l: LigneJb) => !!l.url.trim() && (!l.origine || l.url.trim() !== l.origine.url || l.nom.trim() !== l.origine.nom || l.actif !== l.origine.actif);
// Même adresse pour le serveur : sans « / » final ni casse
const meme = (a: string, b: string) => a.trim().replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase();

// Mes jobboards : le tableau et les gestes de celui des comptes
function MesJobboards() {
  // Relue : une ligne déjà là garde sa clé, comme dans les comptes
  const { lu, setLu, erreur, relire } = useLecture<MonJobboard[]>('jobboards', 'liste', '/veille/jobboards',
    (liste) => setLignes((ls) => lignesJb(liste).map((n) => ({ ...n, uid: ls.find((l) => l.origine?.url === n.url)?.uid ?? n.uid }))));
  const { dire, vue } = useAvis('avis', true, erreur);
  const { occupe, geste } = useGeste((t) => dire(`Enregistrement refusé : ${t}`, true));
  const [lignes, setLignes] = useState<LigneJb[]>(() => lignesJb(lu ?? []));
  const [selection, setSelection] = useState<Set<number>>(new Set());
  const [confirmation, setConfirmation] = useState(false);
  useEffect(() => {
    void relire();
  }, [relire]);
  const { toutes, cocher } = useCoches(selection, setSelection, lignes.map((l) => l.uid));
  const poser = (id: number, champ: Partial<LigneJb>) => setLignes((ls) => ls.map((l) => (l.uid === id ? { ...l, ...champ } : l)));
  const coches = lignes.filter((l) => selection.has(l.uid));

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
  const auto = useAuto(JSON.stringify(lignes.map((l) => [l.url.trim(), l.nom.trim(), l.actif])), occupe, enregistrer);
  // Les lignes cochées quittent le tableau tout de suite, le serveur suit
  const supprimer = () => {
    const enBase = coches.filter((l) => l.origine);
    setLignes((ls) => ls.filter((l) => !selection.has(l.uid)));
    setSelection(new Set());
    setConfirmation(false);
    if (!enBase.length) return;
    return geste(async () => {
      let liste = lu ?? [];
      for (const l of enBase) liste = await appeler<MonJobboard[]>(`/veille/jobboards?url=${encodeURIComponent(l.origine!.url)}`, { methode: 'DELETE' });
      setLu(liste);
      dire(`${enBase.length} jobboard(s) retiré(s) de votre veille.`);
    });
  };
  const ajouterLigne = () => setLignes((ls) => [...ls, { uid: ++uidJb, url: '', nom: '', actif: true, origine: null }]);

  return (
    <Fenetre id="mes-jobboards" aria-label="Mes jobboards" titrePrise="Glisser pour détacher vos jobboards">
      <div className="outils">
        <p className="filtre titre-groupe"><span>Mes jobboards</span></p>
        <span className="espace" />
        <div className="actions" role="group" aria-label="Actions des jobboards">
          {coches.length > 0 && (
            <ActionSupprimer n={coches.length} title={`Supprimer ${coches.length} jobboard(s)`} onClick={() => setConfirmation(true)} />
          )}
        </div>
      </div>
      {confirmation && (
        <Confirmer question={`Supprimer ${coches.length} jobboard(s) ?`} detail="Ils ne seront plus fouillés pour vous." action="Supprimer"
          occupe={occupe} onAnnuler={() => setConfirmation(false)} onConfirmer={() => void supprimer()} />
      )}
      <div className="defile" {...auto}>
        <div className="grille-tab">
          <table className="tab-jobboards">
            <thead>
              <tr>
                <th><Case aria-label="Tout sélectionner" checked={toutes} onChange={() => setSelection(new Set(toutes ? [] : lignes.map((l) => l.uid)))} /></th>
                <th>Actif</th>
                <th>Nom</th>
                <th>Adresse</th>
                <th aria-label="Ouvrir" />
              </tr>
            </thead>
            <tbody>
              {lignes.map((l) => (
                <tr key={l.uid} className={selection.has(l.uid) ? 'coche' : undefined}>
                  <td><Case aria-label={`Sélectionner ${l.nom || l.url || 'la ligne neuve'}`} checked={selection.has(l.uid)} onChange={(e) => cocher([l.uid], e.target.checked)} /></td>
                  <td><label className="inter seul"><input type="checkbox" aria-label={`Jobboard ${l.nom || l.url || 'neuf'} actif`} checked={l.actif} onChange={(e) => poser(l.uid, { actif: e.target.checked })} /></label></td>
                  <td><input className="saisie cel" value={l.nom} aria-label="Nom du jobboard" placeholder="nom" onChange={(e) => poser(l.uid, { nom: e.target.value })} /></td>
                  <td><input className="saisie cel" type="url" value={l.url} aria-label="Adresse du jobboard" placeholder="https://…/offres" autoFocus={!l.url}
                    onChange={(e) => poser(l.uid, { url: e.target.value })} /></td>
                  <td><Action disabled={!lienSur(l.url)} onClick={() => window.open(lienSur(l.url), '_blank', 'noopener,noreferrer')}>Ouvrir</Action></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="sous-tab">
          <Action iconeApres={ICONES.plus} plein onClick={ajouterLigne}>Ajouter un jobboard</Action>
        </div>
      </div>
      {vue}
    </Fenetre>
  );
}
