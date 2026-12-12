export function SkeletonCard() {
  return (
    <div className="min-w-[260px] max-w-[300px] shrink-0 animate-pulse rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:min-w-[280px]">
      <div className="aspect-[4/3] w-full rounded-xl bg-slate-200" />
      <div className="mt-3 space-y-2 px-1">
        <div className="h-4 w-3/4 rounded bg-slate-200" />
        <div className="h-3 w-1/2 rounded bg-slate-200" />
        <div className="h-3 w-2/3 rounded bg-slate-200" />
      </div>
    </div>
  );
}

export function SkeletonRow({ label = 'Loading upcoming events...' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="space-y-4">
      <p className="text-sm font-medium text-[#718096]">{label}</p>
      <div className="flex gap-5 overflow-hidden">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    </div>
  );
}
