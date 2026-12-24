const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const Module = require('node:module');
const ts = require('typescript');
const platform = { isDesktopApp: true, isMacOS: false, isWin: false, isLinux: true };
const obsidianMock = { Platform: platform, Plugin: class {}, PluginSettingTab: class {}, FileSystemAdapter: class {}, Notice: class {} };
const original = Module._load;
Module._load = function(id, ...args) {
  if (id === 'obsidian') return obsidianMock;
  return original.call(this, id, ...args);
};
require.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText, file);
const settings = require('../src/settings.ts');
const launcher = require('../src/launcher.ts');
const plugin = require('../src/main.ts').default;
let failed = 0;
function test(name, fn) {
  try { fn(); console.log(`PASS ${name}`); }
  catch(error) { failed++; console.error(`FAIL ${name}: ${error.message}`); }
}
function launchParts(launch) {
  const outer = Buffer.from(launch.args.at(-1),'base64').toString('utf16le');
  const commandLine = Buffer.from(outer.match(/-ArgumentList \(\[Text.Encoding\]::UTF8.GetString\(\[Convert\]::FromBase64String\('([^']*)'\)/)[1],'base64').toString('utf8');
  const bootstrap = Buffer.from(commandLine.match(/-EncodedCommand[" ]+([A-Za-z0-9+/=]+)/)[1],'base64').toString('utf16le');
  const file = Buffer.from(bootstrap.match(/FromBase64String\('([^']*)'\)/)[1],'base64').toString('utf8');
  return {outer,commandLine,file};
}
function pluginSpawnOptions() {
  const { FileSystemAdapter } = require('obsidian');
  const instance = new plugin();
  instance.app = {vault:{adapter:Object.assign(new FileSystemAdapter(),{getBasePath:()=>os.tmpdir()})}};
  const savedSpawn = cp.spawn;
  let options;
  const child = {on:()=>child,unref:()=>{}};
  try {
    cp.spawn = (_executable,_args,value) => {options=value;return child;};
    instance.executeShellCommand({executable:'powershell.exe',args:[],cwd:os.tmpdir()},'test');
  } finally {cp.spawn=savedSpawn;}
  return options;
}
test('plugin keeps the Windows bootstrap attached and hidden', () => {
  const savedWin=platform.isWin;
  try {
    platform.isWin=true;
    assert.deepEqual(pluginSpawnOptions(),{cwd:os.tmpdir(),shell:false,detached:false,windowsHide:true,stdio:'ignore'});
    platform.isWin=false;
    assert.equal(pluginSpawnOptions().detached,true);
  } finally {platform.isWin=savedWin;}
});
test('missing platform uses default without losing synced settings', () => {
  const value = settings.normalizeSettings({terminalApp:{macos:'iTerm'}});
  assert.equal(settings.getCurrentTerminalApp(value.terminalApp), 'x-terminal-emulator');
  assert.deepEqual(settings.setCurrentTerminalApp(value.terminalApp, 'konsole'), {macos:'iTerm',linux:'konsole'});
});
test('legacy string and explicit blank normalize correctly', () => {
  assert.equal(settings.getCurrentTerminalApp(settings.normalizeSettings({terminalApp:' konsole '}).terminalApp),'konsole');
  assert.equal(settings.getCurrentTerminalApp({linux:'  '}),'x-terminal-emulator');
});
test('terminal executable rejects empty and control characters', () => {
  assert.equal(settings.isValidTerminalExecutable(''), false);
  assert.equal(settings.isValidTerminalExecutable('   '), false);
  assert.equal(settings.isValidTerminalExecutable('kon\nsole'), false);
  assert.equal(settings.isValidTerminalExecutable('bad\0name'), false);
  assert.equal(settings.isValidTerminalExecutable('ghostty'), true);
  assert.equal(settings.isValidTerminalExecutable('/usr/bin/kitty'), true);
  assert.equal(settings.isValidTerminalExecutable('  konsole  '), true);
  assert.equal(launcher.buildLaunchCommand(''), null);
  assert.equal(launcher.buildLaunchCommand('term\ninal'), null);
  assert.equal(settings.normalizeSettings({terminalApp:{linux:'ok\nbad'}}).terminalApp.linux, '');
  assert.equal(settings.setCurrentTerminalApp({}, 'xte\rm').linux, '');
});
test('startFolder migration and per-platform customStartFolder normalization', () => {
  const migrated = settings.normalizeSettings({ openAtCurrentNoteFolder: true });
  assert.equal(migrated.startFolder, 'note');
  assert.equal('openAtCurrentNoteFolder' in migrated, false);
  assert.equal(settings.normalizeSettings({}).startFolder, 'vault');
  assert.equal(settings.normalizeSettings({ startFolder: 'custom' }).startFolder, 'custom');
  assert.equal(settings.normalizeSettings({ startFolder: 'garbage', openAtCurrentNoteFolder: true }).startFolder, 'note');
  assert.equal(settings.normalizeSettings({ startFolder: 'garbage' }).startFolder, 'vault');

  const synced = settings.normalizeSettings({
    customStartFolder: { macos: '  ~/Projects  ', win: 123, linux: 'bad\npath' }
  });
  assert.equal(synced.customStartFolder.macos, '~/Projects');
  assert.equal(settings.getCurrentCustomStartFolder(synced.customStartFolder), '');
  assert.equal(settings.getCurrentCustomStartFolder({ linux: 42 }), '');
  assert.deepEqual(
    settings.setCurrentCustomStartFolder(synced.customStartFolder, '  ~/Work  '),
    { macos: '~/Projects', linux: '~/Work' }
  );
  assert.equal(settings.setCurrentCustomStartFolder({}, 'bad\0path').linux, '');
  assert.equal(settings.setCurrentCustomStartFolder({}, '   ').linux, '');
});
const context = require('../src/note-context.ts');
test('note context follows launch directory and preserves whitespace', () => {
  const value = {...settings.DEFAULT_SETTINGS, enableNoteContext:true, promptPrefix:'Read (', promptSuffix:')\nThen plan.'};
  const vaultRoot = path.join(os.tmpdir(), 'test-vault');
  const notePath = 'Projects/A/note.md';
  assert.equal(
    context.buildNotePrompt(value, context.resolveNoteDisplayPath(vaultRoot, vaultRoot, notePath)),
    'Read (Projects/A/note.md)\nThen plan.'
  );
  assert.equal(
    context.buildNotePrompt(value, context.resolveNoteDisplayPath(vaultRoot, path.join(vaultRoot, 'Projects/A'), notePath)),
    'Read (note.md)\nThen plan.'
  );
  assert.equal(
    context.resolveNoteDisplayPath(vaultRoot, path.join(os.tmpdir(), 'outside'), notePath),
    path.resolve(vaultRoot, notePath)
  );
  assert.equal(
    context.resolveNoteDisplayPath(vaultRoot, os.tmpdir(), notePath),
    'test-vault/Projects/A/note.md'
  );
  assert.equal(
    context.resolveNoteDisplayPath(vaultRoot, vaultRoot, '..archive/note.md'),
    '..archive/note.md'
  );
  assert.equal(context.buildNotePrompt(value),undefined);
  assert.equal(context.buildNotePrompt({...value,enableNoteContext:false},'note.md'),undefined);
  for(const tool of ['claude','codex','agent']) assert.deepEqual(context.promptArguments(tool,'--help'),['--','--help']);
  assert.deepEqual(context.promptArguments('copilot','--help'),['--interactive=--help']);
  assert.deepEqual(context.promptArguments('gemini','--help'),['--prompt-interactive=--help']);
  assert.deepEqual(context.promptArguments('opencode','--help'),['--prompt=--help']);
  assert.deepEqual(context.promptArguments('rovo'),['run']);
  for(const prompt of ['Review My Notes/日程.md','--help']) {
    assert.deepEqual(context.promptArguments('rovo',prompt),['run','--',prompt]);
  }
});
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-regression-'));
try {
  const vault = path.join(root, process.platform === 'win32' ? 'My Vault & %PATH% !wow! $HOME \'quote\' 中文 Alice’s' : 'My Vault $(printf CHANGED) `printf BAD` "quote" \'single\' $HOME');
  fs.mkdirSync(vault);
  const customAbs = path.join(root, 'custom-abs');
  const customRel = path.join(vault, 'rel-sub');
  const fakeHome = path.join(root, 'home');
  const homeSub = path.join(fakeHome, 'x');
  const outsideFile = path.join(root, 'not-a-dir.txt');
  fs.mkdirSync(customAbs);
  fs.mkdirSync(customRel);
  fs.mkdirSync(homeSub, { recursive: true });
  fs.writeFileSync(outsideFile, 'file');
  test('launch path resolves vault, note and custom folders with fallback warnings', () => {
    const { resolveLaunchPath } = require('../src/paths.ts');
    assert.deepEqual(resolveLaunchPath(vault, 'vault', 'Notes', customAbs, fakeHome), { path: path.resolve(vault) });
    assert.deepEqual(resolveLaunchPath(vault, 'note', null, '', fakeHome), { path: path.resolve(vault) });
    assert.deepEqual(resolveLaunchPath(vault, 'note', 'Notes/Project', '', fakeHome), { path: path.resolve(vault, 'Notes/Project') });
    assert.deepEqual(resolveLaunchPath(vault, 'note', '..archive', '', fakeHome), { path: path.resolve(vault, '..archive') });
    assert.deepEqual(resolveLaunchPath(vault, 'note', '..archive/Notes', '', fakeHome), { path: path.resolve(vault, '..archive/Notes') });
    assert.deepEqual(resolveLaunchPath(vault, 'note', '.', '', fakeHome), { path: path.resolve(vault) });
    assert.deepEqual(resolveLaunchPath(vault, 'note', '../escape', '', fakeHome), { path: path.resolve(vault) });
    assert.deepEqual(resolveLaunchPath(vault, 'note', '/tmp', '', fakeHome), { path: path.resolve(vault) });
    assert.deepEqual(resolveLaunchPath(vault, 'note', 'Notes/../../escape', '', fakeHome), { path: path.resolve(vault) });

    assert.deepEqual(resolveLaunchPath(vault, 'custom', null, customAbs, fakeHome), { path: path.resolve(customAbs) });
    assert.deepEqual(resolveLaunchPath(vault, 'custom', null, 'rel-sub', fakeHome), { path: path.resolve(customRel) });
    assert.deepEqual(resolveLaunchPath(vault, 'custom', null, '../custom-abs', fakeHome), { path: path.resolve(customAbs) });
    assert.deepEqual(resolveLaunchPath(vault, 'custom', null, '~/x', fakeHome), { path: path.resolve(homeSub) });
    assert.deepEqual(resolveLaunchPath(vault, 'custom', null, '~', fakeHome), { path: path.resolve(fakeHome) });

    const blank = resolveLaunchPath(vault, 'custom', null, '   ', fakeHome);
    assert.equal(blank.path, path.resolve(vault));
    assert.match(blank.warning, /not set/i);

    const missingPath = path.join(root, 'does-not-exist');
    const missing = resolveLaunchPath(vault, 'custom', null, missingPath, fakeHome);
    assert.equal(missing.path, path.resolve(vault));
    assert(missing.warning.includes(missingPath), missing.warning);

    const fileResult = resolveLaunchPath(vault, 'custom', null, outsideFile, fakeHome);
    assert.equal(fileResult.path, path.resolve(vault));
    assert(fileResult.warning.includes(outsideFile), fileResult.warning);
  });
  const capture = path.join(root,'capture.cjs');
  fs.writeFileSync(capture,'console.log(JSON.stringify({cwd:process.cwd(),args:process.argv.slice(2)}))');
  const terminal = path.join(root,'gnome-terminal');
  fs.writeFileSync(terminal,'#!/bin/sh\n[ "$1" = "--" ] && shift\nexec "$@"\n',{mode:0o755});
  if (process.platform !== 'win32') test('Unix launch preserves literal paths and argument boundaries', () => {
    const values = ['Read note "hello" $(printf WRONG) `printf WRONG` $HOME', 'line1\nline2'];
    const launch=launcher.buildLaunchCommand(terminal,vault,{kind:'tool',executable:process.execPath,args:[capture,...values]});
    assert.equal(typeof launch.executable,'string');
    const result=cp.spawnSync(launch.executable,launch.args,{cwd:launch.cwd,env:{...process.env,SHELL:'/usr/bin/true'},encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    assert.equal(result.stderr,'');
    const actual=JSON.parse(result.stdout.trim());
    assert.deepEqual([fs.statSync(actual.cwd).dev,fs.statSync(actual.cwd).ino],[fs.statSync(vault).dev,fs.statSync(vault).ino]);
    assert.deepEqual(actual.args,values);
  });
  if (process.platform !== 'win32') test('macOS script preserves paths and aborts if cd fails', () => {
    platform.isMacOS=true; platform.isLinux=false;
    for (const reuse of [undefined, true, false]) {
      const launch=launcher.buildLaunchCommand('Ghostty',vault,undefined,{reuseExistingMacApp:reuse});
      assert.deepEqual(launch.args,[reuse===false?'-na':'-a','Ghostty',vault]);
    }
    const action={kind:'tool',executable:process.execPath,args:[capture]};
    for(const cwd of [vault,path.join(root,'missing')]) {
      const launch=launcher.buildLaunchCommand('Terminal',cwd,action);
      try {
        assert.equal(launch.executable,'open');
        const script=launch.args.at(-1);
        const result=cp.spawnSync('/bin/bash',[script],{cwd:root,env:{...process.env,SHELL:'/usr/bin/true'},encoding:'utf8'});
        if(cwd===vault) { assert.equal(result.status,0,result.stderr); assert.equal(fs.realpathSync(JSON.parse(result.stdout).cwd),fs.realpathSync(vault)); }
        else { assert.notEqual(result.status,0); assert.equal(result.stdout,''); }
      } finally { const file=launch.args.at(-1); launch.cleanup(); assert.equal(fs.existsSync(file),false); }
    }
    platform.isMacOS=false; platform.isLinux=true;
  });

  if(process.platform !== 'win32') test('Git stops before push on commit failure and preserves message', () => {
    const log=path.join(root,'git-log');
    const stub=path.join(root,'git');
    fs.writeFileSync(stub,`#!/usr/bin/env node\nconst fs=require('fs'); fs.appendFileSync(process.env.TEST_GIT_LOG,JSON.stringify(process.argv.slice(2))+'\\n'); if(process.argv[2]==='commit' && process.env.TEST_GIT_FAIL) process.exit(2);`,{mode:0o755});
    const message='say "hello" $(printf BAD) `echo BAD` $HOME & x\nnext';
    for(const fail of [false,true]) {
      fs.writeFileSync(log,'');
      const launch=launcher.buildLaunchCommand('gnome-terminal',vault,{kind:'git',action:'commit-push',message});
      const result=cp.spawnSync('/bin/bash',['-c',launch.args.at(-1)],{cwd:root,encoding:'utf8',env:{...process.env,PATH:root+path.delimiter+process.env.PATH,SHELL:'/usr/bin/true',TEST_GIT_LOG:log,TEST_GIT_FAIL:fail?'1':''}});
      assert.equal(result.stderr,'');
      const calls=fs.readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line));
      assert.deepEqual(calls,[['add','.'],['commit','-m',message],...(!fail?[['push']]:[])]);
    }
  });
  test('Windows launch keeps prompts out of nested command lines', () => {
    platform.isWin=true; platform.isMacOS=false; platform.isLinux=false;
    const values=['Read "quoted" note $(echo BAD) & echo BAD %PATH% !x!', 'a\\b\\', 'line1\nline2', '中文', 'Alice’s ‘quoted’ ‚low‛', "’; Write-Output INJECTED; #"];
    test('CMD and fallback serialize the command remainder without argv wrapping', () => {
      for(const app of ['cmd','cmd.exe','C:\\Windows\\System32\\cmd.exe','unknown-terminal.exe']) {
        const launch=launcher.buildLaunchCommand(app,vault,{kind:'tool',executable:process.execPath,args:[capture]});
        try {
          const {commandLine}=launchParts(launch);
          assert.match(commandLine,/^\/d \/k powershell\.exe -ExecutionPolicy Bypass -EncodedCommand [A-Za-z0-9+/=]+$/);
          if(process.platform === 'win32') {
            // Preserve the same raw remainder Start-Process sends to CMD.
            const result=cp.spawnSync('cmd.exe',['/d','/c',commandLine.slice('/d /k '.length)],{cwd:root,encoding:'utf8',windowsVerbatimArguments:true,timeout:15000});
            assert.equal(result.status,0,result.stderr);
            assert.deepEqual(JSON.parse(result.stdout.trim()).args,[]);
          }
        } finally {launch.cleanup();}
      }
    });
    for(const app of ['powershell.exe','cmd.exe','wt.exe','tabby.exe']) {
      const launch=launcher.buildLaunchCommand(app,vault,{kind:'tool',executable:process.execPath,args:[capture,...values]});
      try {
        const outer=Buffer.from(launch.args.at(-1),'base64').toString('utf16le');
        const commandLine=Buffer.from(outer.match(/-ArgumentList \(\[Text.Encoding\]::UTF8.GetString\(\[Convert\]::FromBase64String\('([^']*)'\)/)[1],'base64').toString('utf8');
        const match=commandLine.match(/-EncodedCommand[" ]+([A-Za-z0-9+/=]+)/);
        assert(match,outer);
        const bootstrap=Buffer.from(match[1],'base64').toString('utf16le');
        const file=Buffer.from(bootstrap.match(/FromBase64String\('([^']*)'\)/)[1],'base64').toString('utf8');
        assert.equal(fs.existsSync(file),true,bootstrap);
        assert(outer.length < 8191);
        if(process.platform === 'win32') {
          // Run the exact generated inner script without opening a GUI window.
          const result=cp.spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',file],{cwd:root,encoding:'utf8'});
          assert.equal(result.status,0,result.stderr);
          assert.equal(result.stderr,'');
          const actual=JSON.parse(result.stdout.trim());
          assert.deepEqual([fs.statSync(actual.cwd).dev,fs.statSync(actual.cwd).ino],[fs.statSync(vault).dev,fs.statSync(vault).ino]);
          assert.deepEqual(actual.args,values);
        }
      } finally { launch.cleanup(); }
    }
    if(process.platform === 'win32') {
      test('Windows bootstrap executes its script with actual plugin spawn options', () => {
        const marker=path.join(root,'bootstrap-marker.txt');
        const script=`[IO.File]::WriteAllText('${marker.replace(/'/g,"''")}','executed')`;
        const args=['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')];
        const options=pluginSpawnOptions();
        const worker=`const cp=require('node:child_process'); const child=cp.spawn('powershell.exe',${JSON.stringify(args)},${JSON.stringify(options)});child.on('error',()=>process.exitCode=1);child.on('exit',code=>process.exitCode=code ?? 1);`;
        const result=cp.spawnSync(process.execPath,['-e',worker],{encoding:'utf8',timeout:15000});
        assert.equal(result.status,0,result.stderr);
        assert.equal(fs.readFileSync(marker,'utf8'),'executed');
      });
      test('npm native exe bins run directly without Node', () => {
        const packageDir=path.join(root,'node_modules','@anthropic-ai','claude-code');
        fs.mkdirSync(path.join(packageDir,'bin'),{recursive:true});
        fs.writeFileSync(path.join(packageDir,'package.json'),JSON.stringify({bin:{claude:'bin/claude.exe'}}));
        // Node is a harmless, self-contained native executable fixture.
        const nativeExe=process.execPath;
        fs.copyFileSync(nativeExe,path.join(packageDir,'bin','claude.exe'));
        fs.writeFileSync(path.join(root,'claude.cmd'),'@echo off\r\necho SHIM_MUST_NOT_EXECUTE\r\n');
        const launch=launcher.buildLaunchCommand('powershell.exe',vault,{kind:'tool',executable:'claude',args:[capture,...values]});
        try {
          const result=cp.spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',launchParts(launch).file],{cwd:root,encoding:'utf8',env:{...process.env,PATH:root+path.delimiter+process.env.PATH}});
          assert.equal(result.status,0,result.stderr);
          assert.deepEqual(JSON.parse(result.stdout.trim()).args,values);
        } finally {launch.cleanup();}
      });
      const packageDir=path.join(root,'node_modules','@openai','codex');
      fs.mkdirSync(packageDir,{recursive:true});
      fs.writeFileSync(path.join(packageDir,'package.json'),JSON.stringify({bin:{codex:'cli.cjs'}}));
      fs.copyFileSync(capture,path.join(packageDir,'cli.cjs'));
      fs.writeFileSync(path.join(root,'codex.cmd'),'@echo off\r\necho SHIM_MUST_NOT_EXECUTE\r\n');
      const launch=launcher.buildLaunchCommand('powershell.exe',vault,{kind:'tool',executable:'codex',args:values});
      try {
        const outer=Buffer.from(launch.args.at(-1),'base64').toString('utf16le');
        const commandLine=Buffer.from(outer.match(/-ArgumentList \(\[Text.Encoding\]::UTF8.GetString\(\[Convert\]::FromBase64String\('([^']*)'\)/)[1],'base64').toString('utf8');
        const bootstrap=Buffer.from(commandLine.match(/-EncodedCommand[" ]+([A-Za-z0-9+/=]+)/)[1],'base64').toString('utf16le');
        const file=Buffer.from(bootstrap.match(/FromBase64String\('([^']*)'\)/)[1],'base64').toString('utf8');
        const result=cp.spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',file],{cwd:root,encoding:'utf8',env:{...process.env,PATH:root+path.delimiter+process.env.PATH}});
        assert.equal(result.status,0,result.stderr);
        assert.deepEqual(JSON.parse(result.stdout.trim()).args,values);
      } finally {launch.cleanup();}
    }
    test('WSL final command line leaves option tokens bare (#21)', () => {
      for (const cwd of ['C:\\My Vault\\中文', '\\\\wsl.localhost\\Ubuntu\\home\\user\\My Vault']) {
        for (const app of ['cmd.exe', 'wt.exe', 'powershell.exe', 'tabby.exe']) {
          const launch=launcher.buildLaunchCommand(app,cwd,{kind:'tool',executable:'claude',args:['Read "note"\n--help']},{useWslOnWindows:true});
          try {
            const script=fs.readFileSync(launchParts(launch).file,'utf8');
            const encoded=script.match(/\$arguments = .*FromBase64String\('([^']*)'\)/)[1];
            const args=Buffer.from(encoded,'base64').toString('utf8');
            const expected=cwd.startsWith('C:') ? '--cd "/mnt/c/My Vault/中文" --exec bash -lc "' : '--distribution Ubuntu --cd "/home/user/My Vault" --exec bash -lc "';
            assert(args.startsWith(expected),args);
            assert(!args.includes('"--cd"'),args);
            assert(!args.includes('"--exec"'),args);
            assert(args.includes('Read \\"note\\"'),args);
            assert(args.endsWith('"'),args);
          } finally { launch.cleanup(); }
        }
      }
      assert.equal(launcher.buildLaunchCommand('wt.exe','relative/path',undefined,{useWslOnWindows:true}),null);
    });
    test('Rovo WSL command retains explicit run and literal note prompt', () => {
      const prompt='--review My notes/日程.md';
      const launch=launcher.buildLaunchCommand('powershell.exe','C:\\My Vault', {kind:'tool',executable:'rovo',args:context.promptArguments('rovo',prompt)}, {useWslOnWindows:true});
      try {
        const script=fs.readFileSync(launchParts(launch).file,'utf8');
        const encoded=script.match(/\$arguments = .*FromBase64String\('([^']*)'\)/)[1];
        const args=Buffer.from(encoded,'base64').toString('utf8');
        assert(args.includes("'rovo' 'run' '--' '--review My notes/日程.md'"), args);
      } finally { launch.cleanup(); }
    });
    const probe=launcher.buildGitProbe('\\\\wsl.localhost\\Ubuntu\\home\\user\\My Vault',true);
    assert.deepEqual(probe.args,['--distribution','Ubuntu','--cd','/home/user/My Vault','--exec','git','rev-parse','--is-inside-work-tree']);
    const drive=launcher.buildGitProbe('C:\\My Vault',true);
    assert(drive.args.includes('/mnt/c/My Vault'));
    platform.isWin=false; platform.isLinux=true;
  });
} finally { fs.rmSync(root,{recursive:true,force:true}); }
process.exitCode = failed ? 1 : 0;
