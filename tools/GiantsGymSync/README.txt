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

MACHINE ID NUMBERS
  1 to 10  = staff
  11 and up = members (given automatically when a member is registered)

ADDING STAFF AND MEMBERS (no typing on the machine)
1. In the app: Settings > Biometric > "Give Machine IDs" (staff, and once for existing members).
   New members get their number automatically.
2. Within about 2 minutes the laptop writes their name and ID into the machine.
   Staff show as "Name Gym Staff" (e.g. "Ahmed Ali Gym Staff"); long names are shortened
   to fit the machine's 24 letters.
   Staff you switch off in the app are removed from the machine. Members whose membership ended
   over 90 days ago are removed to keep space; they go back on when they renew.
3. At the machine, scan the finger once: M/OK > User Mgt. > All Users > pick the name >
   Edit > Fingerprint > press the same finger 3 times. Add a second finger as a spare.
   The app shows "Fingerprint added" after the next sync (Settings > Biometric, and on the
   member's card).
4. The fingerprint follows the membership plan: when the plan ends the laptop switches the
   member OFF on the machine (their scan is kept); when they renew it switches them back ON.
   Grace days can be set in Settings > Biometric. Machine admins are never switched off.
   If your machine ever misbehaves with this, set switch_off_expired = no in settings.ini.
5. A member's punch is a check-in in the app (Check-in section). Punching again within
   3 hours (leaving) does not count twice. If their membership has ended, reception gets an alert.
6. Machine role (version 1.5): in the app, Settings > Biometric > Staff on the machine, the
   administrator chooses Normal user or Super admin for each staff member. The laptop sets it
   on the machine at the next sync. A super admin can open the machine's menu; a normal user
   can only punch. Staff with no role chosen in the app keep the role they have on the machine.
   The app will not let you remove the last super admin.
7. Sync now (version 1.6): in the app, Settings > Biometric > Sync now. The program checks
   every 15 seconds whether you tapped it, then reads the machine straight away (new punches
   in; staff names, roles and switched-off fingerprints out) and the app shows the result.
   The app also shows when the program last checked in, so you can see it is running.
8. Machines that ignore "switched off" (version 1.7): some machines keep letting a switched-off
   member in. The app notices this by itself and the program then TAKES THE FINGERPRINT OFF the
   machine when a plan ends, keeping a copy in fingerprints.json in this folder (on this laptop
   only; it is never sent to the app). When the member renews, the fingerprint is put back: no
   new scan. Do not delete fingerprints.json. You can choose the method in the app:
   Settings > Biometric > Expired members on the machine.
   Version 1.8 checks each fingerprint was really deleted. If the machine keeps it, it tries a
   second way, and if that fails too the app shows "The machine refused to delete the fingerprint"
   next to that member. Machine admins are never changed; the app tells you which expired members
   are admins on the machine.
   Version 1.9 is gentler on the machine: it only reads fingerprints when there is work to do,
   waits one sync after a new user appears (so it never interrupts someone registering fingers),
   and unlocks the machine if an earlier sync was cut off while it showed "Working".
   Version 2.0 keeps a copy of the fingerprints before it removes anyone from the machine, so they
   go back by themselves if that person returns (no new scan). With update 069 in the app, new members
   whose plan is not entered yet, or starts later, are no longer switched off.
Machine admins made on the machine itself are not removed or switched off by the program.
To manage users on the machine yourself instead, set send_staff_to_machine = no in settings.ini.

IF SOMETHING IS WRONG
- 5-View log.bat shows what the program did.
- "could not talk to the machine": check the machine is on, the LAN cable, that the
  laptop is on the same Wi-Fi, and the IP in settings.ini.
- "sync key is not recognised": make a new key in the app and paste it in settings.ini,
  then double-click 4-Stop and 3-Start.
- To turn it off: 4-Stop automatic sync.bat

BACKUP ON THE GYM PHONE (version 2.1, needs 104_gym_phone.sql)
In the app: Settings > Biometric > Set up the phone, and follow the steps. The laptop keeps its own program and
settings; nothing changes there. The phone waits while the laptop works, takes over after about 10 quiet minutes and
stops when the laptop is back. It sends punches and adds new people to the machine. It never removes people, never
switches expired members off and never touches fingerprints: the laptop does those when it is back.
In Termux on the phone:  gym status   gym log   gym test   gym stop   gym start

UPDATING THE PROGRAM ON THE LAPTOP
1. Double-click 4-Stop automatic sync.bat.
2. Copy the new sync.py (and this README) over the old ones. Keep your settings.ini:
   it already has your sync key.
3. Double-click 2-Test connection.bat, then 3-Start automatic sync.bat.
