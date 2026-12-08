# Canonical Resolutions for Batch 6 Dec 2026

Verified 8 Dec 2026 by walking each Chainlink NAV feed's round history
backwards from the latest round via `getRoundData(roundId)` (eth_call to
https://mainnet.base.org). Spec (methodology.html): resolution NAV = first
FRESH reading at/after issuedAt + 24h.

## Canonical values (first FRESH NAV at/after horizon)

| Call | Dir | NAV at issue | Horizon end (UTC) | Canonical resolution NAV | Round ID | UpdatedAt (UTC) | Status |
|------|-----|--------------|-------------------|--------------------------|----------|-----------------|--------|
| AAPLc-20261206 | UP | 346.13313969 | 2026-12-07T07:25:03Z | 346.88348997 | 36893488147419103913 | 2026-12-07T09:54:08Z (1796637248) | CORRECT |
| NVDAc-20261206 | UP | 134.07948788 | 2026-12-07T07:29:00Z | 136.28827542 | 36893488147419105476 | 2026-12-07T09:35:08Z (1796636108) | CORRECT |
| METAc-20261206 | DOWN | 617.80980313 | 2026-12-07T07:29:00Z | 628.48422663 | 36893488147419104918 | 2026-12-07T11:41:29Z (1796643689) | INCORRECT |
| GOOGLc-20261206 | DOWN | 282.31642666 | 2026-12-07T07:29:00Z | 288.08360075 | 36893488147419104356 | 2026-12-07T09:02:54Z (1796634174) | INCORRECT |

Canonical batch 6 Dec score: **2W / 2L** (AAPLc, NVDAc CORRECT; METAc,
GOOGLc INCORRECT).

## Why the published values were wrong (both builds)

Both published values were just "whatever `latestRoundData()` returned at
build time", i.e. the LATEST round, not the FIRST round at/after the
horizon. The round history proves it: each published value is a later
round, identified by round ID in the walk:

- NVDAc old 133.31469841 = round ...5522, 2026-12-08T02:34:13Z; new
  133.31013306 = round ...5526, 2026-12-08T08:45:25Z. Neither is first
  at/after horizon (that is round ...5476, 7 Dec 09:35:08Z).
- METAc old 652.94982634 = round ...4942, 2026-12-07T22:26:26Z; new
  656.27963107 = round ...4943, 2026-12-08T05:04:10Z. First at/after
  horizon is round ...4918, 7 Dec 11:41:29Z. (Round ...4917 landed
  2026-12-07T07:28:50Z, 10 seconds BEFORE the horizon.)
- GOOGLc old 287.75355133 = round ...4364, 2026-12-07T20:52:54Z; new
  289.21394215 = round ...4365, 2026-12-08T05:01:11Z. First at/after
  horizon is round ...4356, 7 Dec 09:02:54Z.
- AAPLc old = new = 349.69489606 = round ...3922, 2026-12-07T21:15:01Z,
  still the latest round at both builds (feed had not updated since).
  First at/after horizon is round ...3913, 7 Dec 09:54:08Z.

## Consequence: NVDAc flips L to W

The previously published 1W/3L was itself an artifact of the bug. The
spec-correct first-fresh NVDAc reading (136.28827542, up from 134.07948788)
is CORRECT for an UP call. Freezing the old published values would have
locked in wrong resolutions; the freeze in this fix therefore persists the
canonical first-fresh values above, and the batch 6 Dec score becomes
2W/2L. The outcome logic itself is unchanged; only the input reading is
now the spec-correct one.

## Cross-check

The repo's own `resolveCall()` run over the full saved round history
(`/tmp/round-history-20261206.json`, walk output) returns exactly these
four NAVs and statuses (MATCH: true on all four). Raw walk output and
the JSON history are kept in /tmp, not in the repo.
