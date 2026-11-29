import promptBundle from '../.generated/prompts.json';

const prompts: Record<string, string> = promptBundle.prompts;
const frozenPrompts: Record<string, string> = promptBundle.frozenPrompts;
export const wakePrompt: string = promptBundle.wakePrompt;

export function promptFiles() {
  return Object.keys(prompts).sort();
}

export function readPromptSource(name: string, frozen = false) {
  const source = frozen ? frozenPrompts : prompts;
  const file = `${name}.md`;
  if (!Object.hasOwn(source, file)) throw new Error(`Unknown prompt: ${name}`);
  return source[file];
}

export function readPrompt(name: string, frozen = false) {
  return readPromptSource(name, frozen).trim();
}
