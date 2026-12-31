"""
Giants Gym Attendance Sync
Reads punches from the ZKTeco fingerprint machine (K50 and similar) over the gym network
and sends them to the Giants Gym app. Runs quietly in the background on the reception laptop.

It also writes the staff list from the app into the machine (name + Machine ID), so names are never
typed on the machine: only the fingerprint is scanned there. Staff switched off in the app are removed.

  py sync.py --test   check the machine and the app connection, then stop
  py sync.py --once   send new punches once, then stop
  py sync.py          keep running: send new punches every few minutes (what Windows starts)
  py sync.py --stop   ask the running copy to stop

On the gym phone (Termux) the same file runs as a BACKUP (backup = yes in settings.ini, made by --setup-phone):
it waits while the laptop is working, takes over about 10 minutes after the laptop goes quiet, and stops when the
laptop is back. As a backup it only sends punches and adds new people to the machine. It never removes anyone,
never switches anyone off and never touches fingerprints or the machine's clock: those jobs stay with the laptop.
"""
import base64, configparser, datetime as dt, json, logging, logging.handlers, os, socket, sys, time, urllib.error, urllib.request

VERSION = '2.1'
HERE = os.path.dirname(os.path.abspath(__file__))
CFG_PATH = os.path.join(HERE, 'settings.ini')
STATE_PATH = os.path.join(HERE, 'state.json')
STOP_FLAG = os.path.join(HERE, 'stop.flag')
FP_BACKUP = os.path.join(HERE, 'fingerprints.json')   # fingerprints taken off the machine, kept here to put back on renewal
LOCK_PORT = 47031          # stops two copies running at once

log = logging.getLogger('sync')


def setup_log(console):
    log.setLevel(logging.INFO)
    fh = logging.handlers.RotatingFileHandler(os.path.join(HERE, 'sync.log'), maxBytes=1_000_000, backupCount=3, encoding='utf-8')
    fh.setFormatter(logging.Formatter('%(asctime)s  %(message)s', '%d %b %Y %H:%M:%S'))
    log.addHandler(fh)
    if console:
        ch = logging.StreamHandler(sys.stdout)
        ch.setFormatter(logging.Formatter('%(message)s'))
        log.addHandler(ch)


def load_cfg():
    c = configparser.ConfigParser()
    if not c.read(CFG_PATH, encoding='utf-8'):
        raise SystemExit('settings.ini is missing. Put it in the same folder as sync.py.')
    g = lambda s, k, d=None: c.get(s, k, fallback=d).strip()
    cfg = {
        'backup': g('sync', 'backup', 'no').lower() in ('yes', 'true', '1'),
        'ip': g('machine', 'device_ip', '192.168.1.201'),
        'port': int(g('machine', 'port', '4370') or 4370),
        'comm_key': int(g('machine', 'comm_key', '0') or 0),
        'udp': g('machine', 'force_udp', 'no').lower() in ('yes', 'true', '1'),
        'key': g('app', 'sync_key', ''),
        'server': g('app', 'server', '').rstrip('/'),
        'public_key': g('app', 'public_key', ''),
        'every': max(1, int(g('sync', 'every_minutes', '2') or 2)),
        'tz': g('sync', 'timezone_offset', '+05:00'),
        'first_days': int(g('sync', 'first_sync_days', '31') or 31),
        'set_clock': g('sync', 'set_machine_clock', 'yes').lower() in ('yes', 'true', '1'),
        'push_users': g('sync', 'send_staff_to_machine', 'yes').lower() in ('yes', 'true', '1'),
        'switch_off': g('sync', 'switch_off_expired', 'yes').lower() in ('yes', 'true', '1'),
    }
    if not cfg['key'] or 'PASTE' in cfg['key'].upper():
        raise SystemExit('Add your sync key to settings.ini (Settings > Biometric > Connect a machine in the app).')
    return cfg


def tzinfo(offset):
    sign = -1 if offset.startswith('-') else 1
    h, m = (offset.lstrip('+-') + ':00').split(':')[:2]
    return dt.timezone(sign * dt.timedelta(hours=int(h), minutes=int(m)))


