'use client';

import './comptes.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Fenetre } from '../../dock/Dock';
import { Confirmer } from '../../dock/Panneau';
import { PageDock } from '../../activite/PageDock';
import { Action } from '../../elements/Action';
import { useAvis } from '../../elements/Avis';
import { BarreOutils } from '../../elements/BarreOutils';
import { jourEtHeure, message } from '../../elements/format';
import { ICONES } from '../../elements/icones';
import { Menu, useMenu } from '../../elements/Menu';
import { demander, useCompteOvrane, useGestes } from '../compte';
import type { ProprietesPage } from '../liste';

type Ligne = {
  id: string; pseudo: string; email: string; creeLe: string; derniereConnexion: string | null; emailVerifie: boolean;
  deuxiemeFacteur: boolean; role: 'admin' | 'utilisateur'; etat: string;
};
type Liste = { comptes: Ligne[]; total: number };
// Le geste à confirmer : le rôle ou l'état à poser sur un compte
type Geste = { compte: Ligne; sorte: 'role' | 'etat'; valeur: string };

const ETATS: Record<string, { nom: string; classe: string }> = {
  actif: { nom: 'Actif', classe: 'env' }, suspendu: { nom: 'Suspendu', classe: 'ech' }, en_attente: { nom: 'En attente', classe: 'main' },
};
const jour = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '—');

// Question, détail, bouton et avis de chaque geste confirmé
function textes({ compte, sorte, valeur }: Geste) {
  const nom = compte.pseudo || compte.email;
  if (sorte === 'role') {
    return valeur === 'admin'
      ? { question: `Donner l'accès admin à ${nom} ?`, detail: 'Le rôle vaut aussitôt, sur tous ses appareils ; un e-mail le prévient.', action: "Donner l'accès", avis: `Accès admin donné à ${nom}.` }
      : { question: `Retirer l'accès admin à ${nom} ?`, detail: 'Le rôle cesse aussitôt, sur tous ses appareils ; un e-mail le prévient.', action: "Retirer l'accès", avis: `Accès admin retiré à ${nom}.` };
  }
  return valeur === 'suspendu'
    ? { question: `Suspendre ${nom} ?`, detail: 'Sa connexion est refusée ; ses données restent.', action: 'Suspendre', avis: `${nom} : compte suspendu.` }
    : { question: `Réactiver ${nom} ?`, detail: 'Le compte peut de nouveau se connecter.', action: 'Réactiver', avis: `${nom} : compte réactivé.` };
}

// Page d'administration : les comptes Ovrane, leur rôle et leur état
export default function PageComptes(_: ProprietesPage) {
  return (
    <PageDock id="comptes" principal="comptes" panneau={null}>
      <Comptes />
    </PageDock>
  );
}

