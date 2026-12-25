'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Clock,
  Database,
  FlaskConical,
  IndianRupee,
  LoaderCircle,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Store,
  Users,
  UtensilsCrossed,
  XCircle,
} from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { Alert, Badge, Button, Card, PageLoader, SectionHeading, Stat, Tabs } from '@/components/ui';
import { apiFetch } from '@/lib/api';
import { errorMessage, formatTime, inr, timeAgo } from '@/lib/types';
import { cn } from '@/lib/utils';

interface AdminStats {
  users: { total: number; eval: number; regular: number };
  restaurants: { total: number; open: number; closed: number };
  dishes: { total: number };
  orders: {
    total: number;
    active: number;
    byStatus: Record<string, number>;
    labels: Record<string, string>;
    revenue: number;
    revenueFormatted: string;
    avgOrderValue: number;
  };
  conversations: { total: number };
  evaluation: {
    runId: string;
    provider: string;
    model: string;
    startedAt: string;
    scenarioCount: number;
    successCount: number;
    metrics: Record<string, unknown>;
  } | null;
  simulator: {
    enabled: boolean;
    running: boolean;
    tickMs: number;
    speedup: number;
    ticks: number;
    lastTickAt: string | null;
    lastError: string | null;
  };
  generatedAt: string;
}

interface AdminOrder {
  id: string;
  orderNumber: string;
  status: string;
  statusLabel: string;
  userId: string;
  user: { id: string; email: string; name: string; isEval: boolean };
  restaurantId: string;
  restaurantName: string;
  restaurantCity: string;
  itemCount: number;
  itemsPreview: string[];
  total: number;
  etaMinutes: number;
  placedAt: string;
  estimatedDeliveryAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
}

interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: 'CUSTOMER' | 'ADMIN';
  isEval: boolean;
  createdAt: string;
  diet: string | null;
  allergens: string[];
  city: string | null;
  budget: number | null;
  orderCount: number;
  conversationCount: number;
}

interface AdminRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  dishCount: number;
  orderCount: number;
  vegDishCount: number;
  jainDishCount: number;
}

interface EvalMetrics {
  taskSuccessRatePct?: number;
  officialCount?: number;
  officialSuccessRatePct?: number;
  syntheticCount?: number;
  syntheticSuccessRatePct?: number;
  violations?: { total: number; byType: Record<string, number>; scenariosWithAny: number };
  incorrectSelections?: { total: number; scenarios: number; note?: string };
  avgToolCalls?: number;
  avgLatencyMs?: number;
  p95LatencyMs?: number;
  estimatedCost?: { usd: number; note?: string };
  providerNote?: string;
}

interface EvalRun {
  id: string;
  provider: string;
  model: string;
  startedAt: string;
  finishedAt: string | null;
  scenarioCount: number;
  officialCount: number;
  syntheticCount: number;
  successCount: number;
  metrics: EvalMetrics;
  reportPath: string | null;
}

interface EvalResult {
  id: string;
  scenarioId: string;
  source: string;
  text: string;
  expected: Record<string, unknown>;
  actual: Record<string, unknown>;
  success: boolean;
  violations: string[];
  toolCalls: number;
  latencyMs: number;
  failureReason: string | null;
}

interface EvalResponse {
  runs: EvalRun[];
  selected: {
    id: string;
    provider: string;
    model: string;
    startedAt: string;
    metrics: EvalMetrics;
    results: EvalResult[];
  } | null;
}

type TabKey = 'overview' | 'orders' | 'users' | 'restaurants' | 'evaluation';

const STATUS_TONE: Record<string, 'sky' | 'sage' | 'amber' | 'coral' | 'crimson' | 'neutral'> = {
  PLACED: 'amber',
  ACCEPTED: 'sky',
  PREPARING: 'coral',
  OUT_FOR_DELIVERY: 'sky',
  DELIVERED: 'sage',
  CANCELLED: 'crimson',
};

