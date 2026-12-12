'use client';

import React, { useMemo, useState } from 'react';
import { Check, ChevronsUpDown, Image as ImageIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export interface SearchSelectOption {
  value: string;
  title: string;
  subtitle?: string;
  imageUrl?: string | null;
  showThumbnail?: boolean;
  badge?: string;
  badgeVariant?: 'default' | 'secondary' | 'destructive' | 'outline';
  badgeTone?: 'neutral' | 'emerald' | 'violet' | 'amber' | 'rose';
  keywords?: string;
}

export function filterSearchOptions(
  options: ReadonlyArray<SearchSelectOption>,
  query: string,
): SearchSelectOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...options];
  return options.filter((opt) => {
    const haystack = [opt.title, opt.subtitle, opt.keywords, opt.badge, opt.value]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}

function OptionThumb({
  imageUrl,
  title,
  size = 'md',
}: {
  imageUrl?: string | null;
  title: string;
  size?: 'sm' | 'md';
}) {
  const dim = size === 'sm' ? 'h-7 w-7 rounded-md' : 'h-10 w-10 rounded-lg';
  if (imageUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={imageUrl}
        alt={title}
        className={cn(
          dim,
          'shrink-0 border border-border bg-background object-cover',
        )}
      />
    );
  }
  return (
    <div
      className={cn(
        dim,
        'flex shrink-0 items-center justify-center border border-border bg-muted text-muted-foreground',
      )}
    >
      <ImageIcon className="h-4 w-4" />
    </div>
  );
}

function badgeClassForTone(tone?: SearchSelectOption['badgeTone']) {
  if (tone === 'amber') {
    return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
  }
  if (tone === 'rose') {
    return 'border-rose-500/40 bg-rose-500/15 text-rose-300';
  }
  if (tone === 'emerald') {
    return 'border-neutral-500/40 bg-neutral-100/10 text-neutral-100';
  }
  return '';
}

export function SearchSelect({
  options,
  value,
  onChange,
  placeholder = 'Select an option...',
  searchPlaceholder = 'Search by title, ID, or address...',
  emptyMessage = 'No matching options found.',
  disabled = false,
  className,
}: {
  options: ReadonlyArray<SearchSelectOption>;
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);

  const selected = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            'h-auto min-h-10 w-full justify-between px-3 py-2 text-left font-normal',
            className,
          )}
        >
          {selected ? (
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              {selected.showThumbnail || selected.imageUrl ? (
                <OptionThumb
                  imageUrl={selected.imageUrl}
                  title={selected.title}
                  size="sm"
                />
              ) : null}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium text-foreground">
                    {selected.title}
                  </span>
                  {selected.badge ? (
                    <Badge
                      variant={selected.badgeVariant ?? 'outline'}
                      className={cn(
                        'shrink-0',
                        badgeClassForTone(selected.badgeTone),
                      )}
                    >
                      {selected.badge}
                    </Badge>
                  ) : null}
                </div>
                {selected.subtitle ? (
                  <p className="truncate text-[11px] text-muted-foreground">
                    {selected.subtitle}
                  </p>
                ) : null}
              </div>
            </div>
          ) : (
            <span className="truncate text-muted-foreground">{placeholder}</span>
          )}
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) min-w-[280px] p-0"
      >
        <Command>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList>
            <CommandEmpty>{emptyMessage}</CommandEmpty>
            <CommandGroup>
              {options.map((opt) => {
                const isSelected = opt.value === value;
                const searchValue = [
                  opt.title,
                  opt.subtitle,
                  opt.keywords,
                  opt.badge,
                  opt.value,
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <CommandItem
                    key={opt.value}
                    value={searchValue}
                    onSelect={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className="flex items-center gap-3 py-2"
                  >
                    {opt.showThumbnail || opt.imageUrl ? (
                      <OptionThumb imageUrl={opt.imageUrl} title={opt.title} />
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-medium text-foreground">
                          {opt.title}
                        </span>
                        {opt.badge ? (
                          <Badge
                            variant={opt.badgeVariant ?? 'outline'}
                            className={cn(
                              'shrink-0',
                              badgeClassForTone(opt.badgeTone),
                            )}
                          >
                            {opt.badge}
                          </Badge>
                        ) : null}
                      </div>
                      {opt.subtitle ? (
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {opt.subtitle}
                        </p>
                      ) : null}
                    </div>
                    <Check
                      className={cn(
                        'h-4 w-4 shrink-0',
                        isSelected ? 'opacity-100' : 'opacity-0',
                      )}
                    />
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
