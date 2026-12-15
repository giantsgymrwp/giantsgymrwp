GIANTS GYM ATTENDANCE SYNC
==========================
Sends punches from the ZKTeco fingerprint machine to the Giants Gym app.
Works on a Windows laptop that is on the same Wi-Fi/router as the machine.

ONE-TIME SETUP (about 10 minutes)
1. Copy this whole GiantsGymSync folder to the laptop, e.g. to Documents.
   (Keep it there; don't run it from the download or a USB stick.)
2. Double-click 1-Install.bat
   - If Python is missing it installs it; then run 1-Install.bat once more.
3. In the app (on any phone/computer): Settings > Biometric > Connect a machine.
   Copy the sync key.
4. Open settings.ini with Notepad:
   - sync_key  = paste the key
   - device_ip = the machine's IP (machine: Menu > Comm > Ethernet)
   - comm_key  = 0 unless someone set one on the machine
   Save and close.
5. Double-click 2-Test connection.bat. It should end with "All good".
6. Double-click 3-Start automatic sync.bat. Done.

EVERY DAY
Nothing. Keep the laptop plugged in, awake (Settings > System > Power: Sleep = Never)
and on the gym Wi-Fi. If the laptop is off, punches wait on the machine and are sent
when it is back on. The app shows "Last sync ... min ago" under Settings > Biometric.

ENROLLING STAFF
Enroll each person on the machine with a User ID number (1, 2, 3 ...).
In the app, set the same number as their Machine ID (Settings > Biometric, or their
HR page). Unlinked IDs are listed in Settings > Biometric so you can link them.

IF SOMETHING IS WRONG
- 5-View log.bat shows what the program did.
- "could not talk to the machine": check the machine is on, the LAN cable, that the
  laptop is on the same Wi-Fi, and the IP in settings.ini.
- "sync key is not recognised": make a new key in the app and paste it in settings.ini,
  then double-click 4-Stop and 3-Start.
- To turn it off: 4-Stop automatic sync.bat
