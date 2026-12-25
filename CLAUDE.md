# Giants Gym app

- After cloning, run `git config core.hooksPath tools/git-hooks`. The hook runs `tools/stamp_version.py` before each commit and updates `version.json`; without it, open apps don't show "Update available". If the hook can't run, run the script by hand and commit `version.json`.
- After adding a numbered SQL file, run `python3 tools/build_test_setup.py`.
