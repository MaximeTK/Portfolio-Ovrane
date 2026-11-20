'use client';

import '../offres/offres.css';
import './recherche.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { appeler } from '../../api';
import { repris, useGarder } from '../../stockage';
import { Fenetre, usePanneau } from '../../dock/Dock';
import { AuPied, Confirmer, Panneau, type Elements, type Onglet } from '../../dock/Panneau';
import { PageDock } from '../../activite/PageDock';
import { LienIllusion } from '../../partage/LienIllusion';
import { Action } from '../../elements/Action';
import { useAvis } from '../../elements/Avis';
import { Champ, ChampSaisie, SectionFiche } from '../../elements/Champ';
import { ChoixCherche, Menu, OptionMenu, useMenu, type OptionChoix } from '../../elements/Menu';
import { ActionOnglet, useOuvreur } from '../../elements/Groupes';
import { ICONES } from '../../elements/icones';
import { LANGUES, message, nomFichier, nomLangue, sansJson } from '../../elements/format';
import { useCartes, useParametresVeille, type ProfilRecherche } from '../offres/commun';
import { useGeste, useLecture } from '../commun';

// Ce que /veille/jobboards rend : les miens, ni ceux des autres ni ceux d'Illusion
type MonJobboard = { url: string; nom: string };
type ProfilDispo = { nom: string; chemin: string };
type Incomplets = Record<string, { cle: string; libelle: string }[]>;

// Un profil de recherche = une carte ; ses listes s'éditent en puces
type CarteRecherche = {
  id: number; enregistre: boolean; nom: string; actif: boolean; langue: string;
  mots_cles: string[]; mots_bannis: string[]; pays: string; lieux: string[]; profils_candidature: string[];
};
let numero = 0;
const carteRecherche = (p: Partial<ProfilRecherche>, enregistre: boolean): CarteRecherche => ({
  id: ++numero, enregistre, nom: p.nom ?? '', actif: p.actif !== false, langue: p.langue || 'fr', mots_cles: p.mots_cles ?? [],
  mots_bannis: p.mots_bannis ?? [], pays: p.pays || 'FR', lieux: p.lieux ?? [], profils_candidature: p.profils_candidature ?? [],
});
const lireRecherche = (c: CarteRecherche): ProfilRecherche => ({
  nom: c.nom.trim(), actif: c.actif, langue: c.langue, mots_cles: c.mots_cles, mots_bannis: c.mots_bannis,
  pays: c.pays, lieux: c.lieux, profils_candidature: c.profils_candidature,
});
// Un profil s'enregistre avec un nom, un profil qui postule et un poste cherché
const manque = (c: CarteRecherche) => (!c.nom.trim() ? 'Donnez un nom au profil.'
  : !c.profils_candidature.length ? 'Attachez au moins un profil qui postule.'
    : !c.mots_cles.length ? 'Ajoutez au moins un poste cherché.' : undefined);
const pret = (c: CarteRecherche) => !manque(c);
const versProfil = (nom?: string) => `profil?${nom ? `fiche=${encodeURIComponent(nom)}` : 'nouveau=1'}`;

export default function PageRecherche() {
  return (
    <PageDock id="recherche" principal="recherche" panneau="jobboards">
      <Recherche />
    </PageDock>
  );
}

