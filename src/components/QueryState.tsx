// Shared loading skeleton + error/retry block so no page sits on an
// endless "লোড হচ্ছে..." when a query fails.
export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="লোড হচ্ছে">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="panel-card animate-pulse p-5">
          <div className="h-4 w-1/3 bg-line/60" />
          <div className="mt-3 h-4 w-2/3 bg-line/40" />
          <div className="mt-2 h-4 w-1/2 bg-line/40" />
        </div>
      ))}
    </div>
  );
}

export function ErrorRetry({ onRetry, message }: { onRetry: () => void; message?: string }) {
  return (
    <div className="panel-card p-10 text-center">
      <p className="text-foreground">{message ?? "তথ্য লোড করা যায়নি।"}</p>
      <p className="mt-1 text-sm text-muted-foreground">ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।</p>
      <button
        onClick={onRetry}
        className="clip-diag mt-4 min-h-11 bg-brand px-6 py-2.5 font-display font-bold text-primary-foreground"
      >
        আবার চেষ্টা করুন
      </button>
    </div>
  );
}
