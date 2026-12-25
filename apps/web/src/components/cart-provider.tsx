'use client';

import * as React from 'react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/auth-provider';
import type { CartView } from '@/lib/types';

interface AddOptions {
  quantity?: number;
  mode?: 'add' | 'set';
  clearCart?: boolean;
  quiet?: boolean;
}

interface CartContextValue {
  cart: CartView | null;
  loading: boolean;
  mutating: boolean;
  panelOpen: boolean;
  openPanel: () => void;
  closePanel: () => void;
  refresh: () => Promise<CartView | null>;
  addItem: (dishId: string, opts?: AddOptions) => Promise<CartView>;
  updateItem: (dishId: string, quantity: number) => Promise<CartView>;
  removeItem: (dishId: string) => Promise<CartView>;
  clear: () => Promise<CartView>;
  setCart: (cart: CartView | null) => void;
}

const CartContext = React.createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { token, ready } = useAuth();
  const [cart, setCart] = React.useState<CartView | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [mutating, setMutating] = React.useState(false);
  const [panelOpen, setPanelOpen] = React.useState(false);

  const refresh = React.useCallback(async (): Promise<CartView | null> => {
    if (!token) {
      setCart(null);
      return null;
    }
    setLoading(true);
    try {
      const data = await apiFetch<CartView>('/api/cart', { token });
      setCart(data);
      return data;
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  }, [token]);

  React.useEffect(() => {
    if (!ready) return;
    if (!token) {
      setCart(null);
      return;
    }
    void refresh();
  }, [ready, token, refresh]);

  const addItem = React.useCallback(
    async (dishId: string, opts: AddOptions = {}): Promise<CartView> => {
      if (!token) throw new Error('Please sign in to add items to your cart.');
      setMutating(true);
      try {
        const res = await apiFetch<{ cart: CartView }>('/api/cart/items', {
          method: 'POST',
          token,
          body: {
            dishId,
            quantity: opts.quantity ?? 1,
            ...(opts.mode ? { mode: opts.mode } : {}),
            ...(opts.clearCart ? { clearCart: true } : {}),
          },
        });
        setCart(res.cart);
        if (!opts.quiet) setPanelOpen(true);
        return res.cart;
      } finally {
        setMutating(false);
      }
    },
    [token],
  );

  const updateItem = React.useCallback(
    async (dishId: string, quantity: number): Promise<CartView> => {
      if (!token) throw new Error('Please sign in first.');
      setMutating(true);
      try {
        const res = await apiFetch<{ cart: CartView }>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
          method: 'PATCH',
          token,
          body: { quantity },
        });
        setCart(res.cart);
        return res.cart;
      } finally {
        setMutating(false);
      }
    },
    [token],
  );

  const removeItem = React.useCallback(
    async (dishId: string): Promise<CartView> => {
      if (!token) throw new Error('Please sign in first.');
      setMutating(true);
      try {
        const res = await apiFetch<{ cart: CartView }>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
          method: 'DELETE',
          token,
        });
        setCart(res.cart);
        return res.cart;
      } finally {
        setMutating(false);
      }
    },
    [token],
  );

  const clear = React.useCallback(async (): Promise<CartView> => {
    if (!token) throw new Error('Please sign in first.');
    setMutating(true);
    try {
      const res = await apiFetch<{ cart: CartView }>('/api/cart', { method: 'DELETE', token });
      setCart(res.cart);
      return res.cart;
    } finally {
      setMutating(false);
    }
  }, [token]);

  const value = React.useMemo<CartContextValue>(
    () => ({
      cart,
      loading,
      mutating,
      panelOpen,
      openPanel: () => setPanelOpen(true),
      closePanel: () => setPanelOpen(false),
      refresh,
      addItem,
      updateItem,
      removeItem,
      clear,
      setCart,
    }),
    [cart, loading, mutating, panelOpen, refresh, addItem, updateItem, removeItem, clear],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = React.useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside <CartProvider>');
  return ctx;
}
