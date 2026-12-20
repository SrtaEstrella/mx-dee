' Mx. Dee 静默启动器：不创建任何窗口（连隐藏的控制台窗口也不创建），只在后台启动网关；界面由开始菜单里的 Edge 应用打开。
Option Explicit

Dim fso, shell, scriptDir, q, launcher, rc
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
q = Chr(34)
launcher = fso.BuildPath(scriptDir, "MxDeeLauncher.exe")

On Error Resume Next
rc = shell.Run(q & launcher & q, 0, False)
If Err.Number <> 0 Then
  shell.Popup "Mx. Dee failed to launch: " & Err.Description, 0, "Mx. Dee", 16
End If
