# Fermeture d'ActoGraph avant de remplacer ses fichiers (Windows).
#
# electron-builder 24.13.3 lance ses commandes par « %SYSTEMROOT%\System32\cmd.exe ».
# Windows ne remplace pas %SYSTEMROOT% dans un nom de programme : la commande
# échoue, l'installateur croit ActoGraph fermé, puis la désinstallation de
# l'ancienne version bute sur ses fichiers ouverts (« Échec de désinstallation
# des anciens fichiers d'application : 2 »). Corrigé dans electron-builder 25 :
# https://github.com/electron-userland/electron-builder/issues/8131
#
# electron-builder appelle cette macro à la place de la sienne, dans
# l'installateur et dans le désinstallateur.
#
# Tous les processus d'ActoGraph portent le nom de son exécutable : la fenêtre,
# le serveur local et les anciens ponts IA. Le nouveau pont utilise son propre
# exécutable hors du dossier d'installation et reste connecté à l'assistant.


# $R0 : 0 si l'utilisateur a encore un processus d'ActoGraph. $R2 : ce programme-ci.
!macro findActograph
  nsExec::Exec `"$SYSDIR\cmd.exe" /c tasklist /FI "PID ne $R2" /FI "USERNAME eq %USERNAME%" /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO csv | "$SYSDIR\find.exe" "${APP_EXECUTABLE_FILENAME}"`
  Pop $R0
!macroend

# Demande la fermeture (FORCE vide) ou l'impose ("/F").
!macro closeActograph FORCE
  nsExec::Exec `"$SYSDIR\cmd.exe" /c taskkill ${FORCE} /IM "${APP_EXECUTABLE_FILENAME}" /FI "PID ne $R2" /FI "USERNAME eq %USERNAME%"`
  Pop $R1
!macroend

# $R1 : une fenêtre visible d'ActoGraph, ou 0. Son contenu n'est peut-être pas
# enregistré ; le serveur local et le pont, eux, n'ont pas de fenêtre.
!macro findActographWindow
  StrCpy $R1 0
  ${do}
    FindWindow $R1 "Chrome_WidgetWin_1" "" "" $R1
    ${if} $R1 == 0
      ${exitDo}
    ${endIf}
    System::Call 'user32::IsWindowVisible(p R1) i.R3'
    ${if} $R3 != 0
      System::Call 'user32::GetWindowThreadProcessId(p R1, *i.R3)'
      System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i R3) p.R3'
      StrCpy $R4 ""
      System::Call 'kernel32::QueryFullProcessImageNameW(p R3, i 0, w.R4, *i ${NSIS_MAX_STRLEN})'
      System::Call 'kernel32::CloseHandle(p R3)'
      ${GetFileName} $R4 $R4
      ${if} $R4 == "${APP_EXECUTABLE_FILENAME}"
        ${exitDo}
      ${endIf}
    ${endIf}
  ${loop}
!macroend

!macro customCheckAppRunning
  System::Call 'kernel32::GetCurrentProcessId() i.R2'
  !insertmacro findActograph
  ${if} $R0 == 0
    ${ifNot} ${isUpdated}
      ${ifNot} ${Cmd} `MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK`
        Quit
      ${endIf}
    ${endIf}

    ${do}
      # D'abord une fermeture normale, et cinq secondes au serveur local pour
      # ranger sa base.
      !insertmacro closeActograph ""
      ${for} $R1 1 5
        Sleep 1000
        !insertmacro findActograph
        ${if} $R0 != 0
          ${exitFor}
        ${endIf}
      ${next}
      ${if} $R0 != 0
        ${exitDo}
      ${endIf}

      # Pendant un enregistrement, ActoGraph demande quoi faire : ne pas
      # l'interrompre. Une mise à jour lancée depuis ActoGraph a déjà l'accord
      # de l'utilisateur : une fenêtre restée là est figée.
      StrCpy $R1 0
      ${ifNot} ${isUpdated}
        !insertmacro findActographWindow
      ${endIf}
      ${if} $R1 == 0
        # Sans vérifier ensuite : un assistant IA peut relancer le pont aussitôt.
        # Si des fichiers restent retenus, la désinstallation réessaie cinq fois,
        # puis affiche son erreur.
        !insertmacro closeActograph "/F"
        Sleep 300
        ${exitDo}
      ${endIf}
      ${ifNot} ${Cmd} `MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY`
        Quit
      ${endIf}
    ${loop}
  ${endIf}
!macroend