export default function AdminPage() {
  const router = useRouter();
  const { token, me, ready } = useAuth();
  const isAdmin = me?.role === 'ADMIN';

  const [tab, setTab] = React.useState<TabKey>('overview');
  const [stats, setStats] = React.useState<AdminStats | null>(null);
  const [orders, setOrders] = React.useState<AdminOrder[]>([]);
  const [orderStatus, setOrderStatus] = React.useState('');
  const [users, setUsers] = React.useState<AdminUser[]>([]);
  const [restaurants, setRestaurants] = React.useState<AdminRestaurant[]>([]);
  const [restQuery, setRestQuery] = React.useState('');
  const [evaluation, setEvaluation] = React.useState<EvalResponse | null>(null);
  const [runId, setRunId] = React.useState<string>('');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [togglingId, setTogglingId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (ready && !token) router.replace('/auth');
  }, [ready, token, router]);

  const loadAll = React.useCallback(async () => {
    if (!token || !isAdmin) return;
    setError(null);
    try {
      const [s, o, u, r, e] = await Promise.all([
        apiFetch<AdminStats>('/api/admin/stats', { token }),
        apiFetch<{ orders: AdminOrder[] }>(`/api/admin/orders?limit=100${orderStatus ? `&status=${orderStatus}` : ''}`, { token }),
        apiFetch<{ users: AdminUser[] }>('/api/admin/users?limit=100', { token }),
        apiFetch<{ total: number; items: AdminRestaurant[] }>('/api/admin/restaurants', { token }),
        apiFetch<EvalResponse>(`/api/admin/evaluation${runId ? `?runId=${encodeURIComponent(runId)}` : ''}`, { token }),
      ]);
      setStats(s);
      setOrders(o.orders ?? []);
      setUsers(u.users ?? []);
      setRestaurants(r.items ?? []);
      setEvaluation(e);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [token, isAdmin, orderStatus, runId]);

  React.useEffect(() => {
    if (!token || !isAdmin) return;
    setLoading(true);
    void loadAll();
  }, [token, isAdmin, loadAll]);

  const loadOrders = React.useCallback(async () => {
    if (!token || !isAdmin) return;
    try {
      const o = await apiFetch<{ orders: AdminOrder[] }>(
        `/api/admin/orders?limit=100${orderStatus ? `&status=${orderStatus}` : ''}`,
        { token },
      );
      setOrders(o.orders ?? []);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [token, isAdmin, orderStatus]);

  React.useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const toggleOpen = async (r: AdminRestaurant) => {
    if (!token) return;
    setError(null);
    setTogglingId(r.id);
    try {
      const res = await apiFetch<{ restaurant: { id: string; name: string; isOpen: boolean } }>(
        `/api/admin/restaurants/${encodeURIComponent(r.id)}`,
        { method: 'PATCH', token, body: { isOpen: !r.isOpen } },
      );
      setRestaurants((prev) => prev.map((x) => (x.id === r.id ? { ...x, isOpen: res.restaurant.isOpen } : x)));
      void loadAll();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setTogglingId(null);
    }
  };

  if (!ready || (token && !me)) return <PageLoader label="Checking admin access…" />;
  if (!token) return null;

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <Card className="p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-crimson-soft text-crimson">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-2xl font-bold text-ink">Admins only</h1>
          <p className="mt-2 text-sm text-ink-soft">
            You&apos;re signed in as <strong className="text-ink">{me?.email}</strong> with the CUSTOMER role. The admin console is
            protected by the backend (<code className="font-mono text-xs">requireAdmin</code>) — this page is just the UI.
          </p>
          <Button className="mt-5" onClick={() => router.push('/dashboard')}>
            Back to discover
          </Button>
          <p className="mt-4 text-[11px] text-ink-faint">
            Admin credentials are seeded during DB setup — see README for the admin email env vars.
          </p>
        </Card>
      </div>
    );
  }

  const filteredRestaurants = restaurants.filter((r) => {
    const q = restQuery.trim().toLowerCase();
    if (!q) return true;
    return r.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q) || r.city.toLowerCase().includes(q) || r.cuisine.toLowerCase().includes(q);
  });

  const evalMetrics = evaluation?.selected?.metrics;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold tracking-[0.2em] text-coral uppercase">Admin</p>
          <h1 className="mt-1 text-3xl font-bold tracking-[-0.03em] text-ink">Operations console</h1>
          <p className="mt-1 text-sm text-ink-soft">
            Live platform stats, orders, users, restaurant availability and evaluation runs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {stats ? (
            <Badge tone={stats.simulator.running ? 'sage' : 'neutral'}>
              <Activity className="h-3 w-3" /> Simulator {stats.simulator.running ? `running · ${stats.simulator.ticks} ticks` : stats.simulator.enabled ? 'enabled (idle)' : 'disabled'}
            </Badge>
          ) : null}
          <Button variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading}>
            {loading ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Refresh
          </Button>
        </div>
      </div>

      {error ? (
        <Alert tone="crimson" title="Admin request failed" className="mt-4">
          {error}
        </Alert>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Tabs
          value={tab}
          onChange={(v) => setTab(v as TabKey)}
          tabs={[
            { value: 'overview', label: 'Overview' },
            { value: 'orders', label: `Orders${stats ? ` · ${stats.orders.total}` : ''}` },
            { value: 'users', label: `Users${stats ? ` · ${stats.users.total}` : ''}` },
            { value: 'restaurants', label: `Restaurants${stats ? ` · ${stats.restaurants.total}` : ''}` },
            { value: 'evaluation', label: 'Evaluation' },
          ]}
        />
        {stats ? <span className="text-[11px] text-ink-faint">Stats generated {formatTime(stats.generatedAt)}</span> : null}
      </div>

      {loading && !stats ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="surface h-24 animate-pulse bg-white/70" />
          ))}
        </div>
      ) : null}

      {/* ── OVERVIEW ─────────────────────────────────────────── */}
      {tab === 'overview' && stats ? (
        <div className="mt-6 space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Users"
              value={stats.users.total}
              hint={`${stats.users.regular} registered · ${stats.users.eval} eval`}
              tone="coral"
              icon={<Users className="h-5 w-5" />}
            />
            <Stat
              label="Restaurants"
              value={`${stats.restaurants.open} open`}
              hint={`${stats.restaurants.total} total · ${stats.restaurants.closed} closed`}
              tone="sage"
              icon={<Store className="h-5 w-5" />}
            />
            <Stat
              label="Dishes"
              value={stats.dishes.total}
              hint="Real dataset rows with structured allergen metadata"
              tone="amber"
              icon={<UtensilsCrossed className="h-5 w-5" />}
            />
            <Stat
              label="Orders"
              value={stats.orders.total}
              hint={`${stats.orders.active} active right now`}
              tone="sky"
              icon={<Database className="h-5 w-5" />}
            />
            <Stat
              label="Revenue (non-cancelled)"
              value={stats.orders.revenueFormatted}
              hint={`Avg order ${inr(stats.orders.avgOrderValue)}`}
              tone="sage"
              icon={<IndianRupee className="h-5 w-5" />}
            />
            <Stat
              label="Conversations"
              value={stats.conversations.total}
              hint="Genie chat sessions"
              tone="coral"
              icon={<MessageSquare className="h-5 w-5" />}
            />
            <Stat
              label="Latest evaluation"
              value={stats.evaluation ? `${stats.evaluation.successCount}/${stats.evaluation.scenarioCount}` : '—'}
              hint={
                stats.evaluation
                  ? `${stats.evaluation.provider} · ${stats.evaluation.model} · ${timeAgo(stats.evaluation.startedAt)}`
                  : 'No evaluation run yet'
              }
              tone="amber"
              icon={<FlaskConical className="h-5 w-5" />}
            />
            <Stat
              label="Order simulator"
              value={stats.simulator.running ? 'Running' : stats.simulator.enabled ? 'Enabled' : 'Disabled'}
              hint={`${stats.simulator.ticks} ticks · tick ${stats.simulator.tickMs}ms · ${stats.simulator.speedup}× speedup`}
              tone="sky"
              icon={<Activity className="h-5 w-5" />}
            />
          </div>

          {stats.simulator.lastError ? (
            <Alert tone="amber" title="Simulator last error">
              {stats.simulator.lastError}
            </Alert>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <h2 className="text-base font-bold text-ink">Orders by status</h2>
              <div className="mt-3 space-y-2">
                {Object.entries(stats.orders.labels).map(([status, label]) => {
                  const count = stats.orders.byStatus[status] ?? 0;
                  const pct = stats.orders.total > 0 ? Math.round((count / stats.orders.total) * 100) : 0;
                  return (
                    <div key={status}>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-ink">{label}</span>
                        <span className="text-ink-soft">
                          {count} · {pct}%
                        </span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-parchment">
                        <div
                          className={cn(
                            'h-full rounded-full',
                            status === 'CANCELLED' ? 'bg-crimson' : status === 'DELIVERED' ? 'bg-sage' : 'bg-coral',
                          )}
                          style={{ width: `${Math.max(pct, count > 0 ? 3 : 0)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card className="p-5">
              <h2 className="text-base font-bold text-ink">System health</h2>
              <ul className="mt-3 space-y-2.5 text-sm">
                <li className="flex items-center gap-2 text-ink-soft">
                  <ShieldCheck className="h-4 w-4 text-sage" /> Backend safety engine: enforced on every menu, cart and order path.
                </li>
                <li className="flex items-center gap-2 text-ink-soft">
                  <CheckCircle2 className="h-4 w-4 text-sage" /> Confirmation IDs: single-use, user + cart bound, ~5 min TTL.
                </li>
                <li className="flex items-center gap-2 text-ink-soft">
                  <CheckCircle2 className="h-4 w-4 text-sage" /> Order simulator {stats.simulator.enabled ? 'is enabled via SIM_ENABLED.' : 'is disabled (SIM_ENABLED=false in .env).'}
                </li>
                <li className="flex items-center gap-2 text-ink-soft">
                  <FlaskConical className="h-4 w-4 text-amber" /> Evaluation report is written to{' '}
                  <code className="font-mono text-xs">reports/evaluation-latest.json</code>.
                </li>
              </ul>
              <Button variant="outline" size="sm" className="mt-4" onClick={() => setTab('evaluation')}>
                <BarChart3 className="h-3.5 w-3.5" /> Open evaluation results
              </Button>
            </Card>
          </div>
        </div>
      ) : null}

      {/* ── ORDERS ───────────────────────────────────────────── */}
      {tab === 'orders' ? (
        <div className="mt-6">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-ink-soft">Status</span>
            <select className="field h-9 w-auto py-1 text-xs" value={orderStatus} onChange={(e) => setOrderStatus(e.target.value)} aria-label="Filter orders by status">
              <option value="">All statuses</option>
              {Object.entries(stats?.orders.labels ?? {
                PLACED: 'Placed',
                ACCEPTED: 'Accepted',
                PREPARING: 'Preparing',
                OUT_FOR_DELIVERY: 'Out for delivery',
                DELIVERED: 'Delivered',
                CANCELLED: 'Cancelled',
              }).map(([status, label]) => (
                <option key={status} value={status}>
                  {label}
                </option>
              ))}
            </select>
            <span className="text-xs text-ink-faint">{orders.length} order{orders.length === 1 ? '' : 's'}</span>
          </div>
          <Card className="overflow-hidden p-0">
            <div className="scroll-thin overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-cream text-[11px] font-bold tracking-wider text-ink-faint uppercase">
                  <tr>
                    <th className="px-4 py-3">Order</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Restaurant</th>
                    <th className="px-4 py-3">Items</th>
                    <th className="px-4 py-3">Total</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Placed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {orders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-ink-soft">
                        No orders match this filter yet.
                      </td>
                    </tr>
                  ) : (
                    orders.map((o) => (
                      <tr key={o.id} className="align-top hover:bg-cream/50">
                        <td className="px-4 py-3 font-mono font-semibold whitespace-nowrap text-ink">{o.orderNumber}</td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-ink">{o.user.name}</p>
                          <p className="text-[11px] text-ink-faint">{o.user.email}</p>
                          {o.user.isEval ? <Badge tone="sky" className="mt-1">eval</Badge> : null}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-ink">{o.restaurantName}</p>
                          <p className="text-[11px] text-ink-faint">{o.restaurantCity}</p>
                        </td>
                        <td className="max-w-[220px] px-4 py-3 text-ink-soft">
                          <p>
                            {o.itemCount} item{o.itemCount === 1 ? '' : 's'}
                          </p>
                          {o.itemsPreview.length > 0 ? <p className="mt-0.5 truncate text-[11px] text-ink-faint">{o.itemsPreview.join(', ')}</p> : null}
                        </td>
                        <td className="px-4 py-3 font-semibold whitespace-nowrap text-ink">{inr(o.total)}</td>
                        <td className="px-4 py-3">
                          <Badge tone={STATUS_TONE[o.status] ?? 'neutral'}>{o.statusLabel}</Badge>
                          {o.cancelReason ? <p className="mt-1 max-w-[160px] text-[11px] text-crimson">{o.cancelReason}</p> : null}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-ink-soft">
                          <p>{timeAgo(o.placedAt)}</p>
                          <p className="text-[11px] text-ink-faint">
                            <Clock className="mr-0.5 inline h-3 w-3" /> {o.etaMinutes} min ETA
                          </p>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}

      {/* ── USERS ────────────────────────────────────────────── */}
      {tab === 'users' ? (
        <div className="mt-6">
          <Card className="overflow-hidden p-0">
            <div className="scroll-thin overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-cream text-[11px] font-bold tracking-wider text-ink-faint uppercase">
                  <tr>
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Diet</th>
                    <th className="px-4 py-3">Allergens</th>
                    <th className="px-4 py-3">City</th>
                    <th className="px-4 py-3">Budget</th>
                    <th className="px-4 py-3">Orders</th>
                    <th className="px-4 py-3">Chats</th>
                    <th className="px-4 py-3">Joined</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {users.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-10 text-center text-ink-soft">
                        No users yet.
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => (
                      <tr key={u.id} className="align-top hover:bg-cream/50">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-ink">{u.name}</p>
                          <p className="text-[11px] text-ink-faint">{u.email}</p>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col items-start gap-1">
                            <Badge tone={u.role === 'ADMIN' ? 'dark' : 'neutral'}>{u.role}</Badge>
                            {u.isEval ? <Badge tone="sky">eval</Badge> : null}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-ink-soft">{u.diet ?? '—'}</td>
                        <td className="max-w-[180px] px-4 py-3">
                          {u.allergens.length === 0 ? (
                            <span className="text-ink-faint">none</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {u.allergens.map((a) => (
                                <Badge key={a} tone="crimson">
                                  {a}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-ink-soft">{u.city ?? '—'}</td>
                        <td className="px-4 py-3 whitespace-nowrap text-ink-soft">{u.budget != null ? inr(u.budget) : '—'}</td>
                        <td className="px-4 py-3 font-semibold text-ink">{u.orderCount}</td>
                        <td className="px-4 py-3 text-ink-soft">{u.conversationCount}</td>
                        <td className="px-4 py-3 whitespace-nowrap text-ink-soft">{timeAgo(u.createdAt)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}

      {/* ── RESTAURANTS ──────────────────────────────────────── */}
      {tab === 'restaurants' ? (
        <div className="mt-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-faint" />
              <input
                className="field h-9 py-1.5 pl-9 text-xs"
                placeholder="Search by name, id, city, cuisine"
                value={restQuery}
                onChange={(e) => setRestQuery(e.target.value)}
              />
            </div>
            <span className="text-xs text-ink-faint">
              {filteredRestaurants.length} of {restaurants.length} restaurants · closing a restaurant immediately blocks new orders
            </span>
          </div>
          <Card className="overflow-hidden p-0">
            <div className="scroll-thin overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-cream text-[11px] font-bold tracking-wider text-ink-faint uppercase">
                  <tr>
                    <th className="px-4 py-3">ID</th>
                    <th className="px-4 py-3">Restaurant</th>
                    <th className="px-4 py-3">City</th>
                    <th className="px-4 py-3">Cuisine</th>
                    <th className="px-4 py-3">Rating</th>
                    <th className="px-4 py-3">Hours</th>
                    <th className="px-4 py-3">Dishes</th>
                    <th className="px-4 py-3">Orders</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredRestaurants.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-10 text-center text-ink-soft">
                        No restaurants match that search.
                      </td>
                    </tr>
                  ) : (
                    filteredRestaurants.map((r) => (
                      <tr key={r.id} className="align-top hover:bg-cream/50">
                        <td className="px-4 py-3 font-mono text-[11px] text-ink-faint">{r.id}</td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-ink">{r.name}</p>
                          <p className="max-w-[240px] truncate text-[11px] text-ink-faint" title={r.description}>
                            {r.description}
                          </p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-ink-soft">{r.city}</td>
                        <td className="px-4 py-3 whitespace-nowrap text-ink-soft">{r.cuisine}</td>
                        <td className="px-4 py-3 text-ink-soft">{r.rating.toFixed(1)}★</td>
                        <td className="px-4 py-3 whitespace-nowrap text-ink-soft">{r.openHours}</td>
                        <td className="px-4 py-3 whitespace-nowrap text-ink-soft">
                          {r.dishCount} <span className="text-ink-faint">({r.vegDishCount} veg · {r.jainDishCount} Jain)</span>
                        </td>
                        <td className="px-4 py-3 font-semibold text-ink">{r.orderCount}</td>
                        <td className="px-4 py-3">
                          <Badge tone={r.isOpen ? 'sage' : 'crimson'}>{r.isOpen ? 'Open' : 'Closed'}</Badge>
                        </td>
                        <td className="px-4 py-3">
                          <Button
                            size="sm"
                            variant={r.isOpen ? 'outline' : 'dark'}
                            className={r.isOpen ? 'text-crimson hover:border-crimson/40' : ''}
                            loading={togglingId === r.id}
                            disabled={togglingId !== null}
                            onClick={() => void toggleOpen(r)}
                          >
                            {togglingId === r.id ? null : r.isOpen ? <XCircle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                            {r.isOpen ? 'Close' : 'Open'}
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}

      {/* ── EVALUATION ───────────────────────────────────────── */}
      {tab === 'evaluation' ? (
        <div className="mt-6 space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold text-ink-soft">Run</span>
            <select
              className="field h-9 w-auto max-w-full py-1 text-xs"
              value={runId || evaluation?.selected?.id || ''}
              onChange={(e) => {
                setRunId(e.target.value);
                setLoading(true);
              }}
              aria-label="Select evaluation run"
            >
              {(evaluation?.runs ?? []).length === 0 ? <option value="">No runs</option> : null}
              {(evaluation?.runs ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {new Date(r.startedAt).toLocaleString('en-IN')} · {r.provider}/{r.model} · {r.successCount}/{r.scenarioCount}
                </option>
              ))}
            </select>
          </div>

          {!evaluation?.selected ? (
            <Alert tone="amber">
              No evaluation runs recorded yet. Run <code className="font-mono">npm run eval</code> to generate a reproducible report
              against the official dataset intents.
            </Alert>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Stat
                  label="Task success"
                  value={`${evalMetrics?.taskSuccessRatePct ?? '—'}%`}
                  hint={`${evaluation.selected.metrics.officialCount ?? '—'} official · ${evaluation.selected.metrics.syntheticCount ?? '—'} synthetic`}
                  tone="sage"
                  icon={<CheckCircle2 className="h-5 w-5" />}
                />
                <Stat
                  label="Hard violations"
                  value={evalMetrics?.violations?.total ?? 0}
                  hint={`allergen ${evalMetrics?.violations?.byType?.allergen ?? 0} · diet ${evalMetrics?.violations?.byType?.diet ?? 0} · budget ${evalMetrics?.violations?.byType?.budget ?? 0}`}
                  tone={(evalMetrics?.violations?.total ?? 0) === 0 ? 'sage' : 'coral'}
                  icon={(evalMetrics?.violations?.total ?? 0) === 0 ? <ShieldCheck className="h-5 w-5" /> : <ShieldAlert className="h-5 w-5" />}
                />
                <Stat
                  label="Avg tool calls / scenario"
                  value={evalMetrics?.avgToolCalls ?? '—'}
                  hint={`avg ${evalMetrics?.avgLatencyMs ?? '—'} ms · p95 ${evalMetrics?.p95LatencyMs ?? '—'} ms`}
                  tone="sky"
                  icon={<Activity className="h-5 w-5" />}
                />
                <Stat
                  label="Estimated cost"
                  value={`$${evalMetrics?.estimatedCost?.usd ?? 0}`}
                  hint={evalMetrics?.estimatedCost?.note ?? 'local deterministic planner'}
                  tone="amber"
                  icon={<IndianRupee className="h-5 w-5" />}
                />
              </div>

              <Card className="p-4">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-ink-soft">
                  <span>
                    <strong className="text-ink">Provider:</strong> {evaluation.selected.provider} · {evaluation.selected.model}
                  </span>
                  <span>
                    <strong className="text-ink">Started:</strong> {new Date(evaluation.selected.startedAt).toLocaleString('en-IN')}
                  </span>
                  <span>
                    <strong className="text-ink">Disclosed request mismatches:</strong>{' '}
                    {evalMetrics?.incorrectSelections?.total ?? 0} scenario{evalMetrics?.incorrectSelections?.total === 1 ? '' : 's'}
                    {evalMetrics?.incorrectSelections?.total ? ' — best-effort fallback where the dataset had no exact match' : ''}
                  </span>
                </div>
                {evalMetrics?.providerNote ? <p className="mt-2 text-[11px] text-ink-faint">{evalMetrics.providerNote}</p> : null}
              </Card>

              <section>
                <SectionHeading
                  eyebrow="Scenarios"
                  title={`${evaluation.selected.results.length} evaluated intents`}
                  subtitle="Synthetic scenarios are labelled; official intents come from the provided dataset. Results are stored verbatim from the evaluation run."
                />
                <Card className="overflow-hidden p-0">
                  <div className="scroll-thin overflow-x-auto">
                    <table className="min-w-full text-left text-xs">
                      <thead className="bg-cream text-[11px] font-bold tracking-wider text-ink-faint uppercase">
                        <tr>
                          <th className="px-4 py-3">Scenario</th>
                          <th className="px-4 py-3">Source</th>
                          <th className="px-4 py-3">Utterance</th>
                          <th className="px-4 py-3">Result</th>
                          <th className="px-4 py-3">Violations</th>
                          <th className="px-4 py-3">Tools</th>
                          <th className="px-4 py-3">Latency</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {evaluation.selected.results.map((r) => (
                          <tr key={r.id} className="align-top hover:bg-cream/50">
                            <td className="px-4 py-3 font-mono text-[11px] whitespace-nowrap text-ink-faint">{r.scenarioId}</td>
                            <td className="px-4 py-3">
                              <Badge tone={r.source === 'synthetic' ? 'amber' : 'sky'}>{r.source === 'synthetic' ? 'synthetic' : 'official'}</Badge>
                            </td>
                            <td className="max-w-[300px] px-4 py-3 text-ink">{r.text}</td>
                            <td className="px-4 py-3">
                              {r.success ? (
                                <Badge tone="sage">
                                  <CheckCircle2 className="h-3 w-3" /> Pass
                                </Badge>
                              ) : (
                                <div>
                                  <Badge tone="crimson">
                                    <XCircle className="h-3 w-3" /> Fail
                                  </Badge>
                                  {r.failureReason ? <p className="mt-1 max-w-[200px] text-[11px] text-crimson">{r.failureReason}</p> : null}
                                </div>
                              )}
                            </td>
                            <td className="max-w-[200px] px-4 py-3">
                              {r.violations.length === 0 ? (
                                <span className="text-ink-faint">none</span>
                              ) : (
                                <ul className="space-y-0.5 text-crimson">
                                  {r.violations.map((v, i) => (
                                    <li key={i}>• {v}</li>
                                  ))}
                                </ul>
                              )}
                            </td>
                            <td className="px-4 py-3 text-ink-soft">{r.toolCalls}</td>
                            <td className="px-4 py-3 whitespace-nowrap text-ink-soft">{r.latencyMs} ms</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </section>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
