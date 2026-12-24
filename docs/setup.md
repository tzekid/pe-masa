# Set up a private household

You need a Linux machine you control, a hostname that points to it and HTTPS. Choose a hostname you can keep. The two passkeys belong to that hostname.

If you only want to see the app, [open the tour](https://pe-masa.plosca.ru/). It uses screenshots and has no access to a household.

## Give this to your assistant

Use ChatGPT, Claude, Grok or another assistant that can work on your server. Keep passwords and setup links out of the conversation.

```text
Install https://github.com/tzekid/pe-masa from master.
Follow docs/setup.md. Ask for the permanent hostname, time zone and two
display names. Check the OS, compiler and existing web server first.
Keep the database and configuration outside the checkout. Preserve other
sites. Leave all optional integrations off. Verify HTTPS, passkey options
and anonymous access restrictions. Show me how to issue my two setup
links in a private terminal and back up the data. Don't print any links
or credentials in chat.
```

You and the other person each create your own passkey on your device.

## Install by hand

These commands target a current Arch Linux machine with systemd. The tested toolchains are GCC 16.2 on Linux and Apple Clang 21 on macOS. You need C23 with `#embed`, C++23, libmicrohttpd, SQLite, libfido2, libcbor, OpenSSL and libcurl. Other systems need equivalent development packages. Run the app as an ordinary user.

### 1. Build

On an up-to-date Arch system, install the packages with an administrator account. Use the existing HTTPS proxy if you have one.

```sh
sudo pacman -S --needed git gcc libmicrohttpd sqlite libfido2 libcbor openssl curl caddy
git clone https://github.com/tzekid/pe-masa.git
cd pe-masa
cc -o nob nob.c
./nob
```

For a Mac development build, use recent Xcode Command Line Tools and `brew install libmicrohttpd sqlite libfido2 libcbor openssl@4 curl`, then run the same clone and build commands. The build looks for Homebrew’s `openssl@4` first and also accepts `openssl@3`. The service instructions below are for Linux.

### 2. Name the two profiles

The following paths match the [user service](../deploy/pe-masa.service). Use a new directory for the first install. For an existing household, follow [Updates](#updates).

```sh
export BASE="$HOME/services/pe-masa"
export HOME_DATA="$BASE/private"
install -d -m 700 "$BASE/current" "$HOME_DATA" "$HOME/.config/systemd/user"
install -m 700 pe-masa "$BASE/current/"
install -m 600 deploy/household.example.json "$HOME_DATA/household.json"
```

Edit `$HOME_DATA/household.json`. Use the bare hostname in lowercase, a time zone from the machine’s zone database and two different names. The first person is profile 0, the second is 1. Keep that order when renaming someone.

```json
{
  "host": "home.example.org",
  "people": ["Mara", "Luca"],
  "timezone": "Europe/Berlin"
}
```

### 3. Start the server

```sh
install -m 644 deploy/pe-masa.service "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable --now pe-masa
systemctl --user status pe-masa
```

For a server that must keep running after you log out, enable lingering for the service user with `sudo loginctl enable-linger "$USER"`. The app listens on `127.0.0.1:18942`. Keep this port local.

### 4. Set up HTTPS

Replace `home.example.org` in the [Caddy site block](../deploy/home.caddy) with your hostname. Add that block to the active Caddy configuration alongside existing sites. For a standard system Caddy installation, validate the resulting file and reload it.

```sh
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl enable --now caddy
sudo systemctl reload caddy
```

[Caddy’s automatic HTTPS guide](https://caddyserver.com/docs/automatic-https) covers DNS and port requirements. With another proxy, preserve Host and Origin, forward only the public hostname and keep private calendar paths out of request logs.

Set `SITE` to your actual address. Expect the public sign-in screen, HTTP 401 for a signed-out request to household data, and a sign-in challenge with your hostname and required user verification.

```sh
SITE=https://home.example.org
curl -fsS "$SITE/" | grep 'Sign in with a passkey'
curl -sS -o /dev/null -w '%{http_code}\n' "$SITE/api/state"
curl -fsS -H "Origin: $SITE" -H 'Content-Type: application/json' --data '{}' "$SITE/auth/begin"
```

### 5. Invite each person

Run each command in your own private terminal. The links work for one hour and can each be used once. Give the second link to the second person through a private channel. Anyone with an unused link could claim that profile.

```sh
HOME_DATA="$HOME/services/pe-masa/private" "$HOME/services/pe-masa/current/pe-masa" invite 0
HOME_DATA="$HOME/services/pe-masa/private" "$HOME/services/pe-masa/current/pe-masa" invite 1
```

Open your link in Safari and create a passkey. For iPhone notifications, use **Share → Add to Home Screen**, turn on **Open as Web App** if shown, then open the sunflower icon. You can dismiss notification setup and use the whole planner.

Try proposing dinner from one phone and accepting it on the other. The same recipe, cook and shopping list should be visible on both.

## Backups

Back up `household.json` and use SQLite’s backup command while the service is running. Keep the backup private and copy it to a separate protected location.

```sh
umask 077
BASE="$HOME/services/pe-masa"
backup="$BASE/backups/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$backup"
cp "$BASE/private/household.json" "$backup/"
sqlite3 -readonly "$BASE/private/home.sqlite" ".backup '$backup/home.sqlite'"
sqlite3 -readonly "$backup/home.sqlite" 'PRAGMA integrity_check'
```

Expect `ok`. The database holds messages, saved locations and access records. To restore, stop the service, move the entire current private directory aside, copy the backup into a new private directory with mode 700 and restart. Keep the original until the restored household is verified.

## Updates

Back up first. Build the new commit and test it separately. Install the binary to a new file beside the old one and rename it into place. Keep the old binary for rollback. Restart the user service, repeat the signed-out checks and verify both profiles. Rolling back a binary should leave the live database in place unless a documented migration requires restoring data.

## Lost device

From the same private terminal, set `HOME_DATA` to the household’s private directory and run commands from `$HOME/services/pe-masa/current`.

- `./pe-masa signout 1` ends profile 1’s sessions and removes its push registrations. The passkey and calendar link still work.
- `./pe-masa recover 1 --lost-passkey` revokes that profile’s sessions, passkey, pending invite and calendar link. It prints a replacement one-hour setup link. Only use it when the person needs a new key. Recreate their calendar subscription afterward.

Use `0` for the first profile. Both commands keep the shared plans, recipes and lists.

[Use the planner](using.md) · [Engineering and tests](engineering.md)

On a shared Linux host, see [Isolated service and recovery](isolation.md) before choosing the service layout. The isolated units use separate directories for configuration and state, in place of the single private directory above.
