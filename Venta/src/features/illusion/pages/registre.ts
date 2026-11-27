import type { ComponentType } from 'react';
import { SLUG_LAPIS, type ProprietesPage } from './liste';
import Accueil from './accueil';
import Offres from './offres';
import Recherche from './recherche';
import Jobboards from './jobboards';
import Documents from './documents';
import Entreprises from './entreprises';
import Mails from './mails';
import Adresses from './adresses';
import Appels from './appels';
import Lapis from './lapis';
import Statistiques from './statistiques';
import Profil from './profil';
import Reglages from './reglages';
import PageCompte from './compte';
import { PageActivite } from '../activite/Activite';

// Slug de l'adresse → export par défaut du dossier de la page
export const REGISTRE: Record<string, ComponentType<ProprietesPage>> = {
  accueil: Accueil,
  activite: PageActivite,
  offres: Offres,
  recherche: Recherche,
  jobboards: Jobboards,
  documents: Documents,
  entreprises: Entreprises,
  mails: Mails,
  adresses: Adresses,
  appels: Appels,
  [SLUG_LAPIS]: Lapis,
  statistiques: Statistiques,
  profil: Profil,
  reglages: Reglages,
  compte: PageCompte,
};
