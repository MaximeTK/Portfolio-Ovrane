'use client';

import { useRef } from 'react';
import type { Onglet } from '../../dock/Panneau';
import { Action } from '../../elements/Action';
import { Case, useCoches } from '../../elements/Case';
import { jourEtHeure } from '../../elements/format';
import { Poignee, deplacer, moitieAvant } from '../../elements/glisser';
import { ICONES } from '../../elements/icones';

// Compte d'une plateforme : mot de passe dans Ovrane, ou encore au serveur.
export type Identifiant = { site: string; identifiant: string; secret: boolean; actif: boolean; au_poste?: boolean };
export type Ligne = { uid: number; site: string; identifiant: string; actif: boolean; enregistre: boolean; au_poste: boolean };
export type Essai = { site: string; en_cours: boolean; ok: boolean | null; detail: string; identifiant: string; depuis_s: number; duree_s: number; teste_le: string };

const AIDE_ORDRE = "Glisser pour changer l'ordre : une candidature essaie les plateformes dans cet ordre, puis le CV";
const AIDE_ACTIF = "Éteint, le compte reste enregistré, mot de passe compris, mais n'est plus jamais essayé";
const AIDE_TESTER = "Ouvre un navigateur, se connecte avec ce compte et dit si la session s'est ouverte. Rien n'est envoyé.";
const AIDE_POSTE = "Se saisit dans le logiciel Ovrane, Réglages → Mots de passe des sites : il reste sur votre PC.";

let uid = 0;
export const lignesDe = (comptes: Identifiant[]): Ligne[] =>
  comptes.map((c) => ({ uid: ++uid, site: c.site, identifiant: c.identifiant ?? '', actif: c.actif !== false, enregistre: !!c.secret,
    au_poste: !!c.au_poste }));
export const ligneNeuve = (site: string, identifiant: string, actif: boolean): Ligne =>
  ({ uid: ++uid, site, identifiant, actif, enregistre: false, au_poste: false });
// Le domaine seul, sans « https:// », « www. » ni chemin : il couvre ses sous-domaines
const domaine = (site: string) => site.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
// Au coffre du serveur ou dans Ovrane : enregistré ; sinon, pas encore.
const motDePasse = (l: Ligne) => (l.enregistre || l.au_poste ? 'Enregistré' : 'Non enregistré');

// Sans secret envoyé, le serveur garde celui de son coffre.
export const versEnvoi = (lignes: Ligne[]) => lignes.filter((l) => l.site.trim()).map((l) => ({
  site: l.site.trim(), identifiant: l.identifiant.trim(), actif: l.actif,
}));

// Voyant d'un compte : cyan ouverte, rouge refusée, muet pas encore testé.
export function voyant(essai?: Essai): [string, string] {
  if (!essai || (essai.ok === null && !essai.en_cours)) return ['', 'jamais testé'];
  if (essai.en_cours) return ['encours', `test en cours… ${essai.depuis_s ?? 0} s`];
  return essai.ok ? ['ok', essai.detail || 'session ouverte'] : ['ko', essai.detail || 'la connexion a échoué'];
}

export const FILTRES: { cle: string; libelle: string; garde: (l: Ligne, e?: Essai) => boolean }[] = [
  { cle: 'tous', libelle: 'tous', garde: () => true },
  { cle: 'actifs', libelle: 'actifs', garde: (l) => l.actif },
  { cle: 'eteints', libelle: 'éteints', garde: (l) => !l.actif },
  { cle: 'ouverts', libelle: 'session ouverte', garde: (_, e) => voyant(e)[0] === 'ok' },
  { cle: 'echecs', libelle: 'en échec', garde: (_, e) => voyant(e)[0] === 'ko' },
  { cle: 'jamais', libelle: 'jamais testés', garde: (_, e) => voyant(e)[0] === '' },
];

type ProprietesTable = {
  lignes: Ligne[];
  setLignes: (f: (l: Ligne[]) => Ligne[]) => void;
  essais: Record<string, Essai>;
  filtre: string;
  selection: Set<number>;
  setSelection: (s: Set<number>) => void;
  teste: string | null;
  tester: (site: string) => void;
};

