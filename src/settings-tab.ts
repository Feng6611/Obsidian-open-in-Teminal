import { homedir } from 'os';
import { App, FileSystemAdapter, Platform, Plugin, PluginSettingTab, Setting } from 'obsidian';
import {
  defaultTerminalApp,
  getCurrentCustomStartFolder,
  getCurrentTerminalApp,
  type OpenInTerminalSettings,
  setCurrentCustomStartFolder,
  setCurrentTerminalApp
} from './settings';
import { optionalLaunchTargets } from './targets';
import { resolveLaunchPath } from './paths';
import { buildNotePrompt, resolveNoteDisplayPath } from './note-context';

type SettingsHost = Plugin & {
  pluginSettings: OpenInTerminalSettings;
  saveSettings: () => Promise<void>;
};
// A structural definition keeps the legacy display fallback compatible with
// Obsidian 1.5, while newer versions can index and render these same rows.
type Definition = { name: string; desc?: string; render: (setting: Setting) => void };

export class OpenInTerminalSettingTab extends PluginSettingTab {
  plugin: SettingsHost;
  private preview?: Setting;

  constructor(app: App, plugin: SettingsHost) { super(app, plugin); this.plugin = plugin; }

  private updatePreview() {
    const settings = this.plugin.pluginSettings;
    const activeFile = this.app.workspace.getActiveFile();
    let noteDisplayPath = activeFile?.path;
    const adapter = this.app.vault.adapter;
    if (activeFile && adapter instanceof FileSystemAdapter) {
      const vaultPath = adapter.getBasePath();
      const { path: launchDir } = resolveLaunchPath(
        vaultPath,
        settings.startFolder,
        activeFile.parent?.path,
        getCurrentCustomStartFolder(settings.customStartFolder),
        homedir()
      );
      noteDisplayPath = resolveNoteDisplayPath(vaultPath, launchDir, activeFile.path);
    }
    this.preview?.setDesc(
      buildNotePrompt(settings, noteDisplayPath) ??
        (settings.enableNoteContext ? 'Open a note to preview its prompt.' : 'Note context is disabled.')
    );
  }

  getSettingDefinitions(): Definition[] {
    const settings = this.plugin.pluginSettings;
    const toggle = (name: string, desc: string, key: keyof Pick<OpenInTerminalSettings,
      'reuseExistingMacApp' | 'enableWslOnWindows' | 'enableNoteContext'>): Definition => ({
      name, desc, render: row => { row.addToggle(control => control.setValue(settings[key]).onChange(async value => {
        settings[key] = value;
        await this.plugin.saveSettings();
        this.updatePreview();
      })); }
    });
    const definitions: Definition[] = [{
      name: 'Terminal application',
      desc: 'Enter an app name or executable path, without command-line arguments. Leave blank to use the default for this device.',
      render: row => { row.addText(control => control.setPlaceholder(defaultTerminalApp()).setValue(getCurrentTerminalApp(settings.terminalApp)).onChange(async value => {
        settings.terminalApp = setCurrentTerminalApp(settings.terminalApp,value);
        await this.plugin.saveSettings();
      })); }
    }, {
      name: 'Start folder',
      desc: 'Where the terminal and CLI tools open. Git commands always run at the vault root.',
      render: row => {
        row.addDropdown(control => control
          .addOptions({
            vault: 'Vault root',
            note: "Current note's folder",
            custom: 'Custom folder'
          })
          .setValue(settings.startFolder)
          .onChange(async value => {
            if (value === 'vault' || value === 'note' || value === 'custom') {
              settings.startFolder = value;
              await this.plugin.saveSettings();
              this.updatePreview();
            }
          }));
      }
    }, {
      name: 'Custom folder',
      desc: 'Used when Start folder is Custom folder. Absolute path, ~/ for your home folder, or a path relative to the vault root. Saved separately for each operating system.',
      render: row => {
        row.addText(control => control
          .setPlaceholder('~/projects')
          .setValue(getCurrentCustomStartFolder(settings.customStartFolder))
          .onChange(async value => {
            settings.customStartFolder = setCurrentCustomStartFolder(settings.customStartFolder, value);
            await this.plugin.saveSettings();
            this.updatePreview();
          }));
      }
    }];
    if (Platform.isMacOS) definitions.push(toggle('Reuse existing terminal instance', 'Open a new window in the running app instead of a separate application instance.', 'reuseExistingMacApp'));
    if (Platform.isWin) definitions.push(toggle('Use WSL for commands', 'Run CLI tools and Git inside WSL on Windows.', 'enableWslOnWindows'));
    definitions.push(toggle('Include current note in prompt', 'Launch the CLI with the current note path and your instructions. It may begin responding immediately; Rovo runs a single non-interactive instruction.', 'enableNoteContext'));
    for (const [key,name] of [['promptPrefix','Prompt prefix'],['promptSuffix','Prompt suffix']] as const) {
      definitions.push({name,desc:'Whitespace is preserved exactly.',render:row => {
        row.addTextArea(control => control.setValue(settings[key]).onChange(async value => {
          settings[key] = value;
          await this.plugin.saveSettings();
          this.updatePreview();
        }));
      }});
    }
    definitions.push({name:'Prompt preview',render:row => {this.preview=row;this.updatePreview();}});
    definitions.push({name:'Default commit message',desc:'Used by Git: commit and push.',render:row => {
      row.addText(control => control.setValue(settings.defaultCommitMessage).onChange(async value => {
        settings.defaultCommitMessage=value.trim() || 'update';
        await this.plugin.saveSettings();
      }));
    }});
    for (const target of optionalLaunchTargets) {
      definitions.push({name:`Enable ${target.settingLabel}`,desc:target.id === 'open-rovo' ? `Show “${target.commandName}” on macOS, Linux, or Windows with WSL enabled. Native Windows is not supported; note prompts run non-interactively.` : `Show “${target.commandName}” in the command palette.`,render:row => {
        row.addToggle(control => control.setValue(settings[target.settingKey]).onChange(async value => {
          settings[target.settingKey]=value;
          await this.plugin.saveSettings();
        }));
      }});
    }
    return definitions;
  }

  display(): void {
    this.containerEl.empty();
    for (const definition of this.getSettingDefinitions()) {
      const row = new Setting(this.containerEl).setName(definition.name);
      if (definition.desc) row.setDesc(definition.desc);
      definition.render(row);
    }

    // Support links at the bottom (Star + Buy Me a Coffee)
    const support = new Setting(this.containerEl)
      .setName('Support')
      .setDesc('If you find this plugin helpful, a star helps others find it — and a coffee keeps updates coming.')
      .addButton(button => button
        .setButtonText('⭐ Star on GitHub')
        .onClick(() => {
          window.open('https://github.com/Feng6611/Obsidian-open-in-Teminal', '_blank');
        }))
      .addButton(button => button
        .setButtonText('Buy me a coffee')
        .onClick(() => {
          window.open('https://buymeacoffee.com/kkuk', '_blank');
        }));
    support.controlEl.addClass('oit-support-button-container');
  }

  hide(): void { this.preview = undefined; }
}
