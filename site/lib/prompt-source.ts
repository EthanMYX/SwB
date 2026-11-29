import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const docs = join(process.cwd(), '..', 'docs');
const directory = join(docs, 'prompts');
const frozenDirectory = join(docs, 'versions', '1.1', 'prompts');

export function promptSourceFiles(frozen = false) {
  return readdirSync(frozen ? frozenDirectory : directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name)
    .sort();
}

export function readPromptFile(file: string, frozen = false) {
  return readFileSync(join(frozen ? frozenDirectory : directory, file), 'utf8');
}
