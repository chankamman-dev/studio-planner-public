// Windows Script Host. Install the shortcut with "npm run dev:shortcut".
// The shortcut runs the development server without keeping a terminal on screen.
var shell = new ActiveXObject('WScript.Shell')
var fs = new ActiveXObject('Scripting.FileSystemObject')
var root = fs.GetParentFolderName(fs.GetParentFolderName(WScript.ScriptFullName))
var name = 'Studio Planner \u5f00\u53d1\u7248'
shell.CurrentDirectory = root
if (WScript.Arguments.length && WScript.Arguments(0) === '--create') {
  var path = fs.BuildPath(shell.SpecialFolders('Desktop'), name + '.lnk')
  var link = shell.CreateShortcut(path)
  if (fs.FileExists(path) && link.WorkingDirectory !== root) throw new Error('Shortcut already exists: ' + path)
  link.WorkingDirectory = root
  link.TargetPath = shell.ExpandEnvironmentStrings('%WINDIR%\\System32\\wscript.exe')
  link.Arguments = '"' + WScript.ScriptFullName + '"'
  link.IconLocation = root + '\\build\\icon.ico,0'
  link.Description = 'Studio Planner | Live development preview'
  link.Save()
  WScript.Echo(path)
} else if (!shell.AppActivate(name)) {
  if (!fs.FolderExists('.live')) fs.CreateFolder('.live')
  shell.Environment('Process').Remove('ELECTRON_RUN_AS_NODE')
  var code = shell.Run('%ComSpec% /d /c npm.cmd run dev > .live\\dev.log 2>&1', 0, true)
  if (code) shell.Popup('Studio Planner Dev: ' + root + '\\.live\\dev.log', 0, name, 16)
}
