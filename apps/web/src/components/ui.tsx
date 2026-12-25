'use client';

import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { CheckCircle2, CircleAlert, LoaderCircle, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

// ── Button ─────────────────────────────────────────────────────
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-[10px] font-semibold transition-[background-color,border-color,color,box-shadow,transform] duration-150 outline-none cursor-pointer focus-visible:ring-[3px] focus-visible:ring-coral/30 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.985] whitespace-nowrap select-none',
  {
    variants: {
      variant: {
        primary:
          'bg-coral text-white shadow-[0_1px_2px_rgb(23_19_15/0.12),inset_0_1px_0_rgb(255_255_255/0.16)] hover:bg-coral-dark',
        dark: 'bg-ink text-cream shadow-[0_1px_2px_rgb(23_19_15/0.14)] hover:bg-ink/90',
        outline: 'border border-line-strong bg-white text-ink hover:border-ink/35 hover:bg-parchment/60',
        ghost: 'text-ink-soft hover:bg-ink/5 hover:text-ink',
        soft: 'bg-coral-soft text-coral-dark hover:bg-coral/15',
        danger: 'bg-crimson text-white hover:bg-crimson/90',
        success: 'bg-sage text-white hover:bg-sage/90',
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        md: 'h-10 px-4 text-sm',
        lg: 'h-12 px-6 text-[15px]',
        icon: 'h-9 w-9 p-0',
        'icon-sm': 'h-7 w-7 p-0',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, loading, children, disabled, ...props },
  ref,
) {
  return (
    <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} {...props}>
      {loading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}
      {children}
    </button>
  );
});

// ── Cards & section headers ────────────────────────────────────
export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('surface', className)} {...props} />;
}

export function SectionHeading({
  eyebrow,
  title,
  subtitle,
  action,
  className,
}: {
  eyebrow?: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('mb-5 flex flex-wrap items-end justify-between gap-3', className)}>
      <div>
        {eyebrow ? <p className="mb-1 text-[11px] font-bold tracking-[0.16em] text-coral uppercase">{eyebrow}</p> : null}
        <h2 className="text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-[28px]">{title}</h2>
        {subtitle ? <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-soft">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

// ── Badges ─────────────────────────────────────────────────────
const badgeVariants = cva('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap', {
  variants: {
    tone: {
      neutral: 'bg-parchment text-ink-soft',
      coral: 'bg-coral-soft text-coral-dark',
      sage: 'bg-sage-soft text-sage',
      amber: 'bg-amber-soft text-amber',
      crimson: 'bg-crimson-soft text-crimson',
      sky: 'bg-sky-soft text-sky',
      dark: 'bg-ink text-cream',
      outline: 'border border-line-strong bg-white text-ink-soft',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

// ── Veg / non-veg mark (Indian FSSAI style) ────────────────────
export function VegMark({ vegType, className }: { vegType: string; className?: string }) {
  const color = vegType === 'veg' ? 'border-sage text-sage' : vegType === 'egg' ? 'border-amber text-amber' : 'border-crimson text-crimson';
  return (
    <span
      title={vegType === 'veg' ? 'Vegetarian' : vegType === 'egg' ? 'Contains egg' : 'Non-vegetarian'}
      className={cn('inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border-[1.5px] bg-white', color, className)}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle className={cn('h-5 w-5 animate-spin text-coral', className)} />;
}

export function PageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-ink-soft">
      <Spinner className="h-7 w-7" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

export function Alert({
  tone = 'crimson',
  title,
  children,
  className,
}: {
  tone?: 'crimson' | 'amber' | 'sage' | 'sky';
  title?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  const styles = {
    crimson: 'border-crimson/25 bg-crimson-soft text-crimson',
    amber: 'border-amber/25 bg-amber-soft text-amber',
    sage: 'border-sage/25 bg-sage-soft text-sage',
    sky: 'border-sky/25 bg-sky-soft text-sky',
  }[tone];
  const Icon = tone === 'sage' ? CheckCircle2 : tone === 'sky' ? CircleAlert : tone === 'amber' ? TriangleAlert : ShieldAlert;
  return (
    <div className={cn('flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm', styles, className)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={cn('text-[13px] leading-relaxed', title ? 'mt-0.5 opacity-90' : '')}>{children}</div> : null}
      </div>
    </div>
  );
}

/** Safety pill shown on every dish: backend verdict only, never inferred client-side. */
export function SafetyPill({
  safe,
  blockedReasons,
  warnings,
  compact = false,
}: {
  safe: boolean;
  blockedReasons?: { code: string; message: string }[];
  warnings?: { code: string; message: string }[];
  compact?: boolean;
}) {
  const firstReason = blockedReasons?.[0]?.message;
  const firstWarning = warnings?.[0]?.message;
  if (safe) {
    return (
      <span
        title={firstWarning ?? 'Passed the backend diet + allergen + availability checks for your profile'}
        className="inline-flex items-center gap-1 rounded-full bg-sage-soft px-2.5 py-1 text-[11px] font-bold text-sage"
      >
        <ShieldCheck className="h-3.5 w-3.5" />
        {compact ? 'Safe' : firstWarning ? 'Safe · note' : 'Safe for you'}
      </span>
    );
  }
  return (
    <span
      title={blockedReasons?.map((r) => r.message).join(' · ') || 'Blocked by the safety engine'}
      className="inline-flex max-w-full items-center gap-1 rounded-full bg-crimson-soft px-2.5 py-1 text-[11px] font-bold text-crimson"
    >
      <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{compact ? (blockedReasons?.[0]?.code?.replace(/_/g, ' ') ?? 'Not safe') : (firstReason ?? 'Not safe for your profile')}</span>
    </span>
  );
}

export function Stat({
  label,
  value,
  hint,
  icon,
  tone = 'neutral',
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: 'neutral' | 'coral' | 'sage' | 'sky' | 'amber';
}) {
  const bg = {
    neutral: 'bg-parchment text-ink',
    coral: 'bg-coral-soft text-coral-dark',
    sage: 'bg-sage-soft text-sage',
    sky: 'bg-sky-soft text-sky',
    amber: 'bg-amber-soft text-amber',
  }[tone];
  return (
    <div className="surface flex items-start gap-3 p-4">
      {icon ? <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', bg)}>{icon}</div> : null}
      <div className="min-w-0">
        <p className="text-[11px] font-bold tracking-[0.14em] text-ink-faint uppercase">{label}</p>
        <p className="mt-0.5 truncate text-xl font-bold tracking-[-0.03em] text-ink">{value}</p>
        {hint ? <p className="mt-0.5 text-xs text-ink-soft">{hint}</p> : null}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-2xl border border-dashed border-line-strong bg-white/60 px-6 py-14 text-center', className)}>
      {icon ? <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-parchment text-ink-soft">{icon}</div> : null}
      <p className="text-base font-bold text-ink">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-sm text-ink-soft">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function Tabs({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: { value: string; label: React.ReactNode }[];
  value: string;
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <div className={cn('inline-flex rounded-xl border border-line bg-parchment/70 p-1', className)}>
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          onClick={() => onChange(t.value)}
          className={cn(
            'cursor-pointer rounded-lg px-3.5 py-1.5 text-sm font-semibold transition',
            value === t.value ? 'bg-white text-ink shadow-sm ring-1 ring-line' : 'text-ink-soft hover:text-ink',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
