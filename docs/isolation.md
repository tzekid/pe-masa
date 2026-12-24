# Isolated service and recovery

For a systemd user service on Arch Linux with unprivileged user namespaces, bubblewrap, util-linux, ACL tools, SQLite and OpenSSL 3 or later. Reserve one unused subordinate UID and GID from the service account's delegated ranges. Check that the selected entries (first start + 18941) are dedicated to this app before migrating. The mappings do not turn the account into root on the host. The server sees a read-only release, configuration and system files, a writable database directory and temporary files. It still uses the host network, including loopback. Keep the reverse proxy and normal access controls.

* Keep the parent at mode 0700. Install the tested binary, its libraries and licenses, identity.sh, isolate.sh and backup.sh together under a versioned releases directory. The release and lib directory inside must be searchable by the worker. Point current to this release.
* Stop writes and keep a checked snapshot before migrating. Create config and state at mode 0700. Copy household.json and any openai.env into config at mode 0600. Use sqlite3 .backup to copy the live database to state/home.sqlite. Run current/identity.sh chown -R 18942:18942 state config. Run maintenance through the same mapping, never a second server against an old copy.
* Install pe-masa-isolated.service as the user unit pe-masa.service. Only for an existing shopping integration, add shopping.conf in pe-masa.service.d and the two pe-masa-shop units. If you use a custom matching model, set BASKET_MODEL in matcher.env beside current at mode 0600. The socket helper runs independently of the web configuration. This delegates catalogue matching and approved product links to the original account through a socket. Check the socket ACL and test the helper using dummy inputs before enabling. Reload user units, start the service, check the worker UID, groups and permissions and verify the site including a signed-out request. For rollback, stop writes first and preserve any newer database changes when returning to the earlier service layout.

## Daily encrypted snapshots

Create a private folder on another computer. Keep its restore.key (RSA private key) there with mode 0600 and securely escrow a separate copy. Put the matching recipient certificate backup.crt beside collect-backup.py and copy only the public certificate to the Linux service directory. Track certificate expiry. Install pe-masa-backup.service and pe-masa-backup.timer. Enable the timer and start the service once. It checks a SQLite snapshot before encrypting the database and configuration. It keeps approximately a month of ciphertext.

On the receiving computer with Python 3 and OpenSSL on PATH, schedule the following command using batch SSH with a pinned host key. Check for a successful verification after the first run, then monitor the last success and investigate stale backups.

    python3 collect-backup.py --collect user@host

To rehearse a restore, use an empty private destination that does not exist yet.

    python3 collect-backup.py --verify Backups/SNAPSHOT.cms --restore recovered

This checks decryption, archive contents, configuration, integrity, foreign keys, both profiles and the household structure. The recovered files are private. Do not start push, reminders or live integrations in a rehearsal. In a real recovery stop the service, preserve the current files, install the recovered files into fresh state and config directories and reapply owner and modes as above. Do not reuse stale SQLite WAL or SHM files. Keep the passkey hostname. Verify the app before retiring the previous copy. Loss of all copies of the private key makes the archives unusable.
