# Optional connections

The planner, recipes, lists and outings work without these connections. Keep configuration in the service’s private directory and restart it after changes. Never put secrets in the browser settings or a public checkout.

## Recipe drafts

Both people can use this optional, paid connection. Create a [dedicated API key](https://platform.openai.com/api-keys) that can write Responses and request image generation. Set a spending limit on the key. As the service user, save a single line `OPENAI_API_KEY=…` in `$HOME_DATA/openai.env` with permissions `0600`. Restart the service. To turn off generation, remove that file and restart. Handwritten recipes always work.

Allow request bodies of 500 KB for `/api/drafts` and `/api/cover` at the proxy. The [example configuration](../deploy/home.caddy) keeps the 64 KB limit on other routes.

- Making or revising a draft sends the note, any recipe scan, corrections and previous draft to OpenAI. Keyboard dictation supplies text. The server clears the scan when the draft is ready and removes the private draft on publication or discard. Include the database and backups in your privacy planning.
- Generating a cover sends the dish name, ingredients and steps. A photo chosen as the cover stays on your server. Anyone signed into this household can see a shared cover.
- The [worker](../src/recipe_ai.c) reserves part of a shared $5 monthly allowance before each request and reconciles it using token counts. The allowance resets each UTC month. The estimate can differ from the provider bill. A request with an unknown outcome keeps its reservation.

## Shopping in Germany

Set `"rewe": true` in `household.json` for German ingredient labels and links to REWE. Product selection and checkout stay at the store. A product link does not put anything in a cart or check it off the list.

Local matching uses the [product catalogue](../web/products.json). The optional external matcher also needs an absolute `BASKET_CLI` path in the service environment and a configured command-line account for the service user. The [command arguments](../src/shopping.c) target the Codex CLI. Choose a model with `BASKET_MODEL` or the `matcherModel` field. Check the account’s usage terms and limits first.

Only profile 0 can request external matching. **Suggest matches** sends unchecked manual grocery text and catalogue names to the configured tool. The server validates returned product IDs. It reuses results for an unchanged list for up to a day.

For an existing private remote shopping browser, `"shoppingBrowser": true` exposes a profile 0 action to open selected product pages. The [launcher](../deploy/REWE.command) reads `REWE_SSH_HOST`. The [display service](../deploy/pe-rewe.service) and [Unix socket](../deploy/pe-rewe-view.socket) are examples for a dedicated Linux account with Xvfb, Chromium, Openbox and x11vnc. The viewer relies on the private socket and SSH tunnel. Do not expose it on a network port. This is separate from the base installation.

## Camera and voice

Set `cameraHost` to the bare hostname of your own compatible HTTPS viewer on a different origin under the same site. Set `pet` to a short name. The planner loads the viewer only when the camera tab opens. It offers an independent link when a browser cannot use an embedded microphone or passkey.

The optional [relay code](../deco/web/server.mjs) and [Mac speaker](../deco/host/Speaker.swift) are for an existing camera installation. This repository does not include a camera capture service. The relay needs its own passkey enrollment, a video source, separate source and speaker credentials and a private state directory. Use `HOME_ORIGIN` and `ORIGIN` for the planner and camera HTTPS origins, with no trailing slash. The relay expects the SimpleWebAuthn browser 14.2.0 and server 14.2.1 packages.

The speaker reads `speaker` and `origin` files in `~/Library/Application Support/Household Speaker`. Keep the speaker secret separate from the source secret. Press and hold to talk during a live view. Release to stop. A single hold lasts at most 20 seconds.

The speaker can verify its audio conversion offline.

```sh
swiftc -swift-version 5 -O deco/host/Speaker.swift -o /tmp/household-speaker
/tmp/household-speaker --verify
node --test deco/voice.test.mjs
```

## External cookbook

Set `cookbook` to an HTTPS directory ending in a slash to link the built-in dishes to your own static recipe pages. The in-app recipes do not require it.
