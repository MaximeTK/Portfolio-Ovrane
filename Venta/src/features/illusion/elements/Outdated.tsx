import { quand } from './format';

// Absente de sa plateforme d'après la Veille : l'offre reste, étiquetée
export function Outdated({ fermee }: { fermee?: string | null }) {
  return fermee ? <span className="auto" title={`Absente de sa plateforme depuis le ${quand(fermee)}`}>outdated</span> : null;
}
