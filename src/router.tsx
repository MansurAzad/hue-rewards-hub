import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { SkeletonRows } from "@/components/QueryState";

function PendingSkeleton() {
  return (
    <div className="min-h-screen bg-ink">
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-5">
        <SkeletonRows />
      </main>
    </div>
  );
}

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        retry: 1,
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 30_000,
    defaultPendingComponent: PendingSkeleton,
    defaultPendingMs: 120,
    defaultPendingMinMs: 0,
  });

  return router;
};
