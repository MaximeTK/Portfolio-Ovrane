import type { Metadata } from 'next';
import LogicielClient from '@/features/logiciel/LogicielClient';

// Le logiciel Ovrane, servi par la réécriture du middleware : jamais indexé
export const metadata: Metadata = { robots: { index: false } };

export default function Page() {
  return <LogicielClient />;
}
