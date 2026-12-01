'use client';

import { SidebarProvider, useSidebar } from 'fumadocs-ui/layouts/notebook/slots/sidebar';
import { createContext, type ReactNode } from 'react';

export const DocsDrawerContext = createContext<{ open: boolean; close: () => void } | null>(null);

function DrawerBridge({ children }: { children: ReactNode }) {
  const { open, setOpen, mode } = useSidebar();
  return <DocsDrawerContext value={{ open: open && mode === 'drawer', close: () => setOpen(false) }}>{children}</DocsDrawerContext>;
}

export function DocsDrawer({ children }: { children: ReactNode }) {
  return <SidebarProvider><DrawerBridge>{children}</DrawerBridge></SidebarProvider>;
}

export function DocsDrawerPassthrough({ children }: { children?: ReactNode }) {
  return children;
}
