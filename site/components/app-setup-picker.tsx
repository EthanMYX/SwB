import type { Locale } from '@/lib/i18n';
import { appChoices } from '@/lib/app-groups';
import { readPrompt } from '@/lib/prompts';
import { setupPickerCopy } from '@/lib/setup-picker-copy';
import { AppSetupPickerControls } from './app-setup-picker-controls';

export function AppSetupPicker({ lang }: { lang: Locale }) {
  const sources = Object.fromEntries(['deploy', ...new Set(appChoices.map(({ prompt }) => prompt))]
    .map((name) => [name, readPrompt(name)]));
  return <AppSetupPickerControls lang={lang} sources={sources} labels={setupPickerCopy[lang]} />;
}
