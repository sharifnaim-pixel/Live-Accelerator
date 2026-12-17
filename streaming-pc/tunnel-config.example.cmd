rem Copy this file to tunnel-config.cmd (ignored by git) and fill in the stream server.
rem SSH login of the server: the tunnel user "stream" @ the server address (or a Host name from %USERPROFILE%\.ssh\config)
set TAQAT_SERVER=stream@SERVER_IP
rem The key of this device; its .pub is added in the dashboard (الإعدادات والأمان ← أجهزة البث)
set TAQAT_SSH_OPTS=-i "%USERPROFILE%\.ssh\taqat_stream"
rem Local port OBS sends to (OBS server: rtmp://127.0.0.1:19350/)
set TAQAT_LOCAL_PORT=19350