function Recherche() {
  const { estOuvert, ouvrir, fermer } = usePanneau();
  const ouvreur = useOuvreur();
  const { lu, erreur, relire } = useLecture<MonJobboard[]>('recherche', 'jobboards', '/veille/jobboards');
  const { dire, vue } = useAvis('avis', true, erreur);
  const { occupe, geste } = useGeste((t) => dire(t, true));
  const [url, setUrl] = useState('');
  const [nom, setNom] = useState('');
  useEffect(() => {
    void relire();
  }, [relire]);

  // Les CV qu'on peut attacher, et ceux à compléter : gardés, le retour ne clignote pas
  const [profils, setProfils] = useState(() => repris<ProfilDispo[]>('recherche:profils', []));
  const [incomplets, setIncomplets] = useState(() => repris<Incomplets>('recherche:incomplets', {}));
  useGarder('recherche', { profils, incomplets });
  const lireProfils = useCallback(async () => {
    try {
      const [p, i] = await Promise.all([appeler<ProfilDispo[]>('/profils-candidature'), appeler<{ profils: Incomplets }>('/profils-incomplets')]);
      setProfils(p);
      setIncomplets(i.profils ?? {});
    } catch (e) {
      dire(message(e), true);
    }
  }, [dire]);
  useEffect(() => {
    void lireProfils();
  }, [lireProfils]);
  const { parametres, enregistrer } = useParametresVeille('recherche', dire, lireProfils);
  const { cartes } = useCartes({ source: parametres?.profils_recherche, carte: carteRecherche, lire: lireRecherche, sauver: async () => true });
  // Une carte s'enregistre seule : les autres restent telles que la base les garde
  const ranger = (changer: (cs: CarteRecherche[]) => CarteRecherche[], texte: string, apres?: () => void) => geste(async () => {
    if (!(await enregistrer({ profils_recherche: changer(cartes.filter((x) => x.enregistre)).map(lireRecherche).filter((x) => x.nom) }))) return;
    dire(texte);
    apres?.();
  });
  // Un nouveau profil, vierge ou copié, s'écrit dans sa fenêtre du panneau
  const [neuf, setNeuf] = useState(() => carteRecherche({ actif: true }, false));
  const nouvelle = (p: Partial<ProfilRecherche>) => {
    setNeuf(carteRecherche(p, false));
    ouvrir('profil');
  };

  const ajouter = () => geste(async () => {
    await appeler('/veille/jobboards', { methode: 'POST', corps: { url: url.trim(), nom: nom.trim() } });
    dire(`${nom.trim() || url.trim()} : ajouté, fouillé avec vos recherches dès le prochain cycle de veille.`);
    setUrl('');
    setNom('');
  }, relire);
  const retirer = (j: MonJobboard) => geste(async () => {
    await appeler(`/veille/jobboards?url=${encodeURIComponent(j.url)}`, { methode: 'DELETE' });
    dire(`${j.nom || j.url} : retiré de votre veille.`);
  }, relire);

  // Mes jobboards restent au panneau ; l'ajout n'y paraît qu'ouvert
  const onglets: Onglet[] = [
    ...(estOuvert('profil') ? [{
      cle: 'profil', titre: 'Nouveau profil', label: 'Nouveau profil de recherche', groupe: 'profil',
      corps: (
        <FormProfil id="pr-neuf" label="Nouveau profil de recherche" b={neuf} poser={(champs) => setNeuf((x) => ({ ...x, ...champs }))}
          profils={profils} incomplets={incomplets} envoyer={() => {
            if (pret(neuf) && !occupe) void ranger((cs) => [...cs, neuf], `« ${neuf.nom.trim()} » enregistré.`, fermer);
          }} />
      ),
      pied: (
        <>
          <Action onClick={fermer}>Annuler</Action>
          <Action plein type="submit" form="pr-neuf" iconeApres={ICONES.fleche_pages} title={manque(neuf)} disabled={occupe || !pret(neuf)}>Enregistrer</Action>
        </>
      ),
    }] : []),
    {
      cle: 'jobboards', titre: 'Mes jobboards', label: 'Mes jobboards',
      corps: (
        <div className="section-f">
          {lu && !lu.length && <p className="texte-f">Aucun jobboard : ajoutez l&apos;adresse d&apos;un site d&apos;offres, il sera fouillé avec vos recherches à chaque cycle de veille.</p>}
          <ul className="liste-f jobboards-r">
            {(lu ?? []).map((j) => (
              <li key={j.url}>
                <span className="nom-j"><b title={j.nom}>{j.nom || 'Sans nom'}</b><span className="d" title={j.url}>{j.url.replace(/^https?:\/\/(www\.)?/i, '')}</span></span>
                <button type="button" className="lien-d" disabled={occupe} title="Il ne sera plus fouillé pour vous" onClick={() => void retirer(j)}>Retirer</button>
              </li>
            ))}
          </ul>
        </div>
      ),
      pied: <ActionOnglet cle="jobboard" plein iconeApres={ICONES.plus_pages} title="Ajouter un jobboard">Ajouter un jobboard</ActionOnglet>,
    },
    ...(estOuvert('jobboard') ? [{
      cle: 'jobboard', titre: 'Ajouter un jobboard', label: 'Ajouter un jobboard',
      corps: (
        <form id="ajout-jobboard" className="section-f" aria-label="Ajouter un jobboard" onSubmit={(e) => {
          e.preventDefault();
          if (url.trim() && !occupe) void ajouter();
        }}>
          <ChampSaisie id="jb-url" libelle="Adresse du jobboard" type="url" placeholder="https://…/offres" required value={url} onChange={(e) => setUrl(e.target.value)} />
          <ChampSaisie id="jb-nom" libelle="Nom" placeholder="Facultatif" value={nom} onChange={(e) => setNom(e.target.value)} />
          <p className="aide-champ">Le site rejoint la veille : ses offres sont cherchées avec vos profils de recherche, à chaque cycle.</p>
        </form>
      ),
      pied: (
        <>
          <Action onClick={() => {
            setUrl('');
            setNom('');
            fermer();
          }}>Annuler</Action>
          <Action plein iconeApres={ICONES.plus_pages} type="submit" form="ajout-jobboard" disabled={occupe || !url.trim()}>Ajouter</Action>
        </>
      ),
    }] : []),
  ];

  // Modifier un profil : sa fenêtre, comme une fiche ; l'objet est son nom
  const elements: Elements = {
    modifier: (n) => {
      const c = cartes.find((x) => x.nom === n);
      return c ? {
        cle: 'modifier', titre: `Modifier ${c.nom}`, label: `Modifier le profil ${c.nom}`, groupe: 'modifier', pied: true,
        corps: (
          <ModifierProfil c={c} profils={profils} incomplets={incomplets} occupe={occupe}
            sauver={(b) => ranger((cs) => cs.map((x) => (x.id === c.id ? b : x)), `« ${b.nom.trim()} » enregistré.`, fermer)}
            supprimer={() => ranger((cs) => cs.filter((x) => x.id !== c.id), `« ${c.nom} » supprimé.`, fermer)} />
        ),
      } : null;
    },
  };

  return (
    <>
      <Fenetre id="recherche" as="main" className="tableau" aria-label="Profils de recherche" titrePrise="Glisser pour détacher vos profils de recherche">
        <div className="outils">
          <span className="espace" />
          <div className="actions" role="group" aria-label="Actions">
            <ActionOnglet cle="jobboards" txt={false} title="Mes jobboards">Mes jobboards</ActionOnglet>
            <ActionOnglet cle="profil" plein iconeApres={ICONES.plus_pages} title="Nouveau profil" {...ouvreur('profil', () => setNeuf(carteRecherche({ actif: true }, false)))}>Nouveau profil</ActionOnglet>
          </div>
        </div>
        <div className="defile">
          <div className="cartes-r">
            {cartes.map((c) => (
              <CarteProfil key={c.id} c={c} incomplets={incomplets} occupe={occupe}
                modifier={() => ouvrir('modifier', c.nom)}
                basculer={() => ranger((cs) => cs.map((x) => (x.id === c.id ? { ...x, actif: !x.actif } : x)),
                  c.actif ? `« ${c.nom} » désactivé : la veille ne le cherche plus.` : `« ${c.nom} » activé : la veille le cherche de nouveau.`)}
                dupliquer={() => nouvelle({ ...lireRecherche(c), nom: `${c.nom} (copie)` })}
                supprimer={async () => ranger((cs) => cs.filter((x) => x.id !== c.id), `« ${c.nom} » supprimé.`)} />
            ))}
            {!cartes.length && <p className="texte-f">Aucun profil de recherche : sans profil actif, la veille ne sait pas quoi chercher.</p>}
          </div>
        </div>
        {vue}
      </Fenetre>
      <Panneau elements={elements} onglets={onglets} />
    </>
  );
}

