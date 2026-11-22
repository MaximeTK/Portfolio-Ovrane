import type { Metadata } from 'next';
import LogicielClient from '@/features/logiciel/LogicielClient';

// Le logiciel Ovrane, servi par la réécriture du middleware : jamais indexé
export const metadata: Metadata = { robots: { index: false } };

// Même HTML pour toutes les adresses, pré-rendu au build
export function generateStaticParams() {
  return [{ slug: [] }];
}

export default function Page() {
  return <LogicielClient />;
}