function Comptes() {
  const { dire, vue } = useAvis('avis', true);
  const moi = useCompteOvrane((s) => s.compte);
  const [saisie, setSaisie] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [lu, setLu] = useState<Liste | null>(null);
  // Lignes d'une page pleine, données par la première
  const [parPage, setParPage] = useState(0);
  const [erreur, setErreur] = useState('');
  const [geste, setGeste] = useState<Geste | null>(null);
  // Une réponse dépassée par une recherche plus récente ne compte plus
  const derniere = useRef(0);

  // La recherche part après une courte pause dans la frappe, depuis la première page
  useEffect(() => {
    const minuteur = setTimeout(() => {
      setQ(saisie.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(minuteur);
  }, [saisie]);

  const relire = useCallback(async () => {
    const n = ++derniere.current;
    try {
      const neuf = await demander<Liste>(`/api/admin/comptes?${new URLSearchParams({ q, page: String(page) })}`);
      if (n !== derniere.current) return;
      setLu(neuf);
      if (page === 1) setParPage(neuf.comptes.length);
      setErreur('');
    } catch (e) {
      if (n === derniere.current) setErreur(message(e));
    }
  }, [q, page]);
  useEffect(() => {
    void relire();
  }, [relire]);
  // Le mot de passe et le code demandés suivent le compte de l'admin
  useEffect(() => {
    void useCompteOvrane.getState().relire();
  }, []);

  // Sans preuve récente : mot de passe et code de l'admin, puis le geste rejoué
  const { occupe, agir, modale } = useGestes(moi, dire, relire);
  const renvoyer = (c: Ligne) => agir(async () => {
    await demander(`/api/admin/comptes/${encodeURIComponent(c.id)}/verification`, {});
    return `E-mail de vérification renvoyé à ${c.email}.`;
  });
  const confirmer = () => {
    if (!geste) return;
    const { compte: c, sorte, valeur } = geste;
    const { avis } = textes(geste);
    setGeste(null);
    return agir(async (p) => {
      await demander(`/api/admin/comptes/${encodeURIComponent(c.id)}/${sorte}`, { [sorte]: valeur, ...p });
      return avis;
    });
  };

  const comptes = lu?.comptes ?? [];
  const suivante = !!lu && (page - 1) * parPage + comptes.length < lu.total;
  const montre = geste && textes(geste);

  return (
    <Fenetre id="comptes" as="main" className="tableau" aria-label="Comptes" titrePrise="Glisser pour détacher les comptes">
      <BarreOutils recherche={{ section: 'comptes', suggestions: comptes.flatMap((c) => [c.pseudo, c.email]), valeur: saisie, changer: setSaisie,
        placeholder: 'Pseudo ou adresse…', 'aria-label': 'Rechercher un compte' }}>
        {lu && <span className="total-c">{lu.total} compte{lu.total > 1 ? 's' : ''}</span>}
      </BarreOutils>
      <div className="defile">
        <table>
          <thead>
            <tr>
              <th>Pseudo</th><th>Adresse</th><th>Inscrit le</th><th>Dernière connexion</th><th>Adresse prouvée</th><th>2FA</th><th>Rôle</th><th>État</th>
              <th aria-label="Gestes" />
            </tr>
          </thead>
          <tbody>
            {comptes.map((c) => {
              const etat = ETATS[c.etat] ?? { nom: c.etat || '—', classe: '' };
              return (
                <tr key={c.id}>
                  <td title={c.pseudo}>{c.pseudo}</td>
                  <td className="d" title={c.email}>{c.email}</td>
                  <td className="d">{jour(c.creeLe)}</td>
                  <td className="d">{jourEtHeure(c.derniereConnexion)}</td>
                  <td>{c.emailVerifie ? 'Oui' : 'Non'}</td>
                  <td>{c.deuxiemeFacteur ? 'Oui' : 'Non'}</td>
                  <td>{c.role === 'admin' ? 'Admin' : 'Utilisateur'}</td>
                  <td><span className={`eo ${etat.classe}`}>{etat.nom}</span></td>
                  <td><Gestes c={c} occupe={occupe} choisir={setGeste} renvoyer={() => void renvoyer(c)} /></td>
                </tr>
              );
            })}
            {(erreur || (lu && !comptes.length)) && <tr className="vide-f"><td colSpan={9}>{erreur || 'Aucun compte.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {(page > 1 || suivante) && (
        <div className="pagination">
          <nav className="pages" aria-label="Pages">
            <button type="button" className="pl" disabled={page <= 1} aria-label="Page précédente" onClick={() => setPage(page - 1)}>‹</button>
            <span className="pl actif" aria-current="page">{page}</span>
            <button type="button" className="pl" disabled={!suivante} aria-label="Page suivante" onClick={() => setPage(page + 1)}>›</button>
          </nav>
        </div>
      )}
      {montre && (
        <Confirmer admin question={montre.question} detail={montre.detail} action={montre.action} onAnnuler={() => setGeste(null)} onConfirmer={confirmer} />
      )}
      {modale}
      {vue}
    </Fenetre>
  );
}

// Les gestes d'un compte sous ses trois points : rôle, état, vérification
function Gestes({ c, occupe, choisir, renvoyer }: { c: Ligne; occupe: boolean; choisir: (g: Geste) => void; renvoyer: () => void }) {
  const { ouvert, setOuvert, fermer, hote } = useMenu(true);
  const nom = c.pseudo || c.email;
  const geste = (f: () => void) => () => {
    fermer();
    f();
  };
  return (
    <div ref={hote} className="gestes-cp">
      <Action icone={ICONES.points} disabled={occupe} title="Gestes" aria-label={`Gestes : ${nom}`} aria-haspopup="menu" aria-expanded={ouvert}
        onClick={() => setOuvert((o) => !o)} />
      {ouvert && (
        <Menu role="menu" aria-label={`Gestes : ${nom}`} className="menu-cp" popover="manual" ref={(m) => { if (m && !m.matches(':popover-open')) m.showPopover(); }}>
          <div className="menu-liste">
            <button type="button" role="menuitem" className="menu-option" aria-haspopup="dialog"
              onClick={geste(() => choisir({ compte: c, sorte: 'role', valeur: c.role === 'admin' ? 'utilisateur' : 'admin' }))}>
              {ICONES.bouclier}<span>{c.role === 'admin' ? "Retirer l'accès admin" : "Donner l'accès admin"}</span>
            </button>
            <button type="button" role="menuitem" className="menu-option" aria-haspopup="dialog"
              onClick={geste(() => choisir({ compte: c, sorte: 'etat', valeur: c.etat === 'suspendu' ? 'actif' : 'suspendu' }))}>
              {c.etat === 'suspendu' ? ICONES.reprendre : ICONES.arreter}<span>{c.etat === 'suspendu' ? 'Réactiver' : 'Suspendre'}</span>
            </button>
            {!c.emailVerifie && (
              <button type="button" role="menuitem" className="menu-option" onClick={geste(renvoyer)}>
                {ICONES.enveloppe}<span>Renvoyer la vérification</span>
              </button>
            )}
          </div>
        </Menu>
      )}
    </div>
  );
}
