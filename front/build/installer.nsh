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
# le serveur local, et le pont lancé par un assistant IA, qui reste ouvert quand
# ActoGraph se ferme.

# 0 dans RESULT si l'utilisateur a encore un processus d'ActoGraph.
!macro findActograph RESULT
  nsExec::Exec `"$SYSDIR\cmd.exe" /c tasklist /FI "USERNAME eq %USERNAME%" /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO csv | "$SYSDIR\find.exe" "${APP_EXECUTABLE_FILENAME}"`
  Pop ${RESULT}
!macroend

!macro closeActograph FORCE
  nsExec::Exec `"$SYSDIR\cmd.exe" /c taskkill ${FORCE} /IM "${APP_EXECUTABLE_FILENAME}" /FI "USERNAME eq %USERNAME%"`
  Pop $R1
!macroend

# Laisse à ActoGraph jusqu'à cinq secondes pour finir.
!macro waitForActograph
  ${for} $R1 1 5
    Sleep 1000
    !insertmacro findActograph $R0
    ${if} $R0 != 0
      ${exitFor}
    ${endIf}
  ${next}
!macroend

!macro customCheckAppRunning
  !insertmacro findActograph $R0
  ${if} $R0 == 0
    ${ifNot} ${isUpdated}
      ${ifNot} ${Cmd} `MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK`
        Quit
      ${endIf}
    ${endIf}

    ${do}
      # D'abord une fermeture normale : le serveur local range sa base.
      !insertmacro closeActograph ""
      !insertmacro waitForActograph
      ${if} $R0 == 0
        # Le pont n'a pas de fenêtre à fermer, une application figée ne répond pas.
        !insertmacro closeActograph "/F"
        !insertmacro waitForActograph
      ${endIf}
      ${if} $R0 != 0
        ${exitDo}
      ${endIf}
      ${ifNot} ${Cmd} `MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY`
        Quit
      ${endIf}
    ${loop}
  ${endIf}
!macroend
