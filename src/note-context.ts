import { isAbsolute, relative, resolve, sep } from 'path';
import type { OpenInTerminalSettings } from './settings';

export const resolveNoteDisplayPath = (
  vaultPath: string,
  launchDir: string,
  notePath: string
): string => {
  const absoluteNote = resolve(vaultPath, notePath);
  const rel = relative(resolve(launchDir), absoluteNote);
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    return absoluteNote;
  }
  return rel.split(sep).join('/');
};

export const buildNotePrompt = (
  settings: OpenInTerminalSettings,
  noteDisplayPath?: string
): string | undefined => {
  if (!settings.enableNoteContext || !noteDisplayPath) return undefined;
  return `${settings.promptPrefix}${noteDisplayPath}${settings.promptSuffix}`;
};

export const promptArguments = (tool: string, prompt?: string): string[] => {
  if (tool === 'rovo') return prompt === undefined ? ['run'] : ['run', '--', prompt];
  if (prompt === undefined) return [];
  if (tool === 'gemini') return [`--prompt-interactive=${prompt}`];
  if (tool === 'copilot') return [`--interactive=${prompt}`];
  if (tool === 'opencode') return [`--prompt=${prompt}`];
  // End option parsing so user-entered prefixes cannot become CLI flags.
  return ['--', prompt];
};
