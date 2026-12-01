'use client';

import { CodeBlock, Pre } from 'fumadocs-ui/components/codeblock';
import FumadocsLink from 'fumadocs-core/link';
import { Children, cloneElement, Fragment, isValidElement, type ComponentProps, type ReactNode } from 'react';
import type { Locale } from '@/lib/i18n';
import { codeText } from '@/lib/mdx-text';
import { personalizeSwb, swbExampleParts } from '@/lib/urls';
import styles from './page-actions.module.css';
import { CopyTextButton } from './prompt-actions';
import { useSwbAddress } from './swb-address-provider';

function Fill({ text, children }: { text: string; children?: ReactNode }) {
  return <span className="swb-fill" data-swb-fill>{children ?? text}</span>;
}

function addressSegments(text: string): ReactNode {
  const parts: string[] = [];
  let start = 0;
  for (let index = 0; index < text.length - 1; index++) {
    const char = text[index];
    if (char !== '.' && char !== '/') continue;
    if (char === '/' && (text[index + 1] === '/' || text.slice(index - 2, index) === ':/')) continue;
    parts.push(text.slice(start, index + 1));
    start = index + 1;
  }
  parts.push(text.slice(start));
  return parts.map((part, index) => (
    <Fragment key={index}>{index > 0 && <wbr />}<span className="swb-address-part">{part}</span></Fragment>
  ));
}

function fillExamples(text: string): ReactNode {
  return swbExampleParts(text).map((part, index) => typeof part === 'string' ? part : <Fill key={index} text={part.example} />);
}

function personalizeCode(node: ReactNode, address: string | null): ReactNode {
  return Children.map(node, (child) => {
    if (typeof child === 'string') return address ? personalizeSwb(child, address) : fillExamples(child);
    if (!isValidElement<{ children?: ReactNode }>(child) || !child.props.children) return child;
    return cloneElement(child, undefined, personalizeCode(child.props.children, address));
  });
}

export function PersonalizedCodeBlock({ children, ...props }: ComponentProps<typeof CodeBlock>) {
  const { address } = useSwbAddress();
  let content = personalizeCode(children, address);
  if (address) {
    const plain = personalizeSwb(codeText(children), address);
    if (plain !== codeText(content)) content = <code>{plain}</code>;
  }
  return <CodeBlock {...props} className="swb-address-block"><Pre>{content}</Pre></CodeBlock>;
}

function InlineText({ text, address }: { text: string; address: string | null }) {
  return (
    <span className="swb-inline-address">
      {address ? addressSegments(personalizeSwb(text, address)) : swbExampleParts(text).map((part, index) => typeof part === 'string'
        ? <Fragment key={index}>{addressSegments(part)}</Fragment>
        : <Fill key={index} text={part.example}>{addressSegments(part.example)}</Fill>)}
    </span>
  );
}

export function PersonalizedInlineCode({ children, ...props }: ComponentProps<'code'> & { children: string }) {
  const { address } = useSwbAddress();
  return <code {...props}><InlineText text={children} address={address} /></code>;
}

export function PersonalizedLink({ href, children, ...props }: ComponentProps<typeof FumadocsLink>) {
  const { address } = useSwbAddress();
  return (
    <FumadocsLink href={href && personalizeSwb(href, address)} {...props}>
      {children === href && typeof children === 'string' ? <InlineText text={children} address={address} /> : children}
    </FumadocsLink>
  );
}

const markdownLabels = {
  en: { copy: 'Copy Markdown', copied: 'Copied Markdown' },
  'zh-Hans': { copy: '复制 Markdown', copied: '已复制 Markdown' },
  'zh-Hant': { copy: '複製 Markdown', copied: '已複製 Markdown' },
  es: { copy: 'Copiar Markdown', copied: 'Markdown copiado' },
  fr: { copy: 'Copier le Markdown', copied: 'Markdown copié' },
  de: { copy: 'Markdown kopieren', copied: 'Markdown kopiert' },
  ko: { copy: 'Markdown 복사', copied: 'Markdown을 복사했습니다' },
  ja: { copy: 'Markdown をコピー', copied: 'Markdown をコピーしました' },
};

export function PersonalizedMarkdownCopy({ lang, markdownUrl }: { lang: Locale; markdownUrl: string }) {
  const { address } = useSwbAddress();
  return <CopyTextButton labels={markdownLabels[lang as keyof typeof markdownLabels] ?? markdownLabels.en} className={styles.button}
    text={async () => {
      const response = await fetch(markdownUrl);
      if (!response.ok) throw new Error(`Failed to fetch ${markdownUrl}`);
      return personalizeSwb(await response.text(), address);
    }} />;
}