// Une carte : nom et état, une ligne d'appui, puis les deux listes en texte
// Le menu ⋯ porte Modifier, Activer ou Désactiver, Dupliquer et Supprimer
function CarteProfil({ c, incomplets, occupe, modifier, basculer, dupliquer, supprimer }: {
  c: CarteRecherche; incomplets: Incomplets; occupe: boolean;
  modifier: () => void; basculer: () => void; dupliquer: () => void; supprimer: () => Promise<unknown>;
}) {
  const [confirmation, setConfirmation] = useState(false);
  const { ouvert, setOuvert, fermer, hote } = useMenu();
  const fautifs = c.profils_candidature.map(nomFichier).filter((n) => incomplets[n]);
  const cvs = c.profils_candidature.map((ch) => `CV ${sansJson(nomFichier(ch))}`).join(', ') || 'Aucun CV';
  // En pause : actif, mais aucun CV ne peut candidater
  const enPause = c.actif && fautifs.length === c.profils_candidature.length;
  const [classeEtat, etat, titreEtat] = !c.actif ? ['ech', 'Désactivé', 'La veille ne cherche pas ce profil.']
    : enPause ? ['main', 'En pause', 'Actif, mais aucun CV ne peut candidater : ses offres attendent.']
      : ['env', 'Actif', 'La veille cherche ce profil et ses offres partent.'];
  const geste = (agir: () => void) => () => {
    fermer();
    agir();
  };
  return (
    <article className={`carte-r${fautifs.length ? ' alerte' : ''}`} aria-label={`Profil de recherche ${c.nom || 'nouveau'}`}>
      <header className="tete-r">
        <div className="titre-r">
          <h3 className="nom-r">{c.nom}<span className={`eo ${classeEtat}`} title={titreEtat}>{etat}</span></h3>
          <p className="appui-r">{nomLangue(c.langue)} · {nomPays(c.pays)} · {c.lieux.length ? c.lieux.join(', ') : 'tout le pays'} · {cvs}</p>
        </div>
        <div ref={hote} className="menu-hote">
          <Action icone={ICONES.points} aria-label={`Plus d'actions sur ${c.nom}`} aria-haspopup="menu" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)} />
          {ouvert && (
            <Menu role="menu" aria-label={`Actions sur ${c.nom}`}>
              {/* Clic droit : le dock l'ouvre dans une nouvelle fenêtre, comme une fiche */}
              <OptionMenu role="menuitem" aria-selected={undefined} data-ouvre="modifier" data-objet={c.nom} onContextMenu={() => fermer()}
                onClick={geste(modifier)}>{ICONES.crayon}Modifier</OptionMenu>
              <OptionMenu role="menuitem" aria-selected={undefined} className={c.actif ? 'rouge' : undefined} disabled={occupe} onClick={geste(basculer)}>
                {c.actif ? ICONES.arreter : ICONES.jouer}{c.actif ? 'Désactiver' : 'Activer'}
              </OptionMenu>
              <OptionMenu role="menuitem" aria-selected={undefined} onClick={geste(dupliquer)}>{ICONES.dupliquer}Dupliquer le profil</OptionMenu>
              <hr className="separe-menu" />
              <OptionMenu role="menuitem" aria-selected={undefined} className="rouge" onClick={geste(() => setConfirmation(true))}>{ICONES.supprimer}Supprimer le profil…</OptionMenu>
            </Menu>
          )}
        </div>
      </header>
      {confirmation && (
        <Confirmer question={`Supprimer « ${c.nom} » ?`} detail="La veille ne cherchera plus ses postes. Cette action ne s'annule pas." action="Supprimer"
          occupe={occupe} onAnnuler={() => setConfirmation(false)} onConfirmer={supprimer} />
      )}
      {fautifs.map((n) => (
        <div key={n} className="bandeau-r" role="status" title={`Champs vides : ${incomplets[n].map((m) => m.libelle).join(', ')}`}>
          <p>Le CV « {sansJson(n)} » ne peut pas candidater : {incomplets[n].length} champ(s) vide(s).</p>
          <LienIllusion className="action" vers={versProfil(n)}>Compléter le CV</LienIllusion>
        </div>
      ))}
      <dl className="listes-r">
        <dt>Postes cherchés</dt>
        <dd>{c.mots_cles.join(', ') || 'Aucun poste : la veille ne cherche rien pour ce profil.'}</dd>
        <dt>Termes à éviter</dt>
        <dd className="banni">{c.mots_bannis.join(', ') || 'Aucun terme à éviter.'}</dd>
      </dl>
    </article>
  );
}

