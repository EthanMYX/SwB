'use client';

import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { openUrl, type Target } from '@/lib/setup';
import { agentsQuery, deployPromptFor } from '@/lib/setup-links';
import { personalizeSwb } from '@/lib/urls';
import { MarkTile } from './mark-tile';
import { useSwbAddress } from './swb-address-provider';

const targetNames: Record<Target, string> = { claude: 'Claude', chatgpt: 'ChatGPT', grok: 'Grok' };
type CopyLabels = { copy: string; copied: string };
type Labels = CopyLabels & { open: string; copyShort: string };

function CompactLabel({ short, full }: { short: string; full: string }) {
  return (
    <>
      <span className="min-[480px]:hidden">{short}</span>
      <span className="max-[479px]:hidden">{full}</span>
    </>
  );
}

export function CopyTextButton({ text, labels, className, iconOnly = false, shortLabel, disabled }: {
  text: string | (() => string | Promise<string>); labels: CopyLabels; className: string; iconOnly?: boolean; shortLabel?: string; disabled?: boolean;
}) {
  const named = iconOnly || shortLabel !== undefined;
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return (
    <>
      <button type="button" className={className} disabled={disabled} aria-label={named ? labels.copy : undefined}
        title={named ? labels.copy : undefined} onClick={async () => {
        const content = typeof text === 'string' ? text : text();
        try {
          if (typeof content === 'string') await navigator.clipboard.writeText(content);
          else await navigator.clipboard.write([new ClipboardItem({ 'text/plain': content })]);
        } catch {
          return;
        }
        setCopied(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1800);
      }}>
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {!iconOnly && (shortLabel === undefined ? labels.copy : <CompactLabel short={shortLabel} full={labels.copy} />)}
      </button>
      <span className="sr-only" role="status">{copied ? labels.copied : ''}</span>
    </>
  );
}

export function PromptActions({ text, labels, targets }: { text: string; labels: Labels; targets: readonly Target[] }) {
  const link = 'swb-button swb-button-compact hover:bg-fd-muted max-[479px]:justify-center max-[479px]:px-1.5';
  return (
    <div className="swb-action-row px-2 py-1.5 max-[479px]:grid max-[479px]:auto-cols-fr max-[479px]:grid-flow-col max-[479px]:gap-3 max-[359px]:gap-1" data-prompt-actions>
      <CopyTextButton text={text} labels={labels} shortLabel={labels.copyShort} className={link} />
      {targets.map((target) => {
        const name = labels.open.replace('{app}', targetNames[target]);
        return (
          <a key={target} className={link} href={openUrl[target](text)} target="_blank" rel="noreferrer" aria-label={name} title={name}>
            <MarkTile kind={target} className="size-[18px]!" />
            <CompactLabel short={targetNames[target]} full={name} />
          </a>
        );
      })}
    </div>
  );
}

export function SetupPromptContent({ text, labels, targets, withAgents = false }: {
  text: string; labels: Labels; targets: readonly Target[]; withAgents?: boolean;
}) {
  const { address } = useSwbAddress();
  const [agents, setAgents] = useState<string[]>([]);
  useEffect(() => {
    if (withAgents) setAgents(agentsQuery(window.location.search));
  }, [withAgents]);
  const prompt = personalizeSwb(deployPromptFor(text, agents), address);
  return (
    <>
      <PromptActions text={prompt} labels={labels} targets={targets} />
      <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap wrap-anywhere border-t px-4 py-3.5 font-mono text-[13px] leading-relaxed">{prompt}</pre>
    </>
  );
}
