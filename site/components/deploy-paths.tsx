import type { ReactNode } from 'react';

export function DeployPaths({ children }: { children: ReactNode }) {
  return (
    <div className="@container">
      <div data-deploy-paths className="grid gap-x-8 @xl:grid-cols-2 [&>div]:min-w-0 sm:[&_.grid]:grid-cols-3 @xl:[&_.grid]:grid-cols-1">{children}</div>
    </div>
  );
}
