'use client';

import React from 'react';
import { Badge as ShadcnBadge } from '@/components/ui/badge';
import { Button as ShadcnButton } from '@/components/ui/button';
import { Card as ShadcnCard } from '@/components/ui/card';
import { Input as ShadcnInput } from '@/components/ui/input';
import { Label as ShadcnLabel } from '@/components/ui/label';
import { Textarea as ShadcnTextarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

export { cn };

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
}) {
  const mappedVariant =
    variant === 'primary'
      ? 'default'
      : variant === 'danger'
        ? 'destructive'
        : variant;
  const mappedSize = size === 'md' ? 'default' : size;
  return (
    <ShadcnButton
      variant={mappedVariant}
      size={mappedSize}
      className={className}
      {...props}
    />
  );
}

export function Card({
  className,
  ...props
}: React.ComponentProps<typeof ShadcnCard>) {
  return <ShadcnCard className={cn('block p-5', className)} {...props} />;
}

export function Badge({
  className,
  tone = 'neutral',
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  tone?: 'neutral' | 'emerald' | 'violet' | 'amber' | 'rose';
}) {
  const toneClasses = {
    neutral: 'border-border bg-secondary text-secondary-foreground',
    emerald: 'border-neutral-500/40 bg-neutral-100/10 text-neutral-100',
    violet: 'border-border bg-muted text-muted-foreground',
    amber: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
    rose: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  };
  return (
    <ShadcnBadge
      variant="outline"
      className={cn(toneClasses[tone], className)}
      {...props}
    />
  );
}

export function Input({
  className,
  ...props
}: React.ComponentProps<typeof ShadcnInput>) {
  return <ShadcnInput className={className} {...props} />;
}

export function Textarea({
  className,
  ...props
}: React.ComponentProps<typeof ShadcnTextarea>) {
  return <ShadcnTextarea className={className} {...props} />;
}

export function Label({
  className,
  ...props
}: React.ComponentProps<typeof ShadcnLabel>) {
  return <ShadcnLabel className={cn('mb-1.5', className)} {...props} />;
}
