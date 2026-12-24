import { Platform } from 'obsidian';

type DesktopPlatform = 'win' | 'macos' | 'linux';

export type PerPlatformString = {
  win?: string;
  macos?: string;
  linux?: string;
};

export type StartFolderMode = 'vault' | 'note' | 'custom';

export interface OpenInTerminalSettings {
  terminalApp: PerPlatformString;
  startFolder: StartFolderMode;
  customStartFolder: PerPlatformString;
  enableNoteContext: boolean;
  promptPrefix: string;
  promptSuffix: string;
  reuseExistingMacApp: boolean;
  enableClaude: boolean;
  enableCodex: boolean;
  enableCopilot: boolean;
  enableCursor: boolean;
  enableGemini: boolean;
  enableOpencode: boolean;
  enableRovo: boolean;
  enableWslOnWindows: boolean;
  enableGitCommitPush: boolean;
  enableGitPull: boolean;
  defaultCommitMessage: string;
}


const hasControlCharacters = (value: string): boolean => {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) {
      return true;
    }
  }
  return false;
};

/** Reject empty names and control characters (including newlines); allow custom paths. */
export const isValidTerminalExecutable = (value: string): boolean => {
  const trimmed = value.trim();
  return Boolean(trimmed) && !hasControlCharacters(trimmed);
};

const sanitizeCustomStartFolder = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed || hasControlCharacters(trimmed)) {
    return '';
  }
  return trimmed;
};

export const defaultTerminalApp = (): string => {
  if (!Platform.isDesktopApp) {
    return '';
  }
  if (Platform.isMacOS) {
    return 'Terminal';
  }
  if (Platform.isWin) {
    return 'cmd.exe';
  }
  if (Platform.isLinux) {
    return 'x-terminal-emulator';
  }
  return '';
};

const getCurrentDesktopPlatform = (): DesktopPlatform | null => {
  if (!Platform.isDesktopApp) {
    return null;
  }
  if (Platform.isMacOS) {
    return 'macos';
  }
  if (Platform.isWin) {
    return 'win';
  }
  if (Platform.isLinux) {
    return 'linux';
  }
  return null;
};

const buildDefaultTerminalAppSetting = (): PerPlatformString => {
  const platform = getCurrentDesktopPlatform();
  const app = defaultTerminalApp();
  if (!platform) {
    return {};
  }
  return { [platform]: app };
};

export const DEFAULT_SETTINGS: OpenInTerminalSettings = {
  terminalApp: buildDefaultTerminalAppSetting(),
  startFolder: 'vault',
  customStartFolder: {},
  enableNoteContext: false,
  promptPrefix: 'Read ',
  promptSuffix: '. If there are todos, propose a plan to handle them one at a time.',
  reuseExistingMacApp: true,
  enableClaude: false,
  enableCodex: false,
  enableCopilot: false,
  enableCursor: false,
  enableGemini: false,
  enableOpencode: false,
  enableRovo: false,
  enableWslOnWindows: false,
  enableGitCommitPush: false,
  enableGitPull: false,
  defaultCommitMessage: 'update'
};

type UnknownRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === 'object' && value !== null;

const normalizeTerminalAppSetting = (
  value: unknown,
  fallback: PerPlatformString
): PerPlatformString => {
  const platform = getCurrentDesktopPlatform();
  if (typeof value === 'string') {
    if (!platform) {
      return { ...fallback };
    }
    const trimmed = value.trim();
    return { [platform]: isValidTerminalExecutable(trimmed) ? trimmed : '' };
  }

  if (isRecord(value)) {
    const next: PerPlatformString = {};
    if (typeof value.win === 'string') {
      const trimmed = value.win.trim();
      next.win = isValidTerminalExecutable(trimmed) ? trimmed : '';
    }
    if (typeof value.macos === 'string') {
      const trimmed = value.macos.trim();
      next.macos = isValidTerminalExecutable(trimmed) ? trimmed : '';
    }
    if (typeof value.linux === 'string') {
      const trimmed = value.linux.trim();
      next.linux = isValidTerminalExecutable(trimmed) ? trimmed : '';
    }
    return next;
  }

  return { ...fallback };
};

