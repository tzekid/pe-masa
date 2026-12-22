# Native dependencies

The build reads these files directly from this checkout. Keep their upstream notices when updating.

| Source | Revision | Files | Use |
| --- | --- | --- | --- |
| [nob.h](https://github.com/tsoding/nob.h/tree/27d5b12d987cd77efb56852a0df2d9da16c6d84e) | `27d5b12` | `nob.h` | Build orchestration and embedding |
| [yyjson](https://github.com/ibireme/yyjson/tree/6447536015f3d600f3d65323b10976103b337ca7) | `6447536` | `src/yyjson.c`, `src/yyjson.h`, license | JSON with compile-time reader and writer depth limits |
| [ecec](https://github.com/web-push-libs/ecec/tree/a715d2f8fcd8937e46b31e8b7fba5661907b8007) | `a715d2f` | `src/`, `include/`, license | Web Push message encryption and test decryption |

## Linux release

Use the distribution’s libmicrohttpd, SQLite, curl and OpenSSL. Use libfido2 and libcbor from the system or extract the verified distribution packages under `deps/` so their headers and libraries appear under `deps/usr/`. The latter lets the service run without host-wide installs. For a self-contained pair, copy the resolved shared objects under their SONAMEs to `lib/` beside the executable and include both licenses. Verify the resolved paths with `ldd ./pe-masa` from the release directory before switching.

The first x86-64 Arch release used the following package archives. Check each update against the distribution package database and repeat the sign-in tests. Repackage the release when updating these two private libraries.

| Package | Archive SHA-256 |
| --- | --- |
| `libcbor-0.14.0-1` | `c6178320776e798dbd9d558cd5891ab2462a10c96c3dbc2dd3624c86ee59cc7e` |
| `libfido2-1.17.0-2` | `0471e6be51e2b067cb6a58366be0b4d47a7e77de88f8fb31afedfd8c2966b28e` |

The optional cookbook generator also links libxml2. Chromium is used only by the browser tests.
