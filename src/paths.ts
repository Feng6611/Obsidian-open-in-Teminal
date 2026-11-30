import { statSync } from 'fs';
import { isAbsolute, join, relative, resolve, sep } from 'path';
import type { StartFolderMode } from './settings';

export type LaunchPathResult = {
  path: string;
  warning?: string;
};

const defaultIsDirectory = (targetPath: string): boolean => {
  try {
    return statSync(targetPath).isDirectory();
  } catch {
    return false;
  }
};

/** Resolve the working directory for a terminal or CLI launch. */
export const resolveLaunchPath = (
  vaultPath: string,
  startFolder: StartFolderMode,
  noteFolderPath: string | null | undefined,
  customFolder: string,
  homeDir: string,
  isDirectory: (targetPath: string) => boolean = defaultIsDirectory
): LaunchPathResult => {
  const vaultRoot = resolve(vaultPath);
  if (startFolder === 'vault') {
    return { path: vaultRoot };
  }
  if (startFolder === 'note') {
    if (!noteFolderPath) {
      return { path: vaultRoot };
    }
    const candidate = resolve(vaultRoot, noteFolderPath);
    const rel = relative(vaultRoot, candidate);
    if (!rel || rel === '') {
      return { path: vaultRoot };
    }
    if ((rel === '..' || rel.startsWith(`..${sep}`)) || isAbsolute(rel)) {
      return { path: vaultRoot };
    }
    return { path: candidate };
  }
  const trimmed = customFolder.trim();
  if (!trimmed) {
    return {
      path: vaultRoot,
      warning: 'Custom start folder is not set; opened the vault root.'
    };
  }
  let expanded = trimmed;
  if (trimmed === '~' || trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    if (!homeDir) {
      return {
        path: vaultRoot,
        warning: `Custom start folder not found: ${trimmed}. Opened the vault root.`
      };
    }
    expanded = trimmed === '~' ? homeDir : join(homeDir, trimmed.slice(2));
  }
  const candidate = isAbsolute(expanded) ? resolve(expanded) : resolve(vaultRoot, expanded);
  if (!isDirectory(candidate)) {
    return {
      path: vaultRoot,
      warning: `Custom start folder not found: ${candidate}. Opened the vault root.`
    };
  }
  return { path: candidate };
};
