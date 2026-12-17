'use client';

import './classement.css';
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { appeler, ErreurIllusion } from '../../api';
import { repris, useGarder } from '../../stockage';
import { Confirmer } from '../../dock/Panneau';
import { useSondage } from '../../activite/sondage';
import { DUREES, ecrire, effacer, mouvementReduit, type Controle } from '../../partage/glyphes';
import { useGeste } from '../commun';
import { Action } from '../../elements/Action';
import type { Dire } from '../../elements/Avis';
import { LIMITES } from '../../elements/Champ';
import { ICONES } from '../../elements/icones';
import { Menu, OptionMenu } from '../../elements/Menu';
import { jourEtHeure, jourMois, message } from '../../elements/format';

type Statut = 'en_attente' | 'refuse' | 'confirme';
type Candidate = {
  cle: string; mot: string; statut: Statut; motif: string | null; intitules: number; offres: number; confirmations: number;
  premiere_vue: string | null; derniere_vue: string | null; exemples: string[];
};
type Intitule = {
  cle: string; sorte: 'offre' | 'recherche' | null; langue: string | null; titre_norm: string | null; exemple: string | null;
  offres: number | null; premiere_vue: string | null; derniere_vue: string | null;
};
type Groupe = { cle: string; nom: string; metiers: string[]; modifie_le?: string | null };
type Fiche = { code: string; libelle: string; domaine: string };
// Chaque réponse est gardée sous son adresse ; sa clé nomme sa liste
type Reponse = { candidates?: Candidate[]; intitules?: Intitule[]; groupes?: Groupe[] };
type Liste = keyof Reponse;
// Le geste qui attend la confirmation modale, ses textes et son envoi
type Demande = { question: string; detail?: string; faire: () => Promise<unknown> };

const ADRESSES: Record<Liste, string> = {
  candidates: '/veille/competences-candidates', intitules: '/veille/intitules-a-classer', groupes: '/veille/groupes-metiers',
};
const LISTES = Object.keys(ADRESSES) as Liste[];
const TITRES: Record<Liste, string> = { candidates: 'Compétences candidates', intitules: 'Intitulés à classer', groupes: 'Groupes de métiers' };
// Filtre et pastille par statut ; leur ordre fixe donne une seule adresse
const STATUTS: { cle: Statut; filtre: string; nom: string; classe: string }[] = [
  { cle: 'en_attente', filtre: 'En attente', nom: 'En attente', classe: 'main' },
  { cle: 'refuse', filtre: 'Refusées', nom: 'Refusée', classe: 'ech' },
  { cle: 'confirme', filtre: 'Confirmées', nom: 'Confirmée', classe: 'env' },
];
const nombre = (n?: number | null) => (n ?? 0).toLocaleString('fr-FR');

