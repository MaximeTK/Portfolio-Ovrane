// Page qui attend une connexion, reprise une fois connecté : 5 minutes au plus
export const PAGE_LOGICIEL = '/auth/logiciel';
const CLE = 'ovrane_retour';
const DUREE = 5 * 60 * 1000;

export function garderRetour(chemin: string) {
  try {
    sessionStorage.setItem(CLE, JSON.stringify({ chemin, le: Date.now() }));
  } catch {
    // Stockage refusé : la connexion faite, la personne reste sur le site
  }
}

// Lue une seule fois ; seule la page d'Ovrane.exe peut être reprise
export function reprendreRetour(): string | null {
  try {
    const lu = JSON.parse(sessionStorage.getItem(CLE) ?? 'null') as { chemin?: unknown; le?: number } | null;
    sessionStorage.removeItem(CLE);
    const { chemin, le = 0 } = lu ?? {};
    return typeof chemin === 'string' && chemin.startsWith(`${PAGE_LOGICIEL}?`) && Date.now() - le < DUREE ? chemin : null;
  } catch {
    return null;
  }
}
