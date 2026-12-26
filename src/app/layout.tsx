import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Growth Ledger AI — Voice-First Business Agent for Indian Shops',
  description: 'Manage sales, purchases, expenses, stock, and profits with validated AI voice and text instructions.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans">{children}</body>
    </html>
  );
}