def load_state():
    try:
        with open(STATE_PATH, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {}


def save_state(s):
    tmp = STATE_PATH + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(s, f)
    os.replace(tmp, STATE_PATH)


USER_ADMIN = 14
FP_EVERY = 1800            # re-count fingerprints every 30 minutes (or right after a change / Sync now): it is slow on the machine
_fp_cache = {'at': 0, 'map': None, 'n_users': -1, 'seen_n': None}


STAFF_SUFFIX = ' Gym Staff'   # staff show as "Ahmed Ali Gym Staff" on the machine
NAME_MAX = 24


def machine_name(n, staff=False):
    """The K50 shows plain English letters only, up to 24 characters. Staff get "Gym Staff" at the end."""
    n = ' '.join(''.join(ch for ch in str(n or '') if 32 <= ord(ch) < 127).split())
    if not staff:
        return n[:NAME_MAX] or 'Member'
    room = NAME_MAX - len(STAFF_SUFFIX)
    if len(n) > room:
        w = n.split()
        short = '%s %s' % (w[0], w[-1][0]) if len(w) > 1 else n       # "Muhammad Usama Khan" -> "Muhammad K"
        n = short if len(short) <= room else w[0][:room] if w else ''
    return (n or 'Staff') + STAFF_SUFFIX


DISABLED = 1               # lowest bit of "privilege" on ZKTeco machines = user switched off
SUPER_ADMIN = 14           # ZKTeco "super admin" (can open the machine's menu)


def is_plain(u):
    """A normal user (not an admin / enroller): the only kind this program changes."""
    return (u.privilege or 0) & ~DISABLED == 0


def add_new_people(conn, roster):
    """Backup only: put people the machine doesn't have yet on it, so they can scan a finger. Changes nobody else."""
    users = conn.get_users() or []
    have, next_uid, added = {str(u.user_id).strip() for u in users}, max([u.uid for u in users] + [0]) + 1, []
    todo = [r for r in roster.get('users') or [] if str(r.get('id', '')).isdigit() and r.get('on', True) and str(int(r['id'])) not in have]
    if not todo:
        return added
    conn.disable_device()
    try:
        for r in todo:
            uid_s = str(int(r['id']))
            name = machine_name(r.get('name'), r.get('staff', int(uid_s) <= 10))
            conn.set_user(uid=next_uid, name=name, privilege=0, password='', group_id='', user_id=uid_s, card=0)
            added.append('%s (%s)' % (name, uid_s))
            next_uid += 1
    finally:
        try:
            conn.enable_device()
        except Exception:
            pass
    return added


_IGNORED = set()   # machine IDs whose switch-off this machine drops: don't rewrite them every sync (it locks the screen)


def apply_roster(conn, roster, switch_off=True):
    """Make the machine's user list match the app. Returns (changes, users on machine)."""
    users = conn.get_users() or []
    by_id = {str(u.user_id).strip(): u for u in users}
    next_uid = max([u.uid for u in users] + [0]) + 1
    changes = {'added': [], 'renamed': [], 'removed': [], 'switched_off': [], 'switched_on': [], 'made_admin': [], 'made_user': []}
    # (machine ID, name, on?, admin?)  admin: True = super admin, False = normal user, None = leave as it is
    want = [(str(int(r['id'])), machine_name(r.get('name'), r.get('staff', int(r['id']) <= 10)), bool(r.get('on', True)) or not switch_off,
             r.get('admin') if r.get('staff') else None)
            for r in roster.get('users') or [] if str(r.get('id', '')).isdigit()]

    def target(u, on, admin):
        """The privilege this user should have on the machine."""
        cur = (u.privilege or 0) if u is not None else 0
        if admin is True:
            return SUPER_ADMIN
        if admin is False or u is None or is_plain(u):
            return 0 if on else DISABLED
        return cur                                   # an admin made on the machine, no choice in the app
    remove = [str(int(i)) for i in roster.get('remove') or [] if str(i).isdigit()]

    def needs(w):
        u = by_id.get(w[0])
        if w[2]:
            _IGNORED.discard(w[0])
        elif w[0] in _IGNORED and u is not None and (u.name or '').strip() == w[1] and is_plain(u):
            return False                  # the machine won't keep "switched off"; its fingerprint is taken off instead
        if u is None:
            return True
        if (u.name or '').strip() != w[1]:
            return True
        return target(u, w[2], w[3]) != (u.privilege or 0)
    todo = [w for w in want if needs(w)] + [i for i in remove if i in by_id and is_plain(by_id[i])]
    if not todo:
        return changes, users
    conn.disable_device()          # machine shows "working" for a moment; nobody can punch mid-write
    try:
        for uid_s, name, on, admin in want:
            u = by_id.get(uid_s)
            if u is None:
                priv = target(None, on, admin)
                conn.set_user(uid=next_uid, name=name, privilege=priv, password='', group_id='', user_id=uid_s, card=0)
                changes['added'].append('%s (%s)%s%s' % (name, uid_s, '' if on else ' - off', ' - super admin' if priv == SUPER_ADMIN else ''))
                next_uid += 1
                continue
            old = u.privilege or 0
            priv = target(u, on, admin)
            renamed = (u.name or '').strip() != name
            if renamed or priv != old:
                # same slot, same fingerprints; only name / on-off / role change
                conn.set_user(uid=u.uid, name=name, privilege=priv, password=u.password or '',
                              group_id=u.group_id or '', user_id=uid_s, card=u.card or 0)
                if renamed:
                    changes['renamed'].append('%s (%s)' % (name, uid_s))
                if priv != old:
                    if priv == SUPER_ADMIN:
                        changes['made_admin'].append('%s (%s)' % (name, uid_s))
                    elif not is_plain(u):
                        changes['made_user'].append('%s (%s)' % (name, uid_s))
                    else:
                        changes['switched_on' if on else 'switched_off'].append('%s (%s)' % (name, uid_s))
        gone = [by_id[i] for i in remove if i in by_id and is_plain(by_id[i])]
        if gone:
            # keep a copy of their fingerprints on this laptop first, so they can go back if the person returns
            try:
                bak, uids = load_fp_backup(), {u.uid: str(u.user_id).strip() for u in gone}
                for f in conn.get_templates() or []:
                    if f.uid in uids:
                        bak.setdefault(uids[f.uid], [])
                        if not any(x['fid'] == f.fid for x in bak[uids[f.uid]]):
                            bak[uids[f.uid]].append({'fid': f.fid, 'valid': f.valid, 't': base64.b64encode(f.template).decode('ascii')})
                save_fp_backup(bak)
            except Exception as e:
                log.info('Could not keep a copy of the fingerprints before removing: %s', e)
        for uid_s in remove:
            u = by_id.get(uid_s)
            if u is not None and is_plain(u):
                conn.delete_user(uid=u.uid)
                changes['removed'].append('%s (%s)' % ((u.name or '').strip(), uid_s))
    finally:
        try:
            conn.enable_device()
        except Exception:
            pass
    return changes, conn.get_users() or []


def load_fp_backup():
    try:
        with open(FP_BACKUP, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {}


def save_fp_backup(d):
    tmp = FP_BACKUP + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(d, f)
    os.replace(tmp, FP_BACKUP)


def park_fingers(conn, roster, switch_off=True):
    """For machines that keep letting a switched-off member in: take an expired member's fingerprints off
    the machine (a copy is kept in fingerprints.json on this laptop, never sent anywhere) and put them back
    when they renew. Staff and machine admins are never touched. Returns {'parked': [...], 'restored': [...]}."""
    out = {'parked': [], 'restored': [], 'failed': {}, 'skipped': {}}
    method = roster.get('off_method') or 'mark'
    bak = load_fp_backup()
    if (method != 'remove' or not switch_off) and not bak:
        return out
    try:
        from zk.finger import Finger
    except ImportError:
        return out
    wanted = {}
    for r in roster.get('users') or []:
        if str(r.get('id', '')).isdigit() and not r.get('staff') and int(r['id']) > 10:
            wanted[str(int(r['id']))] = (bool(r.get('on', True)) or not switch_off, (r.get('name') or '').strip())
    users = conn.get_users() or []
    by_id = {str(u.user_id).strip(): u for u in users}
    # Downloading every fingerprint is slow on the machine and locks its screen, so only do it when the
    # last count shows an expired member still has fingers, or a renewed member's copy needs to go back.
    counts = _fp_cache['map']
    if counts is not None:
        need = False
        for uid_s, (on, name) in wanted.items():
            u = by_id.get(uid_s)
            if u is None or not is_plain(u):
                continue
            if (not on and method == 'remove' and switch_off and counts.get(u.uid, 0) > 0) or (on and uid_s in bak):
                need = True
                break
        if not need:
            for uid_s, (on, name) in wanted.items():
                u = by_id.get(uid_s)
                if u is not None and not is_plain(u) and not on and switch_off:
                    out['skipped'][uid_s] = 'admin'
            return out
    temps = {}
    for f in conn.get_templates() or []:
        temps.setdefault(f.uid, []).append(f)
    _fp_cache.update(at=time.time(), map={k: len(v) for k, v in temps.items()}, n_users=len(users))
    todo = []
    for uid_s, (on, name) in wanted.items():
        u = by_id.get(uid_s)
        if u is None:
            continue
        if not is_plain(u):
            if not on and switch_off:
                out['skipped'][uid_s] = 'admin'      # admins on the machine are never changed by this program
            continue
        has = temps.get(u.uid, [])
        if not on and method == 'remove' and switch_off and has:
            todo.append(('park', uid_s, u, has, name))
        elif on and not has and uid_s in bak:
            todo.append(('restore', uid_s, u, None, name))
        elif has and uid_s in bak:
            del bak[uid_s]                       # scanned again on the machine: the old copy isn't needed
    if not todo:
        save_fp_backup(bak) if os.path.exists(FP_BACKUP) else None
        return out
    conn.disable_device()
    try:
        for kind, uid_s, u, has, name in todo:
            if kind == 'park':
                bak[uid_s] = [{'fid': f.fid, 'valid': f.valid, 't': base64.b64encode(f.template).decode('ascii')} for f in has]
                save_fp_backup(bak)              # the copy is safely on the laptop before anything is deleted
                for f in has:
                    try:
                        conn.delete_user_template(uid=u.uid, temp_id=f.fid)
                    except Exception as e:
                        out['failed'][uid_s] = 'delete: %s' % str(e)[:80]
                out['parked'].append('%s (%s)' % (name, uid_s))
            else:
                fingers = [Finger(u.uid, x['fid'], x['valid'], base64.b64decode(x['t'])) for x in bak[uid_s]]
                conn.save_user_template(u, fingers)
                del bak[uid_s]
                save_fp_backup(bak)
                out['restored'].append('%s (%s)' % (name, uid_s))
        # check the machine really let go of the fingerprints; some firmware ignores "delete fingerprint"
        parked = [t for t in todo if t[0] == 'park']
        if parked:
            left = {f.uid for f in (conn.get_templates() or [])}
            for kind, uid_s, u, has, name in parked:
                if u.uid not in left:
                    out['failed'].pop(uid_s, None)
                    continue
                try:                             # second way: delete the user (takes the fingers with it) and add them back, same ID and name
                    conn.delete_user(uid=u.uid)
                    conn.set_user(uid=u.uid, name=u.name or '', privilege=u.privilege or 0, password=u.password or '',
                                  group_id=u.group_id or '', user_id=str(u.user_id), card=u.card or 0)
                except Exception as e:
                    out['failed'][uid_s] = 'refused: %s' % str(e)[:80]
            left = {f.uid for f in (conn.get_templates() or [])}
            for kind, uid_s, u, has, name in parked:
                if u.uid in left:
                    out['failed'].setdefault(uid_s, 'machine kept the fingerprint')
                    out['parked'].remove('%s (%s)' % (name, uid_s))
                else:
                    out['failed'].pop(uid_s, None)
    finally:
        try:
            conn.enable_device()
        except Exception:
            pass
    return out


class _Backup(Exception):
    """Backup mode: the rest of the laptop's jobs are skipped."""


def read_machine(cfg, roster=None, force_fp=False):
    """Connect to the machine, update its staff list (if roster given) and return (punches, info).
    Punches are (user_id, naive local datetime, status)."""
    try:
        from zk import ZK
    except ImportError:
        raise SystemExit('The "pyzk" package is missing. ' + ('Run the setup command again.' if cfg['backup'] else 'Double-click 1-Install.bat first.'))
    zk = ZK(cfg['ip'], port=cfg['port'], timeout=15, password=cfg['comm_key'], force_udp=cfg['udp'], ommit_ping=True)
    conn = zk.connect()
    try:
        conn.enable_device()       # if an earlier sync was cut off mid-write, the machine stays locked until this
    except Exception:
        pass
    info = {'app_version': VERSION, 'laptop': socket.gethostname()}
    try:
        for k, fn in (('sn', 'get_serialnumber'), ('firmware', 'get_firmware_version'), ('device_name', 'get_device_name')):
            try:
                info[k] = str(getattr(conn, fn)())
            except Exception:
                pass
        try:
            mt = conn.get_time()
            drift = (mt - dt.datetime.now()).total_seconds()
            info['clock_drift_s'] = round(drift)
            if cfg['set_clock'] and not cfg['backup'] and abs(drift) > 60:
                conn.set_time(dt.datetime.now())
                log.info('Machine clock was %+d seconds off; set it to the laptop time.', round(drift))
        except Exception:
            pass
        # staff list: app -> machine, then report back who is on it and who has a fingerprint
        try:
            if cfg['backup']:
                # no list of people in the report: the app keeps showing the laptop's, which knows about kept fingerprints
                info['backup'] = True
                if roster is not None:
                    info['roster_changes'] = {'added': add_new_people(conn, roster)}
                    if info['roster_changes']['added']:
                        log.info('Added to machine: %s', ', '.join(info['roster_changes']['added'][:40]))
                raise _Backup()
            users = None
            if roster is not None:
                changes, users = apply_roster(conn, roster, cfg.get('switch_off', True))
                # did the machine keep the switch-off? (some firmware quietly drops it)
                now_users = {str(u.user_id).strip(): u for u in users}
                ignored = [c.rsplit('(', 1)[-1].rstrip(')') for c in changes['switched_off']]
                ignored = [i for i in ignored if i in now_users and not ((now_users[i].privilege or 0) & DISABLED)]
                _IGNORED.update(ignored)
                if _IGNORED:
                    info['off_ignored'] = sorted(_IGNORED)
                if ignored:
                    log.info('The machine did not keep the switch-off for %d member(s); the app will take their fingerprints off instead.', len(ignored))
                try:
                    pk = park_fingers(conn, roster, cfg.get('switch_off', True))
                    changes['fingers_off'], changes['fingers_back'] = pk['parked'], pk['restored']
                    info['park_failed'], info['park_skipped'] = pk['failed'], pk['skipped']
                    if pk['failed']:
                        log.info('Could not take the fingerprint off for %d member(s): %s', len(pk['failed']),
                                 ', '.join('%s (%s)' % (k, v) for k, v in list(pk['failed'].items())[:20]))
                    if pk['parked'] or pk['restored']:
                        users = conn.get_users() or []
                except Exception as e:
                    info['park_error'] = str(e)[:200]
                    log.info('Could not take fingerprints off / put them back: %s', e)
                info['roster_changes'] = changes
                info['off_method'] = roster.get('off_method') or 'mark'
                for k, label in (('added', 'Added to machine'), ('renamed', 'Renamed on machine'), ('removed', 'Removed from machine'),
                                 ('switched_off', 'Switched off (membership ended)'), ('switched_on', 'Switched on again (renewed)'),
                                 ('made_admin', 'Made super admin'), ('made_user', 'Made normal user'),
                                 ('fingers_off', 'Fingerprint taken off, copy kept on this laptop (membership ended)'),
                                 ('fingers_back', 'Fingerprint put back (renewed)')):
                    if changes.get(k):
                        log.info('%s (%d): %s', label, len(changes[k]), ', '.join(changes[k][:40]) + (' ...' if len(changes[k]) > 40 else ''))
            if users is None:
                users = conn.get_users() or []
            rc = info.get('roster_changes', {})
            changed = roster is not None and any(rc.get(k) for k in ('added', 'removed', 'fingers_off', 'fingers_back'))
            # a new user on the machine: recount on the NEXT sync, so we don't download while someone is still registering fingers
            new_n = _fp_cache['n_users'] != len(users)
            settled = new_n and _fp_cache.get('seen_n') == len(users)
            if new_n and not settled:
                _fp_cache['seen_n'] = len(users)
            if force_fp or changed or _fp_cache['map'] is None or time.time() - _fp_cache['at'] > FP_EVERY or settled:
                fp = {}
                try:
                    for f in conn.get_templates() or []:
                        fp[f.uid] = fp.get(f.uid, 0) + 1
                    _fp_cache.update(at=time.time(), map=fp, n_users=len(users))
                except Exception:
                    fp = None
            else:
                fp = _fp_cache['map']
            kept = load_fp_backup()
            info['users'] = [{'id': int(str(u.user_id).strip()), 'name': (u.name or '').strip(),
                              'fp': (fp.get(u.uid, 0) if fp is not None else None), 'admin': not is_plain(u),
                              'off': bool((u.privilege or 0) & DISABLED) and is_plain(u),
                              'kept': str(u.user_id).strip() in kept and (fp is None or fp.get(u.uid, 0) == 0)}
                             for u in users if str(u.user_id).strip().isdigit()][:1000]
            info['switch_off_setting'] = bool(cfg.get('switch_off', True))
            info['fingers_kept'] = len(kept)
        except _Backup:
            pass
        except Exception as e:
            info['roster_error'] = str(e)[:200]
            log.info('Could not update the staff list on the machine: %s', e)
        atts = conn.get_attendance() or []
        info['records_on_machine'] = len(atts)
        punches = []
        for a in atts:
            uid = str(getattr(a, 'user_id', '') or '').strip()
            if not uid.isdigit() or not getattr(a, 'timestamp', None):
                continue
            punches.append((int(uid), a.timestamp, getattr(a, 'punch', getattr(a, 'status', None))))
        return punches, info
    finally:
        try:
            conn.disconnect()
        except Exception:
            pass


def rpc(cfg, fn, payload):
    body = json.dumps(payload).encode('utf-8')
    req = urllib.request.Request(cfg['server'] + '/rest/v1/rpc/' + fn, data=body, method='POST', headers={
        'apikey': cfg['public_key'], 'Content-Type': 'application/json', 'Accept': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode('utf-8') or '{}')
    except urllib.error.HTTPError as e:
        txt = e.read().decode('utf-8', 'replace')
        try:
            msg = json.loads(txt).get('message') or txt
        except Exception:
            msg = txt
        if fn in msg and ('find' in msg or 'schema cache' in msg):
            msg = 'The app is not ready yet: run %s in Supabase.' % ('043_bio_roster.sql' if fn == 'bio_roster' else '038_biometric.sql')
        raise RuntimeError(msg.strip()[:300])


def post(cfg, punches, info):
    return rpc(cfg, 'bio_upload', {'p_key': cfg['key'], 'p_punches': punches, 'p_info': info})


POLL = {'ok': True, 'go': True}


def poll(cfg):
    """Ask the app whether someone tapped Sync now (Settings > Biometric). False if not, or if the app can't do it yet."""
    if not POLL['ok']:
        return False
    try:
        r = rpc(cfg, 'bio_poll', {'p_key': cfg['key']})
        POLL['go'] = bool(r.get('go', not cfg['backup']))      # a backup only works when the app says it's its turn
        return bool(r.get('sync'))
    except Exception as e:
        if cfg['backup']:
            POLL['go'] = False
            if 'not connected' in str(e):
                open(os.path.join(HERE, 'off'), 'w').close()      # don't keep trying
                log.info('This phone was disconnected in the app. Backup sync is off.')
                raise SystemExit('This phone was disconnected in the app. Run the setup command again to connect it.')
            return False
        if 'bio_poll' in str(e) or 'not ready' in str(e):
            POLL['ok'] = False          # the app doesn't have 059 yet: stop asking
            log.info('Sync now from the app is not switched on yet (run 059_bio_sync_now.sql in Supabase).')
        return False


def report_done(cfg, result):
    try:
        rpc(cfg, 'bio_sync_done', {'p_key': cfg['key'], 'p_result': result})
    except Exception as e:
        log.info('Could not tell the app the sync is done: %s', e)


def get_roster(cfg):
    """Staff list from the app, or None if switched off / not available (punches still sync)."""
    if not cfg['push_users']:
        return None
    try:
        return rpc(cfg, 'bio_roster', {'p_key': cfg['key']})
    except Exception as e:
        log.info('Could not get the staff list from the app: %s', e)
        return None


def sync_once(cfg, state, test=False, force_fp=False):
    tz = tzinfo(cfg['tz'])
    punches, info = read_machine(cfg, get_roster(cfg), force_fp=force_fp)
    last = state.get('last')
    if last:
        since = dt.datetime.fromisoformat(last) - dt.timedelta(minutes=10)   # small overlap; the app ignores repeats
    else:
        since = dt.datetime.now() - dt.timedelta(days=cfg['first_days'])
    new = sorted([p for p in punches if p[1] >= since], key=lambda p: p[1])
    info['laptop_time'] = dt.datetime.now(tz).isoformat(timespec='seconds')
    if test:
        new = new[-20:]
    total = {'new': 0, 'matched': 0, 'checkins': 0, 'unknown_ids': set()}
    batches = [new[i:i + 500] for i in range(0, len(new), 500)] or [[]]
    for b in batches:
        res = post(cfg, [{'id': uid, 't': t.replace(tzinfo=tz).isoformat(timespec='seconds'), 's': s} for uid, t, s in b], info)
        total['new'] += res.get('new', 0)
        total['matched'] += res.get('matched', 0)
        total['checkins'] += res.get('checkins', 0)
        total['unknown_ids'].update(res.get('unknown_ids') or [])
        if b and not test:
            state['last'] = b[-1][1].isoformat(timespec='seconds')
            save_state(state)
    return punches, new, total, info


def run_test(cfg):
    print('Giants Gym Attendance Sync %s - connection test\n' % VERSION)
    print('1. Machine at %s:%s ...' % (cfg['ip'], cfg['port']))
    roster = get_roster(cfg)
    try:
        punches, info = read_machine(cfg, roster)
    except SystemExit:
        raise
    except Exception as e:
        print('   PROBLEM: could not talk to the machine (%s).' % e)
        print('   Check: machine switched on, LAN cable in, this %s on the same Wi-Fi,' % ('phone' if cfg['backup'] else 'laptop'))
        print('   device_ip in settings.ini matches Menu > Comm > Ethernet on the machine,')
        print('   and comm_key matches Menu > Comm > PC Connection.')
        return False
    print('   OK  serial %s, %d punches stored on the machine' % (info.get('sn', '?'), len(punches)))
    if 'clock_drift_s' in info:
        print('   Machine clock is %+d s from the laptop%s' % (info['clock_drift_s'], ' (will be corrected)' if abs(info['clock_drift_s']) > 60 and cfg['set_clock'] else ''))
    if roster is None:
        print('   Staff list: not sent (%s)' % ('switched off in settings.ini' if not cfg['push_users'] else 'could not get it from the app; see above'))
    else:
        ch = info.get('roster_changes') or {}
        us_r = roster.get('users') or []
        print('   From the app: %d staff (IDs 1-10) and %d members (IDs 11+)' % (sum(1 for u in us_r if int(u['id']) <= 10), sum(1 for u in us_r if int(u['id']) > 10)))
        for k, label in (('added', 'Added'), ('renamed', 'Renamed'), ('removed', 'Removed'), ('switched_off', 'Switched off (membership ended)'), ('switched_on', 'Switched on (renewed)'), ('made_admin', 'Made super admin'), ('made_user', 'Made normal user')):
            if ch.get(k):
                print('     %s (%d): %s' % (label, len(ch[k]), ', '.join(ch[k][:15]) + (' ...' if len(ch[k]) > 15 else '')))
        if info.get('roster_error'):
            print('   PROBLEM writing the staff list: %s' % info['roster_error'])
    us = info.get('users') or []
    if us:
        nofp = [u['name'] or str(u['id']) for u in us if u.get('fp') == 0 and not u.get('admin')]
        n_off = sum(1 for u in us if u.get('off'))
        if n_off:
            print('   %d member(s) switched off because their membership has ended' % n_off)
        print('   %d people on the machine%s' % (len(us), ('; %d still need a fingerprint, e.g. %s' % (len(nofp), ', '.join(nofp[:10]))) if nofp else ''))
    ids = sorted({p[0] for p in punches})
    if ids:
        print('   User IDs that have punched: %s' % ', '.join(map(str, ids[:30])) + (' ...' if len(ids) > 30 else ''))
    print('\n2. Giants Gym app ...')
    try:
        _, sent, total, _ = sync_once(cfg, {}, test=True)
    except Exception as e:
        print('   PROBLEM: %s' % e)
        print('   Check there is internet, and that sync_key in settings.ini is the key from the app.')
        return False
    print('   OK  sent the latest %d punches (%d new in the app)' % (len(sent), total['new']))
    if total.get('checkins'):
        print('   %d member check-in(s) made from fingerprints' % total['checkins'])
    if total['unknown_ids']:
        print('   Note: IDs %s are not linked to anyone yet. Link them in the app: Settings > Biometric.' % ', '.join(map(str, sorted(total['unknown_ids']))))
    print('\nAll good.' + ('' if cfg['backup'] else ' Now double-click 3-Start automatic sync.bat'))
    return True


def single_instance():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(('127.0.0.1', LOCK_PORT))
        s.listen(1)
        return s
    except OSError:
        return None


def run_forever(cfg):
    lock = single_instance()
    if not lock:
        log.info('Already running; this copy will close.')
        sys.exit(3)
    if os.path.exists(STOP_FLAG):
        os.remove(STOP_FLAG)
    log.info('Started (version %s). Checking the machine every %d min.', VERSION, cfg['every'])
    state, fails, asked, working = load_state(), 0, poll(cfg), None
    while True:
        if cfg['backup']:
            if working != POLL['go']:
                working = POLL['go']
                log.info('The laptop is quiet: this phone is sending attendance now.' if working else 'Waiting. The laptop is doing the sync.')
            if not working:
                for _ in range(30):
                    if os.path.exists(STOP_FLAG):
                        os.remove(STOP_FLAG)
                        log.info('Stopped.')
                        return
                    time.sleep(1)
                asked = poll(cfg)
                continue
        if asked:
            log.info('Sync now was tapped in the app.')
        try:
            punches, new, total, info = sync_once(cfg, state, force_fp=asked)
            if total['new'] or fails or asked:
                log.info('Sent %d new punch(es) (%d staff, %d member check-ins)%s.', total['new'], total['matched'], total['checkins'],
                         ('; not linked: IDs ' + ', '.join(map(str, sorted(total['unknown_ids'])))) if total['unknown_ids'] else '')
            if asked:
                report_done(cfg, {'ok': True, 'new': total['new'], 'staff': total['matched'], 'checkins': total['checkins'],
                                  'users': len(info.get('users') or []), 'records': info.get('records_on_machine'),
                                  'roster_changes': info.get('roster_changes'), 'roster_error': info.get('roster_error'),
                                  'version': VERSION, 'laptop': info.get('laptop')})
            fails = 0
        except SystemExit as e:
            log.info('Stopped: %s', e)
            return
        except Exception as e:
            fails += 1
            if asked:
                report_done(cfg, {'ok': False, 'error': str(e)[:300], 'version': VERSION})
            if fails in (1, 5) or fails % 30 == 0:
                log.info('Could not sync (try %d): %s. Punches stay on the machine and go later.', fails, e)
        asked = False
        wait = cfg['every'] * 60 * (1 if fails < 5 else 2)
        for i in range(wait):
            if os.path.exists(STOP_FLAG):
                os.remove(STOP_FLAG)
                log.info('Stopped by 4-Stop automatic sync.')
                return
            if i % 15 == 14 and poll(cfg):     # every 15 seconds: did someone tap Sync now?
                asked = True
                break
            if cfg['backup'] and not POLL['go']:
                break
            time.sleep(1)


# ---------- the gym phone (Termux) ----------
SERVER = 'https://jvqrkimwvlfqkeopsdbl.supabase.co'
PUBLIC_KEY = 'sb_publishable_-nqMsILciKpT58sdfOhF4Q_x8PkKGyu'


def port_open(ip, port=4370, wait=0.6):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(wait)
    try:
        return s.connect_ex((ip, port)) == 0
    finally:
        s.close()


def find_machine():
    """Look for the fingerprint machine on this Wi-Fi: the usual address first, then every address near this phone's."""
    from concurrent.futures import ThreadPoolExecutor
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('192.168.1.1', 9))            # sends nothing; only shows which address this phone has
        me = s.getsockname()[0]
    except OSError:
        me = '192.168.1.1'
    finally:
        s.close()
    nets = ['192.168.1.'] + ([me.rsplit('.', 1)[0] + '.'] if not me.startswith('192.168.1.') else [])
    ips = ['192.168.1.201'] + [n + str(i) for n in nets for i in range(1, 255) if n + str(i) != '192.168.1.201']
    with ThreadPoolExecutor(64) as ex:
        return [ip for ip, ok in zip(ips, ex.map(port_open, ips)) if ok]


def setup_phone():
    print('\nGiants Gym backup sync on this phone\n')
    print('Looking for the fingerprint machine on this Wi-Fi...')
    found = find_machine()
    if len(found) == 1:
        ip = found[0]
        print('Found it: ' + ip)
    else:
        print('Found more than one: ' + ', '.join(found) if found else 'Could not find it. Check this phone is on the gym Wi-Fi and the machine is on.')
        ip = input('Type the machine\'s IP address (on the machine: Menu > Comm > Ethernet): ').strip()
    comm = input('Comm Key of the machine (just press Enter if there is none): ').strip() or '0'
    if not comm.isdigit():
        raise SystemExit('The Comm Key is a number. Run the setup command again.')
    key = None
    old = configparser.ConfigParser()
    if old.read(CFG_PATH, encoding='utf-8') and old.get('sync', 'backup', fallback='') == 'yes':
        key = old.get('app', 'sync_key', fallback=None)
        if input('This phone was connected before. Keep that connection? (y/n): ').strip().lower().startswith('n'):
            key = None
    while not key:
        code = input('Code from the app (Settings > Biometric > Set up the phone): ').strip()
        try:
            key = rpc({'server': SERVER, 'public_key': PUBLIC_KEY}, 'bio_pair_use', {'p_code': code})
        except Exception as e:
            print('  ' + str(e))
    c = configparser.ConfigParser()
    c['machine'] = {'device_ip': ip, 'port': '4370', 'comm_key': comm, 'force_udp': 'no'}
    c['app'] = {'sync_key': key, 'server': SERVER, 'public_key': PUBLIC_KEY}
    c['sync'] = {'backup': 'yes', 'every_minutes': '2', 'timezone_offset': '+05:00', 'first_sync_days': '7', 'set_machine_clock': 'no',
                 'send_staff_to_machine': 'yes', 'switch_off_expired': 'no'}
    with os.fdopen(os.open(CFG_PATH, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w', encoding='utf-8') as f:
        c.write(f)
    print()
    return run_test(load_cfg())


def main():
    args = sys.argv[1:]
    if '--setup-phone' in args:
        setup_log(console=False)
        sys.exit(0 if setup_phone() else 1)
    if '--stop' in args:
        open(STOP_FLAG, 'w').close()
        print('Asked the automatic sync to stop (takes a few seconds).')
        return
    test = '--test' in args
    setup_log(console=test or '--once' in args or sys.stdout is not None and sys.stdout.isatty())
    cfg = load_cfg()
    if test:
        sys.exit(0 if run_test(cfg) else 1)
    if '--once' in args:
        _, new, total, _ = sync_once(cfg, load_state())
        log.info('Sent %d new punch(es) (%d linked to staff).', total['new'], total['matched'])
        return
    run_forever(cfg)


if __name__ == '__main__':
    main()
