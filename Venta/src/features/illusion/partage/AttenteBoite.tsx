'use client';

import './demande-code.css';
import { useCallback, useState } from 'react';
import { appeler } from '../api';
import { useSondage } from '../activite/sondage';
import { Confirmer } from '../dock/Panneau';
import { Action } from '../elements/Action';
import { message } from '../elements/format';
import { lireBoite, useBoite } from '../pages/mails/panneaux';

// Ce que /mails/envois?actifs=1 rend de chaque envoi en cours
type Actif = { id: string; etat: string };

// Ce que la fenêtre d'Ovrane attend de la personne, par état de l'envoi
const ATTENTES: Record<string, string> = {
  connexion: "Connecte-toi à ta boîte dans la fenêtre d'Ovrane",
  verification: "Vérification à faire dans la fenêtre d'Ovrane",
  compte: "La fenêtre d'Ovrane montre une autre boîte",
};

// Bandeau de toutes les pages : un envoi attend la personne dans sa boîte
export function AttenteBoite() {
  const [envois, setEnvois] = useState<Actif[]>([]);
  const [erreur, setErreur] = useState('');
  const [occupe, setOccupe] = useState(false);
  const [question, setQuestion] = useState(false);
  const lire = useCallback(async () => {
    try {
      setEnvois((await appeler<{ envois?: Actif[] }>('/mails/envois?actifs=1', { signal: null })).envois ?? []);
    } catch {
      // Une panne passagère ne montre rien : la lecture suivante la rattrape
    }
  }, []);
  // Sans boîte d'envoi ni envoi en cours, rien à attendre : rien ne se relit
  const boite = useBoite(false);
  useSondage(lireBoite, 5000, boite === null);
  useSondage(lire, 5000, !!boite?.adresse || envois.length > 0);

  const envoi = envois.find((e) => ATTENTES[e.etat]);
  // Un autre envoi en attente repart sans l'erreur ni la question d'avant
  const [vu, setVu] = useState(envoi?.id);
  if (vu !== envoi?.id) {
    setVu(envoi?.id);
    setErreur('');
    setQuestion(false);
  }
  if (!envoi) return null;
  // Reprendre pendant l'attente « compte » : c'est bien la boîte de la personne
  const agir = async (quoi: 'reprendre' | 'annuler') => {
    if (occupe) return;
    setOccupe(true);
    try {
      await appeler(`/mails/envois/${encodeURIComponent(envoi.id)}/${quoi}`, { methode: 'POST' });
      setErreur('');
      await lire();
    } catch (e) {
      setErreur(message(e));
    } finally {
      setOccupe(false);
    }
  };
  return (
    <section className="demande-code" aria-label="Boîte mail en attente">
      <p className="texte-f">{ATTENTES[envoi.etat]}</p>
      <div className="actions">
        {envoi.etat === 'compte' && <Action plein disabled={occupe} onClick={() => setQuestion(true)}>C&apos;est ma boîte</Action>}
        <Action disabled={occupe} onClick={() => void agir('annuler')}>Annuler</Action>
      </div>
      {erreur && <p className="aide-champ erreur" role="alert">{erreur}</p>}
      {question && envoi.etat === 'compte' && (
        <Confirmer question={`La fenêtre d'Ovrane montre-t-elle ${boite?.adresse || 'ta boîte'} ?`} detail="Le mail partira de la boîte qu'elle montre."
          action="C'est ma boîte" occupe={occupe} onAnnuler={() => setQuestion(false)}
          onConfirmer={() => {
            setQuestion(false);
            void agir('reprendre');
          }} />
      )}
    </section>
  );
}
