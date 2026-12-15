"""
Giants Gym Attendance Sync
Reads punches from the ZKTeco fingerprint machine (K50 and similar) over the gym network
and sends them to the Giants Gym app. Runs quietly in the background on the reception laptop.

  py sync.py --test   check the machine and the app connection, then stop
  py sync.py --once   send new punches once, then stop
  py sync.py          keep running: send new punches every few minutes (what Windows starts)
  py sync.py --stop   ask the running copy to stop
"""
import configparser, datetime as dt, json, logging, logging.handlers, os, socket, sys, time, urllib.error, urllib.request

VERSION = '1.0'
HERE = os.path.dirname(os.path.abspath(__file__))
CFG_PATH = os.path.join(HERE, 'settings.ini')
STATE_PATH = os.path.join(HERE, 'state.json')
STOP_FLAG = os.path.join(HERE, 'stop.flag')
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


def read_machine(cfg):
    """Connect to the machine and return (punches, info). Punches are (user_id, naive local datetime, status)."""
    try:
        from zk import ZK
    except ImportError:
        raise SystemExit('The "pyzk" package is missing. Double-click 1-Install.bat first.')
    zk = ZK(cfg['ip'], port=cfg['port'], timeout=15, password=cfg['comm_key'], force_udp=cfg['udp'], ommit_ping=True)
    conn = zk.connect()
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
            if cfg['set_clock'] and abs(drift) > 60:
                conn.set_time(dt.datetime.now())
                log.info('Machine clock was %+d seconds off; set it to the laptop time.', round(drift))
        except Exception:
            pass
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


def post(cfg, punches, info):
    body = json.dumps({'p_key': cfg['key'], 'p_punches': punches, 'p_info': info}).encode('utf-8')
    req = urllib.request.Request(cfg['server'] + '/rest/v1/rpc/bio_upload', data=body, method='POST', headers={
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
        if 'bio_upload' in msg and ('find' in msg or 'schema cache' in msg):
            msg = 'The app is not ready yet: run 038_biometric.sql in Supabase.'
        raise RuntimeError(msg.strip()[:300])


def sync_once(cfg, state, test=False):
    tz = tzinfo(cfg['tz'])
    punches, info = read_machine(cfg)
    last = state.get('last')
    if last:
        since = dt.datetime.fromisoformat(last) - dt.timedelta(minutes=10)   # small overlap; the app ignores repeats
    else:
        since = dt.datetime.now() - dt.timedelta(days=cfg['first_days'])
    new = sorted([p for p in punches if p[1] >= since], key=lambda p: p[1])
    info['laptop_time'] = dt.datetime.now(tz).isoformat(timespec='seconds')
    if test:
        new = new[-20:]
    total = {'new': 0, 'matched': 0, 'unknown_ids': set()}
    batches = [new[i:i + 500] for i in range(0, len(new), 500)] or [[]]
    for b in batches:
        res = post(cfg, [{'id': uid, 't': t.replace(tzinfo=tz).isoformat(timespec='seconds'), 's': s} for uid, t, s in b], info)
        total['new'] += res.get('new', 0)
        total['matched'] += res.get('matched', 0)
        total['unknown_ids'].update(res.get('unknown_ids') or [])
        if b and not test:
            state['last'] = b[-1][1].isoformat(timespec='seconds')
            save_state(state)
    return punches, new, total, info


def run_test(cfg):
    print('Giants Gym Attendance Sync %s - connection test\n' % VERSION)
    print('1. Machine at %s:%s ...' % (cfg['ip'], cfg['port']))
    try:
        punches, info = read_machine(cfg)
    except SystemExit:
        raise
    except Exception as e:
        print('   PROBLEM: could not talk to the machine (%s).' % e)
        print('   Check: machine switched on, LAN cable in, laptop on the same Wi-Fi,')
        print('   device_ip in settings.ini matches Menu > Comm > Ethernet on the machine,')
        print('   and comm_key matches Menu > Comm > PC Connection.')
        return False
    print('   OK  serial %s, %d punches stored on the machine' % (info.get('sn', '?'), len(punches)))
    if 'clock_drift_s' in info:
        print('   Machine clock is %+d s from the laptop%s' % (info['clock_drift_s'], ' (will be corrected)' if abs(info['clock_drift_s']) > 60 and cfg['set_clock'] else ''))
    ids = sorted({p[0] for p in punches})
    if ids:
        print('   User IDs that have punched: %s' % ', '.join(map(str, ids[:30])) + (' ...' if len(ids) > 30 else ''))
    print('\n2. Giants Gym app ...')
    try:
        _, sent, total, _ = sync_once(cfg, {}, test=True)
    except Exception as e:
        print('   PROBLEM: %s' % e)
        print('   Check the laptop has internet, and that sync_key in settings.ini is the key from the app.')
        return False
    print('   OK  sent the latest %d punches (%d new in the app)' % (len(sent), total['new']))
    if total['unknown_ids']:
        print('   Note: IDs %s are not linked to anyone yet. Link them in the app: Settings > Biometric.' % ', '.join(map(str, sorted(total['unknown_ids']))))
    print('\nAll good. Now double-click 3-Start automatic sync.bat')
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
        return
    if os.path.exists(STOP_FLAG):
        os.remove(STOP_FLAG)
    log.info('Started (version %s). Checking the machine every %d min.', VERSION, cfg['every'])
    state, fails = load_state(), 0
    while True:
        try:
            punches, new, total, info = sync_once(cfg, state)
            if total['new'] or fails:
                log.info('Sent %d new punch(es) (%d linked to staff)%s.', total['new'], total['matched'],
                         ('; not linked: IDs ' + ', '.join(map(str, sorted(total['unknown_ids'])))) if total['unknown_ids'] else '')
            fails = 0
        except SystemExit as e:
            log.info('Stopped: %s', e)
            return
        except Exception as e:
            fails += 1
            if fails in (1, 5) or fails % 30 == 0:
                log.info('Could not sync (try %d): %s. Punches stay on the machine and go later.', fails, e)
        wait = cfg['every'] * 60 * (1 if fails < 5 else 2)
        for _ in range(wait):
            if os.path.exists(STOP_FLAG):
                os.remove(STOP_FLAG)
                log.info('Stopped by 4-Stop automatic sync.')
                return
            time.sleep(1)


def main():
    args = sys.argv[1:]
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