// Comptes : l'ordre des lignes est celui des essais.
export function TableComptes({ lignes, setLignes, essais, filtre, selection, setSelection, teste, tester }: ProprietesTable) {
  const vol = useRef<number | null>(null);
  const garde = FILTRES.find((f) => f.cle === filtre)?.garde ?? (() => true);
  const vues = lignes.filter((l) => garde(l, essais[l.site]));
  const { toutes, cocher } = useCoches(selection, setSelection, vues.map((l) => l.uid));
  const poser = (id: number, champ: Partial<Ligne>) => setLignes((ls) => ls.map((l) => (l.uid === id ? { ...l, ...champ } : l)));
  const survoler = (e: React.DragEvent<HTMLTableRowElement>, cible: Ligne) => {
    const quoi = vol.current;
    if (quoi === null) return;
    e.preventDefault();
    const dessus = moitieAvant(e);
    setLignes((ls) => deplacer(ls, ls.find((l) => l.uid === quoi)!, ls.find((l) => l.uid === cible.uid)!, dessus));
  };
  return (
    <div className="grille-tab">
      <table className="tab-comptes">
        <thead>
          <tr>
            <th><Case aria-label="Tout sélectionner" checked={toutes} onChange={() => setSelection(new Set(toutes ? [] : vues.map((l) => l.uid)))} /></th>
            <th aria-label="Ordre des essais" />
            <th>Actif</th>
            <th aria-label="Dernier test" />
            <th>Site</th>
            <th>Identifiant / e-mail</th>
            <th>Mot de passe</th>
            <th aria-label="Tester" />
          </tr>
        </thead>
        <tbody>
          {vues.map((l) => {
            const [teinte, motif] = voyant(essais[l.site]);
            return (
              <tr key={l.uid} className={`${selection.has(l.uid) ? 'coche' : ''}${teste === l.site ? ' ouverte' : ''}`} onDragOver={(e) => survoler(e, l)}>
                <td><Case aria-label={`Sélectionner ${l.site || 'la ligne neuve'}`} checked={selection.has(l.uid)} onChange={(e) => cocher([l.uid], e.target.checked)} /></td>
                <td>
                  <Poignee classe="poignee" titre={AIDE_ORDRE}
                    prendre={() => {
                      vol.current = l.uid;
                    }}
                    lacher={() => {
                      vol.current = null;
                    }} />
                </td>
                <td><label className="inter seul" title={AIDE_ACTIF}><input type="checkbox" aria-label={`Compte ${l.site} actif`} checked={l.actif} onChange={(e) => poser(l.uid, { actif: e.target.checked })} /></label></td>
                <td><span className={`voyant ${teinte}`} title={motif} role="img" aria-label={motif} /></td>
                <td><input className="saisie cel" value={l.site} aria-label="Site" placeholder="linkedin.com" autoFocus={!l.site}
                  onChange={(e) => poser(l.uid, { site: e.target.value })} onBlur={(e) => poser(l.uid, { site: domaine(e.target.value) })} /></td>
                <td><input className="saisie cel" value={l.identifiant} placeholder="identifiant ou e-mail" aria-label={`Identifiant / e-mail · ${l.site}`}
                  onChange={(e) => poser(l.uid, { identifiant: e.target.value })} /></td>
                <td><span className="secret" title={AIDE_POSTE}>{motDePasse(l)}</span></td>
                <td><Action allume={teste === l.site} title={AIDE_TESTER} disabled={!l.site.trim()} onClick={() => tester(l.site.trim())}>Tester</Action></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Tester <site> : le verdict du dernier test, suivi pendant qu'il tourne
export function ongletTester({ site, essai, ligne, occupe, tester, fermer }: {
  site: string; essai?: Essai; ligne?: Ligne; occupe: boolean; tester: (s: string) => void; fermer: () => void;
}): Onglet {
  const [teinte] = voyant(essai);
  const etat = !essai || (essai.ok === null && !essai.en_cours) ? 'Jamais testé'
    : essai.en_cours ? `Test en cours… ${essai.depuis_s} s` : essai.ok ? 'Session ouverte' : 'La connexion a échoué';
  return {
    cle: 'tester', titre: `Tester · ${site}`, label: `Tester ${site}`,
    corps: (
      <div className="tester">
        <div className={`etat-test ${teinte}`} role="status"><span className={`voyant ${teinte}`} aria-hidden="true" />{etat}</div>
        <ul className="liste-f">
          <li>Site<span className="d">{site}</span></li>
          <li>Identifiant / e-mail<span className="d">{essai?.identifiant || ligne?.identifiant || '—'}</span></li>
          <li>Mot de passe<span className="d">{ligne ? motDePasse(ligne) : '—'}</span></li>
          <li>Durée du test<span className="d">{essai && !essai.en_cours && essai.ok !== null ? `${essai.duree_s} s` : '—'}</span></li>
          <li>Testé le<span className="d">{jourEtHeure(essai?.teste_le)}</span></li>
        </ul>
        {essai?.detail && <p className="message-test">{essai.detail}</p>}
        <p className="aide-champ aide-test">Un navigateur s&apos;ouvre, se connecte avec ce compte et dit si la session s&apos;est ouverte. Le test se fait avec le compte enregistré.</p>
      </div>
    ),
    pied: (
      <>
        <Action onClick={fermer}>Fermer</Action>
        <Action plein iconeApres={ICONES.reprendre} disabled={occupe} onClick={() => tester(site)}>Tester à nouveau</Action>
      </>
    ),
  };
}
