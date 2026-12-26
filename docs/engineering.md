# Why C and SQLite?

A shared dinner plan has one hard rule. A proposed change must leave the agreed dinner, shopping quantities and calendar entry alone until the other person accepts it. Keeping those decisions in one process with a single database makes the rule easier to follow.

The previous Go server already did that. With coding assistance, it became practical to try a more laborious implementation and compare both on the same small server. The case for keeping the C version comes from the measurements and the code we have to maintain.

## What happens when someone accepts dinner

1. The browser sends the proposed change with the household revision it saw. The [HTTP service](../src/service.c) checks the request origin and session. The [meal rules](../src/meals.c) reject self-approval.
2. The [write transaction](../src/changes.c) updates the agreement and the other person’s activity together. It queues an alert for eligible devices. A conflict returns the current state so an older screen cannot silently accept a replacement.
3. After the commit the server wakes waiting browsers. Each phone calculates its [grocery quantities](../web/model.js) from the same agreed meals, subtracting what the household already has. A separate [delivery thread](../src/push.c) handles Web Push.
4. A subscribed calendar gets the [current agreements](../src/calendar.c) when it next requests its feed. Calendar refresh timing belongs to the client.

A move references the original slot and its calendar sequence. Acceptance verifies that both slots are still available for the move. A short-lived receipt in SQLite can reopen the suggestion only for the accepting profile and while the reply remains current. Consecutive independent list edits can advance the receipt without replacing the new list values. Both calendar changes commit together.

A past agreement projects a quantity to check for each ingredient before old plans are pruned. Reads are side-effect free. The next household write preserves unresolved checks and marks their source agreements. Each ingredient retains the seven most recent meal contributions separately. A single earlier balance bounds the remaining history. Moving a meal subtracts only its own contribution. The list shows definite shortages separately from possible shortages. The two cooks can confirm actual usage once, with a same-day and revision check. Undo compares all affected counts. The most recent purchase ID on each ingredient disambiguates a lost reply from a second cook buying the same amount.

Outings have their own decision versions so a reply can arrive while someone edits the meeting time. A saved venue is copied into its invitation. Changing an address later cannot move an agreed outing.

## Where a private draft becomes a shared recipe

A [single worker](../src/recipe_ai.c) takes a job from SQLite, releases the write lock and calls the provider. It requests structured data with storage disabled. The [validator](../src/drafts.c) rebuilds the recipe from permitted fields and derives grocery quantities from known units. The model has no tools or access to the planner.

Publishing checks the author and draft version, consumes the draft and writes the shared dish and update in one transaction. Covers use a separate identifier. A late picture cannot replace a newer photo or bring back a removed recipe.

## What runs

| Component | Decision and cost |
| --- | --- |
| C23 and libmicrohttpd | Four HTTP workers. A waiting browser releases its worker until a change or timeout. Network requests to outside services have time limits. |
| SQLite | Local storage with write-ahead logging, full synchronization and a small cache of prepared reads per connection. One writer serializes edits. Slow storage still affects saves. |
| Browser | The first signed-in HTML document contains the household snapshot. Plain JavaScript renders the interface and handles later changes. Embedded files have content validators. The service worker stores no household pages. |
| Passkeys | libfido2, libcbor and OpenSSL handle ES256 credentials. The server requires user verification. It stores a digest of each session cookie. |
| C++23 | [One file](../src/process.cpp) owns the optional grocery helper’s files and child process. Its destructors run on early returns. The C linker builds the executable without a C++ standard library dependency on the tested targets. |
| Build | [nob.c](../nob.c) compiles the service and embeds the assets. The [vendored sources](../third_party/README.md) include their licenses. The host supplies the other libraries. |

C puts ownership and bounds checks on the application. That costs extra code for cleanup and failure handling, plus time to test it under sanitizers. A pass through the tests cannot establish memory safety for every input.

## When the phone is asleep or offline

The [service worker](../web/sw.js) can show a reconnect page without storing private responses. The [shopping list](../web/shopping.js) keeps pending checkoffs in the tab. An installed app can also restore them after the OS closes it. Each write still requires the current household revision. Before retrying, the app checks the row identity or the meals and stock behind the quantity. Other changes need a connection.

The browser uses an absolute deadline for the on-screen timer. If the cook requests an alert, the [existing delivery thread](../src/push.c) wakes at the deadline. The queue holds only the subscription, a random timer ID and a deadline. An alert is claimed once, with a 30-second push lifetime. Removing a subscription also removes its pending timers.

The same encrypted payload supports [Declarative Web Push](https://webkit.org/blog/16535/meet-declarative-web-push/) and older workers. A timer does not create household activity or replace the unread count.

## What changed on one VPS

Both versions ran on the same shared x86-64 Arch Linux host with eight virtual CPUs, an AMD EPYC 9354P and GCC 16.2.1 for the C build. The comparison used an earlier Go release and the C release candidate on 22 December 2026. Each version had five runs in interleaved order. Each run started a new process and an isolated SQLite database with one meal and twelve updates.

| Measure | Earlier Go release | C candidate |
| --- | ---: | ---: |
| Household read, median | 569 µs | 231 µs |
| Household read, 95th percentile | 1,351 µs | 762 µs |
| Server CPU per household read | 490 µs | 110 µs |
| Signed-in HTML, median | 544 µs | 198 µs |
| Save a stock change, median | 4.47 ms | 4.87 ms |
| Save a stock change, 95th percentile | 7.37 ms | 8.44 ms |
| Server CPU per stock change | 1.75 ms | 1.08 ms |
| Proportional memory after the workload | 22.8 MiB | 7.4 MiB |
| Executable including embedded assets | 12.0 MiB | 2.3 MiB |

Reads cost less CPU and the process used less memory. Saves used less CPU too, but took longer at the median in this run. The same C write test ranged from 2.30 to 6.74 ms across runs. The shared machine and disk introduce variation, and these releases differ in features. This comparison cannot isolate the effect of the programming language.

The table reports the median of each run statistic. The client reused one local HTTP connection, discarded 20 warm-ups per route and then timed 2,000 state reads, 1,200 home pages, 500 script requests and 120 writes. It checked the status and response length. CPU time comes from Linux process counters. Proportional memory counts each process’s share of shared pages. Executable sizes exclude shared libraries, including about 304 KiB of locally packaged libfido2 and libcbor in the C deployment. HTTPS, network travel and phone rendering are outside this test.

[Raw comparison runs](measurements.txt) · [Client](../tools/measure.c) · [Fixture and commands](../tools/measure.sh)

## Run the checks

After [installing the libraries](setup.md), use a current Chromium or Google Chrome. Set `CHROME` to the executable if needed.

```sh
cc -o nob nob.c
./nob test
./nob sanitize
```

The native tests drive two fresh browser profiles with virtual passkeys over a local TLS connection. They cover competing edits, agreement changes, notification consent, cooking, [private drafts and shared photos](../tests/drafts.h), tasks, outings, calendar rotation and recovery. The push receiver, recipe provider and grocery matcher are local test doubles. These tests cannot establish delivery to a physical Lock Screen.

On Linux with the SQLite CLI, run `bash tools/measure.sh` after `./nob`. It uses port 19747 on loopback and disposable data. It measures the current checkout. The retired Go executable is outside this repository.

The optional `./nob cookbook PATH` command imports a compatible directory of prebuilt recipe pages into `build/cookbook.json` using libxml2. You can add household recipes directly in the app without that tool.
