#!/data/data/com.termux/files/usr/bin/bash
# Giants Gym: backup fingerprint sync on the gym phone. Run in Termux:
#   curl -sL https://giantsgymrwp.vercel.app/backup | bash
# Safe to run again (it also updates the program). Afterwards:  gym status | gym log | gym stop | gym start | gym test
main() {
  D="$HOME/GiantsGymSync"; SITE=https://giantsgymrwp.vercel.app
  case "$PREFIX" in *com.termux*) ;; *) echo "Open the Termux app on the gym phone and run this there."; return 1;; esac
  echo "Installing what the sync needs (a few minutes the first time)..."
  yes "" | pkg update -y >/dev/null 2>&1
  pkg install -y python python-pip procps </dev/null || { echo; echo "Could not install Python. Check the internet and run the command again."; return 1; }
  python -m pip install --quiet --upgrade pyzk </dev/null || { echo; echo "Could not install the fingerprint-machine library. Run the command again."; return 1; }
  mkdir -p "$D" "$HOME/.termux/boot" && cd "$D" || return 1
  curl -fsSL "$SITE/tools/GiantsGymSync/sync.py" -o sync.new && python -m py_compile sync.new && [ "$(grep -c setup_phone sync.new)" -gt 0 ] && mv sync.new sync.py \
    || { echo "Could not download the program. Check the internet and run the command again."; return 1; }

  cat > "$PREFIX/bin/gym" <<'G'
#!/data/data/com.termux/files/usr/bin/bash
cd "$HOME/GiantsGymSync" || exit 1
on() { pgrep -f "GiantsGymSync/keep.sh" >/dev/null; }
case "$1" in
  start) rm -f off stop.flag; command -v termux-wake-lock >/dev/null && termux-wake-lock
         on || nohup bash "$HOME/GiantsGymSync/keep.sh" >/dev/null 2>&1 &
         sleep 1; echo "Backup sync is ON.";;
  stop)  touch off stop.flag; sleep 3; pkill -f "GiantsGymSync/keep.sh"; pkill -f "GiantsGymSync/sync.py"; rm -f stop.flag
         command -v termux-wake-unlock >/dev/null && termux-wake-unlock; echo "Backup sync is OFF. To switch it on: gym start";;
  test)  python "$HOME/GiantsGymSync/sync.py" --test;;
  log)   tail -n 40 sync.log;;
  *)     on && echo "Backup sync is ON." || echo "Backup sync is OFF. To switch it on: gym start"; tail -n 3 sync.log 2>/dev/null;;
esac
G
  chmod +x "$PREFIX/bin/gym"
  # keeps the program running: starts it again if it ever stops by itself
  cat > keep.sh <<'K'
cd "$HOME/GiantsGymSync"
while [ ! -f off ]; do python "$HOME/GiantsGymSync/sync.py" </dev/null >/dev/null 2>&1; [ -f off ] || sleep 60; done
K
  printf '#!/data/data/com.termux/files/usr/bin/sh\n[ -f "$HOME/GiantsGymSync/off" ] || gym start\n' > "$HOME/.termux/boot/giants-gym"; chmod +x "$HOME/.termux/boot/giants-gym"
  touch "$HOME/.bashrc"; grep -q "gym start" "$HOME/.bashrc" || echo '[ -f "$HOME/GiantsGymSync/off" ] || gym start   # Giants Gym backup sync' >> "$HOME/.bashrc"

  gym stop >/dev/null 2>&1
  if python sync.py --setup-phone </dev/tty; then gym start; echo; echo "Finished. You can leave Termux now (press Home; don't swipe it away)."
  else rm -f off; echo; echo "Not finished yet. Fix the problem above, then run the same command again."; return 1; fi
}
main
