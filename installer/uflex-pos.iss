; ============================================================
;  U-FLEX POS — Windows o'rnatuvchi (Inno Setup skripti)
;  Bir bosishda o'rnatiladigan .exe yaratadi:
;    - Neutralino ilovasi (app\)
;    - Node.js backend (backend\)  + portativ node.exe (node\)
;    - Start Menu / Desktop yorliqlari, o'chirish (uninstall)
;  Foydalanuvchi kompyuteriga Node.js alohida o'rnatish SHART EMAS.
; ============================================================

#ifndef MyAppVersion
  #define MyAppVersion "1.0.0"
#endif

#define MyAppName "U-FLEX POS"
#define MyAppPublisher "Uflex Team"
#define MyAppURL "https://github.com/fozilxonabdusalamov/qossop-app"

[Setup]
; Barqaror AppId — yangilanishlar bir ilova ustiga o'rnatilishi uchun o'zgartirmang
AppId={{A7E3C9D2-6B41-4F08-9E2A-1C5D7F0B3A84}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
DefaultDirName={localappdata}\Programs\U-FLEX POS
DisableProgramGroupPage=yes
DisableDirPage=auto
; Admin shart emas — har bir foydalanuvchi o'ziga o'rnatadi (sozlamalarni yoza oladi)
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=UFLEX-POS-Setup-x64
SetupIconFile=app.ico
UninstallDisplayIcon={app}\app.ico
UninstallDisplayName={#MyAppName}
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes

[Languages]
Name: "uz"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Ish stolida yorliq yaratish"; GroupDescription: "Qo'shimcha yorliqlar:"; Flags: checkedonce

[Files]
; Neutralino ilovasi + resources.neu (+ WebView2Loader.dll bo'lsa)
Source: "payload\app\*";     DestDir: "{app}\app";     Flags: recursesubdirs createallsubdirs ignoreversion
; Node.js backend (node_modules bilan). settings.json bundan ISTISNO — chunki
; unda foydalanuvchi login sessiyasi (token/user/branch) saqlanadi va yangilashda
; (reinstall) ustidan yozilmasligi kerak. Aks holda har yangilanishda qayta login so'raladi.
Source: "payload\backend\*"; DestDir: "{app}\backend"; Excludes: "settings.json"; Flags: recursesubdirs createallsubdirs ignoreversion
; settings.json faqat birinchi o'rnatishda yaratiladi; mavjud bo'lsa tegilmaydi (login saqlanadi).
Source: "payload\backend\settings.json"; DestDir: "{app}\backend"; Flags: onlyifdoesntexist uninsneveruninstall
; Portativ Node.js runtime (faqat node.exe)
Source: "payload\node\*";    DestDir: "{app}\node";    Flags: recursesubdirs createallsubdirs ignoreversion
; Launcher skriptlari va ikonka
Source: "launcher.vbs"; DestDir: "{app}"; Flags: ignoreversion
Source: "launcher.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "app.ico";      DestDir: "{app}"; Flags: ignoreversion

[Icons]
; Start Menu yorlig'i (launcher.vbs -> wscript yashirin ishga tushiradi)
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\launcher.vbs"; WorkingDir: "{app}"; IconFilename: "{app}\app.ico"
; Ish stoli yorlig'i (ixtiyoriy)
Name: "{autodesktop}\{#MyAppName}";  Filename: "{app}\launcher.vbs"; WorkingDir: "{app}"; IconFilename: "{app}\app.ico"; Tasks: desktopicon
; O'chirish yorlig'i
Name: "{autoprograms}\{#MyAppName} ni o'chirish"; Filename: "{uninstallexe}"

[Run]
; O'rnatish tugagach ilovani ishga tushirish (ixtiyoriy belgilash)
Filename: "{app}\launcher.vbs"; Description: "{#MyAppName} ni ishga tushirish"; WorkingDir: "{app}"; Flags: shellexec nowait postinstall skipifsilent

[UninstallRun]
; O'chirishdan oldin ishlayotgan backendni to'xtatishga urinish
Filename: "{cmd}"; Parameters: "/C taskkill /F /IM node.exe /T"; Flags: runhidden; RunOnceId: "KillBackend"

[UninstallDelete]
; Backend ishlash vaqtida yaratilgan loglar/sozlamalar tozalansin
Type: filesandordirs; Name: "{app}\backend\node_modules"
Type: files; Name: "{app}\backend\settings.json"
Type: files; Name: "{app}\*.log"