// Modifier dans sa fenêtre : brouillon, puis Supprimer, Annuler, Enregistrer
function ModifierProfil({ c, profils, incomplets, occupe, sauver, supprimer }: {
  c: CarteRecherche; profils: ProfilDispo[]; incomplets: Incomplets; occupe: boolean;
  sauver: (b: CarteRecherche) => Promise<unknown>; supprimer: () => Promise<unknown>;
}) {
  const { fermer } = usePanneau();
  const [brouillon, setBrouillon] = useState(c);
  const [confirmation, setConfirmation] = useState(false);
  const id = `pr-m${c.id}`;
  return (
    <>
      {confirmation && (
        <Confirmer question={`Supprimer « ${c.nom} » ?`} detail="La veille ne cherchera plus ses postes. Cette action ne s'annule pas." action="Supprimer"
          occupe={occupe} onAnnuler={() => setConfirmation(false)} onConfirmer={supprimer} />
      )}
      <FormProfil id={id} label={`Modifier ${c.nom}`} b={brouillon} poser={(champs) => setBrouillon((x) => ({ ...x, ...champs }))}
        profils={profils} incomplets={incomplets} envoyer={() => {
          if (pret(brouillon) && !occupe) void sauver(brouillon);
        }} />
      <AuPied>
        <Action rouge onClick={() => setConfirmation(true)}>Supprimer le profil…</Action>
        <span className="espace" />
        <Action onClick={fermer}>Annuler</Action>
        <Action plein type="submit" form={id} iconeApres={ICONES.fleche_pages} title={manque(brouillon)} disabled={occupe || !pret(brouillon)}>Enregistrer</Action>
      </AuPied>
    </>
  );
}

