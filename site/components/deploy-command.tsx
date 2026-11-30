'use client';

import { useId, useState } from 'react';
import { CopyTextButton } from './prompt-actions';

type Labels = { copy: string; copied: string };

const codeClass = 'whitespace-pre-wrap wrap-anywhere hyphens-manual font-mono text-[13px] leading-[18px]';
const frameClass = 'relative grid h-full min-w-0 content-center rounded-lg border bg-fd-muted py-2 ps-3 pe-9';
const copyClass = 'swb-button swb-button-icon absolute top-[3px] right-[3px] size-6 text-fd-muted-foreground hover:bg-fd-background hover:text-fd-foreground';

export function DeployCommand({ children, labels }: { children: string; labels: Labels }) {
  return (
    <div className={frameClass} data-deploy-command>
      <pre className={codeClass}><code>{children}</code></pre>
      <CopyTextButton text={children} labels={labels} iconOnly className={copyClass} />
    </div>
  );
}

export function DeployCommandTabs({ tabs, labels }: { tabs: readonly { id: string; command: string }[]; labels: Labels }) {
  const [active, setActive] = useState(0);
  const id = useId();
  return (
    <div className={frameClass} data-deploy-command data-deploy-tabs>
      <div role="tablist" className="mb-1 flex gap-3 font-mono text-xs">
        {tabs.map((tab, index) => (
          <button key={tab.id} type="button" role="tab" id={`${id}-${tab.id}`} aria-selected={index === active} aria-controls={`${id}-panel`}
            className={`swb-text-link rounded-sm py-0.5 ${index === active ? 'text-fd-foreground underline underline-offset-4' : 'text-fd-muted-foreground'}`}
            onClick={() => setActive(index)}>{tab.id}</button>
        ))}
      </div>
      <div className="grid" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tabs[active].id}`}>
        {tabs.map((tab, index) => (
          <pre key={tab.id} className={`${codeClass} col-start-1 row-start-1 ${index === active ? '' : 'invisible min-[900px]:hidden'}`} aria-hidden={index !== active}><code>{tab.command}</code></pre>
        ))}
      </div>
      <CopyTextButton text={tabs[active].command} labels={labels} iconOnly className={copyClass} />
    </div>
  );
}
