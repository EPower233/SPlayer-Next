; 只添加“打开方式”候选项，不改扩展名默认值。列表与 SUPPORTED_AUDIO_EXTENSIONS 同步。
!macro SPlayerNcmAudioTypes ACTION
  !insertmacro ${ACTION} mp3
  !insertmacro ${ACTION} flac
  !insertmacro ${ACTION} wav
  !insertmacro ${ACTION} ogg
  !insertmacro ${ACTION} oga
  !insertmacro ${ACTION} m4a
  !insertmacro ${ACTION} aac
  !insertmacro ${ACTION} opus
  !insertmacro ${ACTION} wma
  !insertmacro ${ACTION} ape
  !insertmacro ${ACTION} alac
  !insertmacro ${ACTION} dsf
  !insertmacro ${ACTION} dff
  !insertmacro ${ACTION} m4b
!macroend

!macro SPlayerNcmAddType EXT
  WriteRegNone SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "SPlayerNCM.Audio"
!macroend

!macro SPlayerNcmRemoveType EXT
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "SPlayerNCM.Audio"
!macroend

!macro SPlayerNcmRegisterOpenWith
  WriteRegStr SHELL_CONTEXT "Software\Classes\SPlayerNCM.Audio" "" "SPlayer NCM"
  WriteRegStr SHELL_CONTEXT "Software\Classes\SPlayerNCM.Audio\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\SPlayerNCM.Audio\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  !insertmacro SPlayerNcmAudioTypes SPlayerNcmAddType
!macroend

!macro SPlayerNcmRemoveOpenWith
  !insertmacro SPlayerNcmAudioTypes SPlayerNcmRemoveType
  DeleteRegKey SHELL_CONTEXT "Software\Classes\SPlayerNCM.Audio"
!macroend
