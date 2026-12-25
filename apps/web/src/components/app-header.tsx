'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu as MenuIcon,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  UserRound,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { useCart } from '@/components/cart-provider';
import { CartPanel } from '@/components/cart-panel';
import { Badge, Button } from '@/components/ui';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/dashboard', label: 'Discover', icon: UtensilsCrossed },
  { href: '/genie', label: 'Genie', icon: Sparkles },
  { href: '/orders', label: 'Orders', icon: ClipboardList },
  { href: '/profile', label: 'Profile', icon: UserRound },
];

export function AppHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { token, me, logout } = useAuth();
  const { cart, openPanel } = useCart();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const itemCount = cart?.itemCount ?? 0;

  React.useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-line bg-cream/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href={token ? '/dashboard' : '/'} className="group flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-coral text-white shadow-[0_1px_2px_rgb(23_19_15/0.16)] transition group-hover:bg-coral-dark">
              <UtensilsCrossed className="h-4.5 w-4.5" />
            </span>
            <span className="flex flex-col leading-none">
              <span className="text-[19px] font-bold tracking-[-0.02em] text-ink lowercase">twiggy</span>
              <span className="mt-0.5 text-[8.5px] font-bold tracking-[0.2em] text-coral uppercase">Powered by Genie AI</span>
            </span>
          </Link>

          {token ? (
            <nav className="hidden items-center gap-1 md:flex">
              {NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition',
                    isActive(item.href) ? 'bg-ink text-cream' : 'text-ink-soft hover:bg-parchment hover:text-ink',
                  )}
                >
                  <item.icon className="h-4 w-4" />
                  {item.label}
                </Link>
              ))}
              {me?.role === 'ADMIN' ? (
                <Link
                  href="/admin"
                  className={cn(
                    'flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition',
                    isActive('/admin') ? 'bg-ink text-cream' : 'text-ink-soft hover:bg-parchment hover:text-ink',
                  )}
                >
                  <LayoutDashboard className="h-4 w-4" />
                  Admin
                </Link>
              ) : null}
            </nav>
          ) : (
            <nav className="hidden items-center gap-6 text-sm font-medium text-ink-soft md:flex">
              <a href="/#how" className="transition hover:text-ink">
                How it works
              </a>
              <a href="/#safety" className="transition hover:text-ink">
                Safety
              </a>
              <a href="/#mcp" className="transition hover:text-ink">
                MCP &amp; Agent
              </a>
            </nav>
          )}

          <div className="flex items-center gap-2">
            {token ? (
              <>
                <button
                  type="button"
                  onClick={openPanel}
                  className="relative flex h-10 w-10 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-white text-ink transition hover:border-coral hover:text-coral"
                  aria-label="Open cart"
                >
                  <ShoppingBag className="h-4.5 w-4.5" />
                  {itemCount > 0 ? (
                    <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-coral px-1 text-[10px] font-bold text-white">
                      {itemCount}
                    </span>
                  ) : null}
                </button>
                <div className="hidden items-center gap-2 sm:flex">
                  <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-ink text-xs font-bold text-cream" title={me?.email ?? ''}>
                    {(me?.name ?? 'U').slice(0, 1).toUpperCase()}
                  </div>
                  <div className="hidden leading-tight lg:block">
                    <p className="max-w-[120px] truncate text-xs font-bold text-ink">{me?.name ?? 'Account'}</p>
                    <p className="text-[10px] text-ink-soft">{me?.role === 'ADMIN' ? 'Admin' : 'Customer'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    router.push('/');
                  }}
                  className="hidden h-10 w-10 cursor-pointer items-center justify-center rounded-[10px] text-ink-soft transition hover:bg-crimson-soft hover:text-crimson sm:flex"
                  aria-label="Log out"
                  title="Log out"
                >
                  <LogOut className="h-4.5 w-4.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setMobileOpen((v) => !v)}
                  className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-white text-ink md:hidden"
                  aria-label="Toggle menu"
                >
                  {mobileOpen ? <X className="h-5 w-5" /> : <MenuIcon className="h-5 w-5" />}
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link href="/auth">
                  <Button variant="ghost" size="sm">
                    Log in
                  </Button>
                </Link>
                <Link href="/auth?mode=signup">
                  <Button size="sm">Get started</Button>
                </Link>
              </div>
            )}
          </div>
        </div>

        {token && mobileOpen ? (
          <div className="animate-fade-up border-t border-line bg-cream px-4 py-3 md:hidden">
            <div className="grid gap-1">
              {NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold',
                    isActive(item.href) ? 'bg-ink text-cream' : 'text-ink-soft hover:bg-parchment',
                  )}
                >
                  <item.icon className="h-4 w-4" />
                  {item.label}
                </Link>
              ))}
              {me?.role === 'ADMIN' ? (
                <Link
                  href="/admin"
                  className={cn(
                    'flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold',
                    isActive('/admin') ? 'bg-ink text-cream' : 'text-ink-soft hover:bg-parchment',
                  )}
                >
                  <LayoutDashboard className="h-4 w-4" /> Admin
                </Link>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  logout();
                  router.push('/');
                }}
                className="mt-1 flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-crimson hover:bg-crimson-soft"
              >
                <LogOut className="h-4 w-4" /> Log out
              </button>
            </div>
          </div>
        ) : null}
      </header>
      <CartPanel />
    </>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-20 border-t border-line bg-parchment/50">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-6 py-8 text-xs text-ink-soft sm:flex-row">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-coral text-white">
            <UtensilsCrossed className="h-3.5 w-3.5" />
          </span>
          <span className="font-bold text-ink">twiggy</span>
          <span>· Powered by Genie AI</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5 text-sage" /> Backend-enforced safety
          </span>
          <Badge tone="outline">No live payments — pay on delivery</Badge>
        </div>
      </div>
    </footer>
  );
}