// Le formulaire d'un profil, dans sa fenêtre : nouveau ou à modifier
function FormProfil({ id, label, b, poser, profils, incomplets, envoyer }: {
  id: string; label: string; b: CarteRecherche; poser: (champs: Partial<CarteRecherche>) => void;
  profils: ProfilDispo[]; incomplets: Incomplets; envoyer: () => void;
}) {
  const pays = usePays();
  return (
    <form id={id} className="form-r" aria-label={label} onSubmit={(e) => {
      e.preventDefault();
      envoyer();
    }}>
      <ChampSaisie id={`${id}-nom`} classeChamp="court-r" libelle="Nom du profil" required value={b.nom} onChange={(e) => poser({ nom: e.target.value })} />
      <SectionFiche titre="Ciblage">
        <div className="rangee-r">
          <Champ pour={`${id}-langue`} libelle="Langue des offres">
            <ChoixMenu id={`${id}-langue`} valeur={b.langue} changer={(langue) => poser({ langue })}
              options={Object.entries(b.langue in LANGUES ? LANGUES : { ...LANGUES, [b.langue]: b.langue }).map(([v, l]) => ({ valeur: v, libelle: `${l} (${v})` }))} />
          </Champ>
          {/* Un autre pays repart sans lieu : ceux d'avant n'y sont pas */}
          <ChoixCherche id={`${id}-pays`} libelle="Pays" valeur={b.pays}
            options={pays.some((p) => p.valeur === b.pays) ? pays : [{ valeur: b.pays, nom: nomPays(b.pays) }, ...pays]}
            choisir={(code) => code && code !== b.pays && poser({ pays: code, lieux: [] })} />
        </div>
        <Champ pour={`${id}-lieux`} libelle="Lieux" aide={`Vide : ${b.pays === 'FR' ? 'toute la France, ou le ciblage général de la Veille' : 'tout le pays'}. Lieux : GeoNames, CC BY 4.0.`}>
          <ChampLieux id={`${id}-lieux`} pays={b.pays} valeurs={b.lieux} changer={(lieux) => poser({ lieux })} />
        </Champ>
        <Champ pour={`${id}-cv`} libelle="Profils qui postulent">
          <span className="saisie saisie-puces" data-requis>
            {b.profils_candidature.map((ch) => {
              const n = nomFichier(ch);
              return (
                <span key={ch} className={`puce${incomplets[n] ? ' incomplet' : ''}`} title={ch}>
                  <LienIllusion vers={versProfil(n)} className="puce-lien">{sansJson(n)}</LienIllusion>
                  <button type="button" aria-label={`Retirer ${sansJson(n)}`} onClick={() => poser({ profils_candidature: b.profils_candidature.filter((x) => x !== ch) })}>×</button>
                </span>
              );
            })}
            <AttacherCv id={`${id}-cv`} profils={profils} attaches={b.profils_candidature} attacher={(ch) => poser({ profils_candidature: [...b.profils_candidature, ch] })} />
          </span>
        </Champ>
      </SectionFiche>
      <SectionFiche titre="Recherche">
        <Champ pour={`${id}-postes`} libelle="Postes cherchés">
          <Puces id={`${id}-postes`} libelle="Postes cherchés" requis valeurs={b.mots_cles} changer={(mots_cles) => poser({ mots_cles })} invite="Ajouter un poste" />
        </Champ>
        <Champ pour={`${id}-bannis`} libelle="Termes à éviter">
          <Puces id={`${id}-bannis`} libelle="Termes à éviter" classe="banni" valeurs={b.mots_bannis} changer={(mots_bannis) => poser({ mots_bannis })} invite="Ajouter un terme" />
        </Champ>
      </SectionFiche>
    </form>
  );
}

