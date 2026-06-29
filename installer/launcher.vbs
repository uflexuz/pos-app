' UFLEX POS - Yashirin launcher
' launcher.ps1 ni PowerShell konsoli ko'rinmasdan ishga tushiradi (oyna miltillamaydi).
Option Explicit
Dim sh, fso, dir, cmd
Set sh  = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & dir & "\launcher.ps1"""
' 0 = oynasiz, False = kutmasdan qaytadi
sh.Run cmd, 0, False
