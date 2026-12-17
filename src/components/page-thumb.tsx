"use client";

import { cn } from "@/lib/utils";

type Props = {
  page: number;
  src?: string;
  selected?: boolean;
  inPreview?: boolean;
  conflict?: boolean;
  disabled?: boolean;
  onPointerDown?: () => void;
  onPointerEnter?: () => void;
  className?: string;
};

export function PageThumb({
  page,
  src,
  selected,
  inPreview,
  conflict,
  disabled,
  onPointerDown,
  onPointerEnter,
  className,
}: Props) {
  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={(e) => {
        // Prevent scroll-steal on touch while dragging selection
        if (e.pointerType === "touch") e.preventDefault();
        onPointerDown?.();
      }}
      onPointerEnter={() => onPointerEnter?.()}
      className={cn(
        "group relative flex aspect-[3/4] flex-col overflow-hidden rounded-xl border bg-muted/20 text-left transition-all duration-150 touch-manipulation",
        "min-h-[4.5rem] sm:min-h-0",
        selected && "border-primary page-selected bg-primary/10",
        !selected &&
          !inPreview &&
          "border-border/60 hover:border-primary/50 hover:bg-primary/5 cursor-crosshair",
        inPreview && !conflict && "border-primary bg-primary/20 scale-[1.02] z-10",
        conflict && "border-destructive bg-destructive/15 scale-[1.02] z-10",
        disabled && "opacity-60 cursor-default",
        className
      )}
    >
      <div className="relative flex-1 w-full overflow-hidden bg-white dark:bg-zinc-900">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={`Page ${page}`}
            className="h-full w-full object-contain object-top pointer-events-none select-none"
            draggable={false}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-muted-foreground/40 text-xs">
            …
          </div>
        )}
      </div>
      <div
        className={cn(
          "absolute bottom-0 inset-x-0 flex items-center justify-center py-0.5 text-[10px] font-semibold backdrop-blur-sm",
          selected || inPreview
            ? "bg-primary/80 text-primary-foreground"
            : "bg-background/80 text-muted-foreground"
        )}
      >
        {page}
      </div>
    </button>
  );
}
