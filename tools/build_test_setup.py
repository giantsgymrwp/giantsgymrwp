"""Builds supabase/test/setup.sql: the whole database (001 onwards) in one file, for the TEST project only.
Run after adding a new numbered SQL file:  python3 tools/build_test_setup.py"""
import glob, os, re
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'supabase')
read = lambda p: open(os.path.join(R, p), encoding='utf-8').read()
out = [read('test/before.sql')]
for f in sorted(glob.glob(os.path.join(R, '[0-9][0-9][0-9]_*.sql'))):
    n = os.path.basename(f)
    if n.startswith('002_'):
        out.append(read('test/owner.sql')); continue
    s = read(n)
    if n.startswith('001_'):
        a = "('owner', 'front_desk', 'trainer')"
        assert a in s                                   # new roles can't be added and used in one go, so start with all of them
        s = s.replace(a, "('owner', 'front_desk', 'trainer', 'manager', 'worker')")
    s = re.sub(r'https://\w+\.supabase\.co/functions/v1/gym-push', '', s)   # the test database never calls the live one
    assert '.supabase.co' not in s, n
    out.append(f'\n-- ===== {n} =====\n{s}')
out.append(read('test/sample.sql'))
open(os.path.join(R, 'test/setup.sql'), 'w', encoding='utf-8').write('\n'.join(out))
print('setup.sql', sum(map(len, out)) // 1024, 'KB')