// Attacher un CV : le menu du site, sous le bouton, avec les CV libres
function AttacherCv({ id, profils, attaches, attacher }: { id: string; profils: ProfilDispo[]; attaches: string[]; attacher: (chemin: string) => void }) {
  const { ouvert, setOuvert, fermer, hote } = useMenu(true);
  const pris = new Set(attaches.map(nomFichier));
  const libres = profils.filter((p) => !pris.has(p.nom));
  if (!libres.length) return <LienIllusion vers={versProfil()} className="puce ajout" title="Ouvre un profil vierge sur la page Profil.">+ Nouveau CV</LienIllusion>;
  return (
    <div ref={hote} className="menu-hote">
      <button id={id} type="button" className="attacher-r" aria-haspopup="listbox" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>+ Attacher un CV{ICONES.chevron}</button>
      {ouvert && (
        <Menu className="menu-cv-r" role="listbox" aria-label="CV à attacher">
          <div className="menu-liste">
            {libres.map((p) => (
              <OptionMenu key={p.nom} onClick={() => {
                attacher(p.chemin);
                fermer();
              }}>{sansJson(p.nom)}</OptionMenu>
            ))}
          </div>
        </Menu>
      )}
    </div>
  );
}

// Un choix dans une liste : le bouton a la boîte des saisies, le menu du site s'ouvre dessous
function ChoixMenu({ id, valeur, options, changer }: { id: string; valeur: string; options: { valeur: string; libelle: string }[]; changer: (v: string) => void }) {
  const { ouvert, setOuvert, fermer, hote } = useMenu(true);
  return (
    <div ref={hote} className="menu-hote choix-r">
      <button id={id} type="button" className="saisie choix-bouton-r" aria-haspopup="listbox" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>
        <span>{options.find((o) => o.valeur === valeur)?.libelle ?? valeur}</span>{ICONES.chevron}
      </button>
      {ouvert && (
        <Menu className="lieux" role="listbox" aria-labelledby={id}>
          <div className="menu-liste">
            {options.map((o) => (
              <OptionMenu key={o.valeur} actif={o.valeur === valeur} onClick={() => {
                changer(o.valeur);
                fermer();
              }}>{o.libelle}</OptionMenu>
            ))}
          </div>
        </Menu>
      )}
    </div>
  );
}

// Une liste en puces : Entrée ou virgule ajoute, × ou Retour arrière retire
function Puces({ id, libelle, valeurs, changer, invite, classe, requis }: {
  id: string; libelle: string; valeurs: string[]; changer: (v: string[]) => void; invite: string; classe?: string; requis?: boolean;
}) {
  const [saisie, setSaisie] = useState('');
  const poser = () => {
    const neufs = saisie.split(',').map((s) => s.trim()).filter((s) => s && !valeurs.some((v) => v.toLowerCase() === s.toLowerCase()));
    if (neufs.length) changer([...valeurs, ...neufs]);
    setSaisie('');
  };
  return (
    <span className="saisie saisie-puces">
      {valeurs.map((v) => (
        <span key={v} className={`puce${classe ? ` ${classe}` : ''}`}>{v}<button type="button" aria-label={`Retirer ${v}`} onClick={() => changer(valeurs.filter((x) => x !== v))}>×</button></span>
      ))}
      <input id={id} className="ajout-puce" aria-required={requis} value={saisie} placeholder={invite} title={`${libelle} : ${invite.toLowerCase()}`} onChange={(e) => setSaisie(e.target.value)} onBlur={poser}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            poser();
          } else if (e.key === 'Backspace' && !saisie && valeurs.length) changer(valeurs.slice(0, -1));
        }} />
    </span>
  );
}

