import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Header, Footer } from "@/components/Header";
import { ErrorRetry, SkeletonRows } from "@/components/QueryState";
import { getNotifications, markNotificationsRead } from "@/lib/account.functions";
import { dateTimeBn } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/notifications")({
  head: () => ({
    meta: [
      { title: "নোটিফিকেশন — Cartiva Mart" },
      { name: "description", content: "অর্ডার, ওয়ালেট ও উত্তোলন সংক্রান্ত সব আপডেট এক জায়গায় দেখুন।" },
      { property: "og:title", content: "নোটিফিকেশন — Cartiva Mart" },
      { property: "og:description", content: "অর্ডার ও ওয়ালেটের সব আপডেট দেখুন।" },
    ],
  }),
  component: NotificationsPage,
});

function NotificationsPage() {
  const fetchAll = useServerFn(getNotifications);
  const markRead = useServerFn(markNotificationsRead);
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["notifications"], queryFn: () => fetchAll(), staleTime: 30_000 });

  const unread = (data ?? []).filter((n) => !n.read_at).length;

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-display text-2xl uppercase text-foreground sm:text-3xl">
            নোটিফিকেশন <span className="text-brand">/</span>
          </h1>
          {unread > 0 && (
            <button
              onClick={async () => {
                await markRead({ data: {} });
                await qc.invalidateQueries({ queryKey: ["notifications"] });
              }}
              className="min-h-11 border border-line px-3 py-1.5 font-display text-xs uppercase text-muted-foreground hover:text-foreground"
            >
              সব পড়া হয়েছে ({unread})
            </button>
          )}
        </div>

        {isError ? (
          <ErrorRetry onRetry={() => void refetch()} />
        ) : isLoading ? (
          <SkeletonRows rows={3} />
        ) : (data ?? []).length === 0 ? (
          <div className="panel-card p-6 sm:p-10 text-center text-muted-foreground">কোনো নোটিফিকেশন নেই।</div>
        ) : (
          <div className="space-y-2.5">
            {(data ?? []).map((n) => (
              <div key={n.id} className={`panel-card min-w-0 p-4 ${n.read_at ? "" : "bg-brand/5"}`}>
                <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-display text-foreground">{n.title}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{n.body}</p>
                    {n.link && /^\/[a-z]/.test(n.link) && (
                      <a href={n.link} className="mt-1 inline-flex min-h-11 items-center text-sm text-brand underline">বিস্তারিত দেখুন →</a>
                    )}
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {dateTimeBn(n.created_at)}
                  </span>
                </div>
                {!n.read_at && (
                  <button
                    onClick={async () => {
                      await markRead({ data: { id: n.id } });
                      await qc.invalidateQueries({ queryKey: ["notifications"] });
                    }}
                    className="mt-2 min-h-11 text-xs text-brand"
                  >
                    পড়া হয়েছে
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