const normalizeCustomStartFolderSetting = (value: unknown): PerPlatformString => {
  if (!isRecord(value)) {
    return {};
  }
  const next: PerPlatformString = {};
  for (const key of ['win', 'macos', 'linux'] as const) {
    if (typeof value[key] === 'string') {
      next[key] = sanitizeCustomStartFolder(value[key]);
    }
  }
  return next;
};

const normalizeStartFolder = (source: UnknownRecord): StartFolderMode => {
  if (source.startFolder === 'vault' || source.startFolder === 'note' || source.startFolder === 'custom') {
    return source.startFolder;
  }
  return source.openAtCurrentNoteFolder === true ? 'note' : DEFAULT_SETTINGS.startFolder;
};

const readBoolean = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

export const normalizeSettings = (stored: unknown): OpenInTerminalSettings => {
  const source = isRecord(stored) ? stored : {};
  return {
    enableNoteContext: readBoolean(source.enableNoteContext, DEFAULT_SETTINGS.enableNoteContext),
    promptPrefix: typeof source.promptPrefix === 'string' ? source.promptPrefix : DEFAULT_SETTINGS.promptPrefix,
    promptSuffix: typeof source.promptSuffix === 'string' ? source.promptSuffix : DEFAULT_SETTINGS.promptSuffix,
    terminalApp: normalizeTerminalAppSetting(source.terminalApp, DEFAULT_SETTINGS.terminalApp),
    startFolder: normalizeStartFolder(source),
    customStartFolder: normalizeCustomStartFolderSetting(source.customStartFolder),
    reuseExistingMacApp: readBoolean(
      source.reuseExistingMacApp,
      DEFAULT_SETTINGS.reuseExistingMacApp
    ),
    enableClaude: readBoolean(source.enableClaude, DEFAULT_SETTINGS.enableClaude),
    enableCodex: readBoolean(source.enableCodex, DEFAULT_SETTINGS.enableCodex),
    enableCopilot: readBoolean(source.enableCopilot, DEFAULT_SETTINGS.enableCopilot),
    enableCursor: readBoolean(source.enableCursor, DEFAULT_SETTINGS.enableCursor),
    enableGemini: readBoolean(source.enableGemini, DEFAULT_SETTINGS.enableGemini),
    enableOpencode: readBoolean(source.enableOpencode, DEFAULT_SETTINGS.enableOpencode),
    enableRovo: readBoolean(source.enableRovo, DEFAULT_SETTINGS.enableRovo),
    enableWslOnWindows: readBoolean(
      source.enableWslOnWindows,
      DEFAULT_SETTINGS.enableWslOnWindows
    ),
    enableGitCommitPush: readBoolean(
      source.enableGitCommitPush,
      DEFAULT_SETTINGS.enableGitCommitPush
    ),
    enableGitPull: readBoolean(source.enableGitPull, DEFAULT_SETTINGS.enableGitPull),
    defaultCommitMessage:
      typeof source.defaultCommitMessage === 'string'
        ? source.defaultCommitMessage
        : DEFAULT_SETTINGS.defaultCommitMessage
  };
};

export const getCurrentTerminalApp = (terminalApp: PerPlatformString): string => {
  const platform = getCurrentDesktopPlatform();
  if (!platform) {
    return '';
  }
  return terminalApp[platform]?.trim() || defaultTerminalApp();
};

export const setCurrentTerminalApp = (
  terminalApp: PerPlatformString,
  value: string
): PerPlatformString => {
  const platform = getCurrentDesktopPlatform();
  if (!platform) {
    return { ...terminalApp };
  }
  const trimmed = value.trim();
  return {
    ...terminalApp,
    [platform]: isValidTerminalExecutable(trimmed) ? trimmed : ''
  };
};

export const getCurrentCustomStartFolder = (customStartFolder: PerPlatformString): string => {
  const platform = getCurrentDesktopPlatform();
  if (!platform) {
    return '';
  }
  const raw = customStartFolder[platform];
  return typeof raw === 'string' ? sanitizeCustomStartFolder(raw) : '';
};

export const setCurrentCustomStartFolder = (
  customStartFolder: PerPlatformString,
  value: string
): PerPlatformString => {
  const platform = getCurrentDesktopPlatform();
  if (!platform) {
    return { ...customStartFolder };
  }
  const sanitized = typeof value === 'string' ? sanitizeCustomStartFolder(value) : '';
  return {
    ...customStartFolder,
    [platform]: sanitized
  };
};
