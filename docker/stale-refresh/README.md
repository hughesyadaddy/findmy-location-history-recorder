# Stale-only Find My refresh

Added Dec 25, 2026 (FMT-54 step 2, approved by Alex on Dec 24).

`stale_refresh.py` subscribes to `findmysyncplus/+/attributes` and watches only
Jose, Diego and Hernan. A person gets a "new fix" when their position moves at least 1 m or
their reported accuracy changes (same rule as the fix-interval logger). When any of the three
has had no new fix for `STALE_AFTER_SEC` (180 s), it publishes one non-retained message to
`findmysyncplus/refresh_sync`. With `enableRefreshTrigger` on and
`autoLaunchKillFindMy` off in FindMySync+, Find My then opens hidden once for that refresh,
instead of on every 1-minute scheduled read.

- At most one publish every `MIN_PUBLISH_GAP_SEC` (60 s), across everyone.
- Sleeping phones: after `BACKOFF_AFTER` (3) refreshes in a row with no new fix for a person,
  that person can cause a refresh only once every `BACKOFF_STALE_SEC` (600 s) until they update.
- Every decision goes to stdout (`docker logs findmy-stale-refresh`) and
  `/volume1/Apps/Find_My_Tracker/stale-refresh/logs/decisions.log`.
- Kill switch: set `STALE_REFRESH_ENABLED=false` and recreate the container, or
  `docker stop findmy-stale-refresh`.
- MQTT: dedicated broker user `findmy-refresh` (read `findmysyncplus/+/attributes`,
  write `findmysyncplus/refresh_sync`). Login only in `secrets/stale-refresh.env` (root 600).
- Never logs coordinates, addresses or names.

`compose-snippet.yaml` shows the two services added to the NAS project: this service and the
fix-interval logger, which now also restarts after a NAS reboot.

Tests: `cd docker/stale-refresh && python3 -m unittest -v test_stale_refresh`
