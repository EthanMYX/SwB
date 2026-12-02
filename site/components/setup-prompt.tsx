import { readPrompt } from '@/lib/prompts';
import { SetupPromptContent } from './prompt-actions';

const labels = {
  en: { copy: 'Copy prompt', copyShort: 'Copy', copied: 'Copied', open: 'Open in {app}' },
  'zh-Hans': { copy: '复制提示词', copyShort: '复制', copied: '已复制', open: '在 {app} 中打开' },
  'zh-Hant': { copy: '複製提示詞', copyShort: '複製', copied: '已複製', open: '在 {app} 中開啟' },
  es: { copy: 'Copiar prompt', copyShort: 'Copiar', copied: 'Copiado', open: 'Abrir en {app}' },
  fr: { copy: 'Copier le prompt', copyShort: 'Copier', copied: 'Copié', open: 'Ouvrir dans {app}' },
  de: { copy: 'Prompt kopieren', copyShort: 'Kopieren', copied: 'Kopiert', open: 'In {app} öffnen' },
  ko: { copy: '프롬프트 복사', copyShort: '복사', copied: '복사했습니다', open: '{app}에서 열기' },
  ja: { copy: 'プロンプトをコピー', copyShort: 'コピー', copied: 'コピーしました', open: '{app} で開く' },
};

export function SetupPrompt({ name, lang = 'en', frozen = false }: { name: string; lang?: keyof typeof labels; frozen?: boolean }) {
  const text = readPrompt(name, frozen);
  return (
    <figure className="swb-prompt not-prose my-6 overflow-hidden rounded-lg border bg-fd-card">
      <SetupPromptContent text={text} labels={labels[lang]} targets={name === 'muse' ? [] : ['claude', 'chatgpt']}
        withAgents={name === 'deploy'} />
    </figure>
  );
}
