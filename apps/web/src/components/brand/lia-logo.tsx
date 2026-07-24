import { cn } from "@/lib/utils";

type LiaLogoProps = {
  className?: string;
  compact?: boolean;
  inverse?: boolean;
  markClassName?: string;
};

export function LiaLogo({ className, compact = false, inverse = false, markClassName }: LiaLogoProps) {
  return (
    <div className={cn("flex items-center gap-3", className)} aria-label="LIA — assistente pessoal">
      <span
        className={cn(
          "relative grid size-10 shrink-0 place-items-center rounded-[11px] font-display text-[25px] font-semibold leading-none tracking-[-0.06em] shadow-sm",
          inverse ? "bg-brand-soft text-graphite" : "bg-primary text-primary-foreground",
          markClassName,
        )}
        aria-hidden="true"
      >
        L
        <span className={cn("absolute right-1.5 top-1.5 size-2.5 rounded-[3px]", inverse ? "bg-terracotta-soft" : "bg-terracotta")} />
      </span>
      {!compact ? (
        <span className="flex min-w-0 flex-col">
          <span className={cn("font-display text-2xl font-semibold leading-none tracking-[-0.04em]", inverse ? "text-cream" : "text-foreground")}>LIA</span>
          <span className={cn("mt-1 font-mono text-[8px] uppercase leading-none tracking-[0.2em]", inverse ? "text-sand-muted" : "text-muted-foreground")}>
            assistente pessoal
          </span>
        </span>
      ) : null}
    </div>
  );
}