// Les noms des pays en français, par leur code ISO ; le code s'il est inconnu
const NOMS_PAYS = new Intl.DisplayNames(['fr'], { type: 'region' });
const nomPays = (code: string) => {
  try {
    return NOMS_PAYS.of(code) ?? code;
  } catch {
    return code;
  }
};

// Les pays proposés, lus une fois : la France d'abord, puis par leur nom
let PAYS: OptionChoix[] = [];
function usePays() {
  const [pays, setPays] = useState(PAYS);
  useEffect(() => {
    if (PAYS.length) return;
    appeler<string[]>('/lieux/pays').then((codes) => {
      PAYS = codes.map((c) => ({ valeur: c, nom: nomPays(c) }))
        .sort((a, b) => (a.valeur === 'FR' ? -1 : b.valeur === 'FR' ? 1 : a.nom.localeCompare(b.nom, 'fr')));
      setPays(PAYS);
    }).catch(() => undefined);
  }, []);
  return pays;
}

type Lieu = { libelle: string; sorte: string };
const SORTES_LIEU: Record<string, string> = { region: 'région', departement: 'département', ville: 'ville' };

// Lieux en puces ; la saisie propose régions, départements et villes du pays
function ChampLieux({ id, pays, valeurs, changer }: { id: string; pays: string; valeurs: string[]; changer: (v: string[]) => void }) {
  const [saisie, setSaisie] = useState('');
  const [propositions, setPropositions] = useState<Lieu[]>([]);
  const rang = useRef(0);
  // Sans saisie, les plus grands lieux du pays ; chaque frappe relit la liste
  const proposer = async (v: string) => {
    const n = ++rang.current;
    const lus = await appeler<Lieu[]>(`/lieux/propositions?pays=${pays}&q=${encodeURIComponent(v.trim())}`).catch(() => []);
    if (n === rang.current) setPropositions(lus.filter((l) => !valeurs.includes(l.libelle)));
  };
  const ajouter = (libelle: string) => {
    rang.current++;
    const propre = libelle.trim();
    if (propre && !valeurs.includes(propre)) changer([...valeurs, propre]);
    setSaisie('');
    setPropositions([]);
  };
  return (
    <span className="saisie saisie-puces champ-lieu-r">
      {valeurs.map((v) => (
        <span key={v} className="puce">{v}<button type="button" aria-label={`Retirer ${v}`} onClick={() => changer(valeurs.filter((x) => x !== v))}>×</button></span>
      ))}
      <input id={id} className="ajout-puce" value={saisie} placeholder="Ville, région ou département" autoComplete="off" role="combobox" aria-autocomplete="list"
        aria-expanded={propositions.length > 0} aria-controls={`${id}-lieux`} onFocus={() => void proposer(saisie)}
        onChange={(e) => {
          setSaisie(e.target.value);
          void proposer(e.target.value);
        }}
        onBlur={() => setTimeout(() => setPropositions([]), 150)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            // Le premier lieu proposé, sinon le lieu tapé tel quel
            if (saisie.trim()) ajouter(propositions[0]?.libelle ?? saisie);
          } else if (e.key === 'Escape' && propositions.length) {
            e.preventDefault();
            e.stopPropagation();
            setPropositions([]);
          } else if (e.key === 'Backspace' && !saisie && valeurs.length) changer(valeurs.slice(0, -1));
        }} />
      {propositions.length > 0 && (
        <Menu id={`${id}-lieux`} className="lieux" role="listbox" aria-label="Lieux proposés">
          <div className="menu-liste">
            {propositions.map((p) => (
              <OptionMenu key={p.libelle} onMouseDown={(e) => e.preventDefault()} onClick={() => ajouter(p.libelle)}>
                {p.libelle}<span className="sorte-l">{SORTES_LIEU[p.sorte] ?? ''}</span>
              </OptionMenu>
            ))}
          </div>
        </Menu>
      )}
    </span>
  );
}
