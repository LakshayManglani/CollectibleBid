'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { Navbar } from '@/components/Navbar';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isStudio = pathname.startsWith('/studio');

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />
      {isStudio ? (
        <main className="w-full">{children}</main>
      ) : (
        <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
      )}
    </div>
  );
}