// Admin : ce que le classement des métiers laisse à trancher
export function Classement({ dire }: { dire: Dire }) {
  const [lus, setLus] = useState(() => repris<Record<string, Reponse>>('veille:classement', {}));
  const [vue, setVue] = useState(() => repris<Liste>('veille:classement-vue', 'candidates'));
  const [statuts, setStatuts] = useState(() => repris('veille:classement-statuts', 'en_attente,refuse'));
  const [libelles, setLibelles] = useState(() => repris<Record<string, string>>('veille:classement-libelles', {}));
  useGarder('veille', { classement: lus, 'classement-vue': vue, 'classement-statuts': statuts, 'classement-libelles': libelles }, true);
  // Routes que le serveur en marche ne sert pas : leur liste ne paraît pas
  const [absentes, setAbsentes] = useState<Liste[]>([]);
  const [erreurs, setErreurs] = useState<Partial<Record<Liste, string>>>({});
  const [rangement, setRangement] = useState<string | null>(null);
  const [demande, setDemande] = useState<Demande | null>(null);
  const [nouveau, setNouveau] = useState('');
  const { occupe, geste } = useGeste((t) => dire(t, true));

  const adresse = (l: Liste) => (l === 'candidates' ? `${ADRESSES.candidates}?statut=${statuts}` : ADRESSES[l]);
  const listes = { candidates: lus[adresse('candidates')]?.candidates, intitules: lus[ADRESSES.intitules]?.intitules, groupes: lus[ADRESSES.groupes]?.groupes };
  // Lue au moins une fois, sous un statut ou un autre
  const lue = (l: Liste) => Object.keys(lus).some((a) => a.startsWith(ADRESSES[l]));
  const actives = LISTES.filter((l) => !absentes.includes(l) && (lue(l) || !!erreurs[l]));
  const montree = actives.includes(vue) ? vue : actives[0];
  const lignes = montree ? listes[montree] : undefined;
  const erreur = montree ? erreurs[montree] : undefined;
  const choisis = statuts.split(',');

  // Une réponse dépassée par une lecture plus récente ne compte plus
  const tours = useRef<Record<string, number>>({});
  const lire = async (l: Liste) => {
    const a = adresse(l);
    const n = (tours.current[a] ?? 0) + 1;
    tours.current[a] = n;
    try {
      const r = await appeler<Reponse>(a);
      if (n !== tours.current[a]) return;
      setLus((x) => ({ ...x, [a]: r }));
      setErreurs((x) => (x[l] ? { ...x, [l]: '' } : x));
    } catch (e) {
      if (n !== tours.current[a]) return;
      if (e instanceof ErreurIllusion && e.statut === 404) setAbsentes((x) => (x.includes(l) ? x : [...x, l]));
      else setErreurs((x) => ({ ...x, [l]: message(e) }));
    }
  };
  // La liste montrée, et à la première visite chacune : qui répond, combien
  // Autre liste ou statuts : seule une adresse jamais lue part au serveur.
  const cleSondage = `${vue}|${statuts}`;
  const derniereCle = useRef(cleSondage);
  useSondage(() => {
    const changee = derniereCle.current !== cleSondage;
    derniereCle.current = cleSondage;
    return Promise.all(LISTES.filter((l) => !absentes.includes(l) && (changee ? !lus[adresse(l)] : l === montree || !lue(l))).map(lire));
  }, 30000, true, cleSondage);

  const zone = useRef<HTMLDivElement>(null);
  const passage = useRef<{ efface: Controle | null; ecrit: Controle | null; minuteur: number; aEcrire: boolean }>({ efface: null, ecrit: null, minuteur: 0, aEcrire: false });
  const arreterPassage = useCallback(() => {
    const p = passage.current;
    window.clearTimeout(p.minuteur);
    p.efface?.annuler();
    p.ecrit?.annuler();
    Object.assign(p, { efface: null, ecrit: null, aEcrire: false });
  }, []);
  useLayoutEffect(() => arreterPassage, [arreterPassage]);
  // Autre liste ou autres statuts : celle-ci s'efface, la suivante s'écrit
  const passer = (changer: () => void) => {
    arreterPassage();
    setRangement(null);
    const p = passage.current;
    if (!zone.current || mouvementReduit()) return changer();
    p.efface = effacer(zone.current, { duree: DUREES.effacer });
    p.minuteur = window.setTimeout(() => {
      p.aEcrire = true;
      changer();
    }, DUREES.effacer);
  };
  // La liste effacée : la suivante s'écrit dès qu'elle est lue
  useLayoutEffect(() => {
    const p = passage.current;
    if (!p.aEcrire || (!lignes && !erreur) || !zone.current) return;
    p.aEcrire = false;
    p.efface?.annuler();
    p.efface = null;
    p.ecrit = ecrire(zone.current, { duree: DUREES.contenu - DUREES.effacer });
  }, [lignes, erreur, montree, statuts]);
  // Statut cumulable ; le dernier montré reste
  const basculer = (s: Statut) => {
    const neufs = STATUTS.map((x) => x.cle).filter((c) => (c === s ? !choisis.includes(c) : choisis.includes(c)));
    if (neufs.length) passer(() => setStatuts(neufs.join(',')));
  };

  // Confirmer ou refuser une candidate ; hors des statuts montrés, elle part
  const decider = (c: Candidate, decision: 'confirmer' | 'refuser') => setDemande({
    question: `${decision === 'confirmer' ? 'Confirmer' : 'Refuser'} la compétence « ${c.mot} » ?`,
    faire: () => geste(async () => {
      const r = await appeler<{ candidate: Candidate }>(ADRESSES.candidates, { methode: 'POST', corps: { cle: c.cle, decision } });
      const neuve = { ...c, ...r.candidate };
      const a = adresse('candidates');
      // Les autres statuts déjà lus sont périmés : relus quand on y revient
      setLus((x) => ({
        ...Object.fromEntries(Object.entries(x).filter(([b]) => !b.startsWith(ADRESSES.candidates))),
        [a]: { candidates: (x[a]?.candidates ?? []).flatMap((y) => (y.cle !== c.cle ? [y] : choisis.includes(neuve.statut) ? [neuve] : [])) },
      }));
      dire(`« ${c.mot} » ${decision === 'confirmer' ? 'confirmée' : 'refusée'}.`);
    }, () => lire('candidates')),
  });
  // L'intitulé rangé quitte la liste, ses offres classées avec lui
  const ranger = (i: Intitule, f: Fiche) => setDemande({
    question: `Ranger « ${i.exemple || i.titre_norm} » ?`, detail: `${f.code} · ${f.libelle}`,
    faire: () => geste(async () => {
      const r = await appeler<{ offres: number }>(ADRESSES.intitules, { methode: 'POST', corps: { cle: i.cle, metier: f.code } });
      setRangement(null);
      setLus((x) => ({ ...x, [ADRESSES.intitules]: { intitules: (x[ADRESSES.intitules]?.intitules ?? []).filter((y) => y.cle !== i.cle) } }));
      const s = r.offres > 1 ? 's' : '';
      dire(`« ${i.exemple || i.titre_norm} » rangé sous ${f.code}${r.offres ? ` : ${nombre(r.offres)} offre${s} classée${s}` : ''}.`);
    }, () => lire('intitules')),
  });
  // Les fiches d'un de nos métiers, enregistrées à chaque changement
  const poser = (g: Groupe, metiers: string[]) => geste(async () => {
    const r = await appeler<Groupe>(ADRESSES.groupes, { methode: 'POST', corps: { nom: g.nom, metiers } });
    setLus((x) => ({ ...x, [ADRESSES.groupes]: { groupes: (x[ADRESSES.groupes]?.groupes ?? []).map((y) => (y.cle === g.cle ? { ...y, ...r } : y)) } }));
  });
  // Un métier neuf naît avec sa première fiche
  const creer = (nom: string, f: Fiche) => geste(async () => {
    const neuf = await appeler<Groupe>(ADRESSES.groupes, { methode: 'POST', corps: { nom, metiers: [f.code] } });
    // Nom rangé par le serveur sous un métier connu : ses fiches reviennent
    const avant = listes.groupes?.find((y) => y.cle === neuf.cle);
    const r = avant && avant.metiers.some((m) => !neuf.metiers.includes(m))
      ? await appeler<Groupe>(ADRESSES.groupes, { methode: 'POST', corps: { nom: avant.nom, metiers: [...new Set([...avant.metiers, f.code])] } })
      : neuf;
    setLus((x) => {
      const autres = (x[ADRESSES.groupes]?.groupes ?? []).filter((y) => y.cle !== r.cle);
      return { ...x, [ADRESSES.groupes]: { groupes: [...autres, r].sort((a, b) => a.nom.localeCompare(b.nom)) } };
    });
    setNouveau('');
  });

  if (!montree) return null;
  // Lecture en échec, même sur une liste montrée, ou liste vide : une ligne
  const vide = (texte: string) => (erreur ? <li className="vide">{erreur}</li> : lignes && !lignes.length ? <li className="vide">{texte}</li> : null);
  return (
    <section className="bloc-v classement" aria-label="Classement">
      <div className="bloc-tete">
        <h3 className="etiquette">Classement</h3>
        {montree === 'candidates' && (
          <div className="cl-statuts" role="group" aria-label="Statuts montrés">
            {STATUTS.map((s) => (
              <button key={s.cle} type="button" className={`choix${choisis.includes(s.cle) ? ' actif' : ''}`} aria-pressed={choisis.includes(s.cle)} onClick={() => basculer(s.cle)}>
                {s.filtre}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="onglets-fe" role="tablist" aria-label="Listes du classement">
        {actives.map((l) => {
          const n = listes[l]?.length;
          return (
            <button key={l} type="button" role="tab" aria-selected={l === montree} className="onglet-fe" onClick={() => l !== montree && passer(() => setVue(l))}>
              {TITRES[l]}{n !== undefined && <b>{nombre(n)}</b>}
            </button>
          );
        })}
      </div>
      <div ref={zone} role="tabpanel" aria-label={TITRES[montree]}>
        {montree === 'candidates' && (
          <ul key={adresse('candidates')} className="cl-l cl-candidates">
            <li className="cl-tete">
              <span>Mot</span><span>Statut</span><span>Motif</span><span>Intitulés</span><span>Offres</span><span>Confirmations</span><span>Dernière vue</span><span>Exemples</span><span />
            </li>
            {listes.candidates?.map((c) => {
              const s = STATUTS.find((x) => x.cle === c.statut);
              return (
                <li key={c.cle}>
                  <b title={c.mot}>{c.mot}</b>
                  <span><span className={`eo ${s?.classe ?? ''}`}>{s?.nom ?? c.statut}</span></span>
                  <span title={c.motif ?? undefined}>{c.motif || '—'}</span>
                  <span>{nombre(c.intitules)}</span>
                  <span>{nombre(c.offres)}</span>
                  <span>{nombre(c.confirmations)}</span>
                  <span title={jourEtHeure(c.derniere_vue)}>{jourMois(c.derniere_vue)}</span>
                  <span title={c.exemples?.join('\n')}>{c.exemples?.join(' · ') || '—'}</span>
                  <span className="cl-gestes">
                    <Action icone={ICONES.valider} txt disabled={c.statut === 'confirme'} aria-haspopup="dialog" onClick={() => decider(c, 'confirmer')}>Confirmer</Action>
                    <Action icone={ICONES.croix} txt disabled={c.statut === 'refuse'} aria-haspopup="dialog" onClick={() => decider(c, 'refuser')}>Refuser</Action>
                  </span>
                </li>
              );
            })}
            {vide('Aucune compétence candidate.')}
          </ul>
        )}
        {montree === 'intitules' && (
          <ul className="cl-l cl-intitules">
            <li className="cl-tete"><span>Sorte</span><span>Intitulé</span><span>Offres</span><span>Dernière vue</span><span /></li>
            {listes.intitules?.map((i) => {
              const titre = i.exemple || i.titre_norm;
              const ouvert = rangement === i.cle;
              return (
                <Fragment key={i.cle}>
                  <li className={ouvert ? 'ouverte' : undefined}>
                    <span><span className="tag-f">{i.sorte === 'recherche' ? 'Recherche' : 'Offre'}</span></span>
                    <b title={[i.titre_norm, i.langue].filter(Boolean).join(' · ')}>{titre}</b>
                    <span>{i.sorte === 'recherche' ? '—' : nombre(i.offres)}</span>
                    <span title={jourEtHeure(i.derniere_vue)}>{jourMois(i.derniere_vue)}</span>
                    <span className="cl-gestes">
                      <Action icone={ICONES.dossier} txt allume={ouvert} aria-expanded={ouvert} onClick={() => setRangement(ouvert ? null : i.cle)}>Ranger</Action>
                    </span>
                  </li>
                  {ouvert && (
                    <li className="cl-rangement ouverte">
                      <ChercheFiche libelle={`Fiche du ROME pour « ${titre} »`} autoFocus dire={dire} echap={() => setRangement(null)} choisir={(f) => ranger(i, f)} />
                    </li>
                  )}
                </Fragment>
              );
            })}
            {vide('Aucun intitulé à classer.')}
          </ul>
        )}
        {montree === 'groupes' && (
          <ul className="cl-l cl-groupes">
            <li className="cl-tete"><span>Métier</span><span>Fiches</span></li>
            {listes.groupes?.map((g) => (
              <li key={g.cle}>
                <b title={g.nom}>{g.nom}</b>
                <ChercheFiche libelle={`Ajouter une fiche à ${g.nom}`} deja={g.metiers} dire={dire} choisir={(f) => {
                  setLibelles((x) => ({ ...x, [f.code]: f.libelle }));
                  if (!occupe && !g.metiers.includes(f.code)) void poser(g, [...g.metiers, f.code]);
                }}>
                  {g.metiers.map((m) => (
                    <span key={m} className="puce" title={libelles[m]}>
                      <b>{m}</b>{libelles[m] && <span>{libelles[m]}</span>}
                      {g.metiers.length > 1 && (
                        <button type="button" disabled={occupe} aria-label={`Retirer ${m} de ${g.nom}`} onClick={() => void poser(g, g.metiers.filter((x) => x !== m))}>×</button>
                      )}
                    </span>
                  ))}
                </ChercheFiche>
              </li>
            ))}
            {vide('Aucun groupe de métiers.')}
            <li className="cl-nouveau">
              <input type="text" className="saisie" maxLength={LIMITES.ligne} placeholder="Nouveau métier" aria-label="Nom du nouveau métier" value={nouveau}
                onChange={(e) => setNouveau(e.target.value)} />
              <ChercheFiche libelle={`Première fiche de ${nouveau.trim() || 'ce métier'}`} dire={dire} choisir={(f) => {
                setLibelles((x) => ({ ...x, [f.code]: f.libelle }));
                if (!nouveau.trim()) dire('Nommez le métier avant sa première fiche.', true);
                else if (!occupe) void creer(nouveau.trim(), f);
              }} />
            </li>
          </ul>
        )}
      </div>
      {demande && (
        <Confirmer admin question={demande.question} detail={demande.detail} action="Confirmer" onAnnuler={() => setDemande(null)}
          onConfirmer={async () => {
            await demande.faire();
            setDemande(null);
          }} />
      )}
    </section>
  );
}

// Une fiche du ROME à chercher : le serveur propose, clic ou Entrée choisit
function ChercheFiche({ libelle, deja = [], autoFocus, dire, choisir, echap, children }: {
  libelle: string; deja?: string[]; autoFocus?: boolean; dire: Dire; choisir: (f: Fiche) => void; echap?: () => void; children?: ReactNode;
}) {
  const id = useId();
  const [q, setQ] = useState('');
  const [trouves, setTrouves] = useState<Fiche[]>([]);
  const [ouvert, setOuvert] = useState(false);
  const [vise, setVise] = useState(0);
  // Lue 200 ms après la dernière frappe ; une réponse dépassée ne compte plus
  useEffect(() => {
    const texte = q.trim();
    if (!texte) {
      setTrouves([]);
      return;
    }
    let vivant = true;
    const minuteur = window.setTimeout(() => {
      appeler<{ metiers: Fiche[] }>(`/veille/metiers?q=${encodeURIComponent(texte)}`).then((r) => {
        if (!vivant) return;
        setTrouves(r.metiers);
        setVise(0);
      }, (e) => {
        if (vivant) dire(e instanceof ErreurIllusion && e.statut === 404 ? 'Recherche des fiches absente de ce serveur.' : message(e), true);
      });
    }, 200);
    return () => {
      vivant = false;
      window.clearTimeout(minuteur);
    };
  }, [q, dire]);
  const montre = ouvert && trouves.length > 0;
  const fermer = () => {
    setOuvert(false);
    setQ('');
  };
  const prendre = (f: Fiche) => {
    choisir(f);
    fermer();
  };
  return (
    <div className="choix-hote cl-cherche">
      <span className={`saisie saisie-puces${montre ? ' ouvert' : ''}`}>
        {children}
        <input
          type="text" role="combobox" className="ajout-puce" autoComplete="off" maxLength={LIMITES.ligne} placeholder="Fiche du ROME…" aria-label={libelle}
          autoFocus={autoFocus} value={q} aria-autocomplete="list" aria-expanded={montre} aria-controls={`${id}-liste`} aria-activedescendant={montre ? `${id}-o${vise}` : undefined}
          onFocus={() => setOuvert(true)}
          onBlur={fermer}
          onChange={(e) => {
            setQ(e.target.value);
            setOuvert(true);
          }}
          onKeyDown={(e) => {
            if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && montre) {
              e.preventDefault();
              setVise((v) => (v + (e.key === 'ArrowDown' ? 1 : -1) + trouves.length) % trouves.length);
            } else if (e.key === 'Enter' && montre) {
              e.preventDefault();
              prendre(trouves[vise]);
            } else if (e.key === 'Escape' && (montre || echap)) {
              // Échap ferme la liste, puis la recherche ; jamais la fenêtre
              e.preventDefault();
              e.stopPropagation();
              if (montre) fermer();
              else echap?.();
            }
          }}
        />
      </span>
      {montre && (
        // Au-dessus de la page, comme une liste native : la fenêtre ne la coupe pas
        <Menu id={`${id}-liste`} role="listbox" aria-label={libelle} className="menu-choix" popover="manual"
          ref={(menu) => { if (menu && !menu.matches(':popover-open')) menu.showPopover(); }}>
          <div className="menu-liste">
            {trouves.map((f, i) => (
              <OptionMenu key={f.code} id={`${id}-o${i}`} actif={deja.includes(f.code)} className={i === vise ? 'vise' : undefined} tabIndex={-1} title={f.domaine}
                onMouseDown={(e) => e.preventDefault()} onClick={() => prendre(f)}>
                <b>{f.code}</b><span className="nom">{f.libelle}</span>
              </OptionMenu>
            ))}
          </div>
        </Menu>
      )}
    </div>
  );
}
