// Bootstrap with cc -o nob nob.c
#define NOB_IMPLEMENTATION
#include "third_party/nob.h"

static const char *modules[] = {"model",     "components", "meals",   "lists",  "sheets", "alerts",
                                "reminders", "cards",      "basket",  "places", "pinmap", "capture",
                                "outings",   "calendar",   "kitchen", "notes",  "deco",   "sync",
                                "shopping",  "pantry", "drafts",     "app"};
static bool scripts(void) {
    Nob_String_Builder js = {0};
    nob_sb_append_cstr(&js, "(()=>{'use strict';const recipes=");
    if (!nob_read_entire_file("web/recipes.json", &js))
        return false;
    nob_sb_append_cstr(&js, ",guides=");
    if (!nob_read_entire_file("web/cookbook.json", &js))
        return false;
    nob_sb_append_cstr(&js, ",products=");
    if (!nob_read_entire_file("web/products.json", &js))
        return false;
    nob_sb_append_cstr(
        &js, ",photos={};for(const r of Object.values(recipes))photos[r.image]='/food/'+r.image+'.webp';\n");
    for (size_t i = 0; i < NOB_ARRAY_LEN(modules); i++) {
        if (!nob_read_entire_file(nob_temp_sprintf("web/%s.js", modules[i]), &js))
            return false;
        nob_sb_append_cstr(&js, "\n");
    }
    nob_sb_append_cstr(&js, "})();");
    bool ok = nob_write_entire_file("build/home.js", js.items, js.count);
    nob_sb_free(js);
    return ok;
}
typedef struct {
    const char *url, *source, *mime;
    bool locked;
} Asset;
static const Asset files[] = {
    {"/style.css", "web/theme.css", "text/css", false},
    {"/start.js", "web/start.js", "text/javascript", false},
    {"/sw.js", "web/sw.js", "text/javascript", false},
    {"/signin.js", "web/signin.js", "text/javascript", false},
    {"/flower.webp", "web/assets/sunflowers.webp", "image/webp", false},
    {"/app.webmanifest", "web/app.webmanifest", "application/manifest+json", false},
    {"/icon-180.png", "web/assets/buttercup-180.png", "image/png", false},
    {"/icon-192.png", "web/assets/buttercup-192.png", "image/png", false},
    {"/icon-512.png", "web/assets/buttercup-512.png", "image/png", false},
#define FONT(x)                                                                                              \
    {"/" x ".woff2", "web/assets/" x ".woff2", "font/woff2", false},                                         \
        {"/" x "-romanian.woff2", "web/assets/" x "-romanian.woff2", "font/woff2", false}, {                 \
        "/" x "-OFL.txt", "web/assets/" x "-OFL.txt", "text/plain", false                                    \
    }
    FONT("figtree"),
    FONT("shrikhand"),
    {"/home.js", "build/home.js", "text/javascript", true},
    {"/map/leaflet.js", "web/map/leaflet.js", "text/javascript", true},
    {"/map/leaflet.css", "web/map/leaflet.css", "text/css", true},
    {"/map/LICENSE", "web/map/LICENSE", "text/plain", true},
    {"/travel.webp", "web/assets/travel.webp", "image/webp", true},
    {"/vignettes.webp", "web/assets/vignettes.webp", "image/webp", true},
    {"/places-art.svg", "web/places-art.svg", "image/svg+xml", true},
    {"/outings.css", "web/outings.css", "text/css", true},
    {"/places.css", "web/places.css", "text/css", true},
#define FOOD(x) {"/food/" x ".webp", "web/assets/" x ".webp", "image/webp", true}, \
                {"/small/" x ".webp", "web/assets/small/" x ".webp", "image/webp", true}
    FOOD("beans"),
    FOOD("chili-both"),
    FOOD("chili-brats"),
    FOOD("egg-feta"),
    FOOD("egg-rice"),
    FOOD("eggs"),
    FOOD("kidney-both"),
    FOOD("kidney-brats"),
    FOOD("kidney"),
    FOOD("menemen"),
    FOOD("pork"),
    FOOD("rice-feta"),
    FOOD("rice"),
    FOOD("tantuni"),
    FOOD("tuna"),
};
static bool assets(void) {
    if (!scripts())
        return false;
    Nob_String_Builder out = {0};
    for (size_t i = 0; i < NOB_ARRAY_LEN(files); i++)
        nob_sb_appendf(&out, "static const Byte file%zu[]={\n#embed \"../%s\"\n};\n", i, files[i].source);
    nob_sb_append_cstr(&out, "static const Asset assets[]={\n");
    for (size_t i = 0; i < NOB_ARRAY_LEN(files); i++)
        nob_sb_appendf(&out, "{\"%s\",\"%s%s\",%d,{file%zu,sizeof(file%zu)}},\n", files[i].url, files[i].mime,
                       !strncmp(files[i].mime, "text/", 5) ? "; charset=utf-8" : "", files[i].locked, i, i);
    nob_sb_append_cstr(&out, "};\n");
    bool ok = nob_write_entire_file("build/assets.inc", out.items, out.count);
    nob_sb_free(out);
    return ok;
}
#ifdef __APPLE__
static const char *brew_root(void) {
    const char *override = getenv("HOMEBREW_PREFIX");
    return override ? override : (access("/opt/homebrew/opt", F_OK) == 0 ? "/opt/homebrew" : "/usr/local");
}
static void brew_paths(Nob_Cmd *cmd, bool linking) {
    const char *root = brew_root();
    const char *ssl = access(nob_temp_sprintf("%s/opt/openssl@4/include/openssl/evp.h", root), R_OK) == 0
                          ? "openssl@4"
                          : "openssl@3";
    const char *libs[] = {ssl, "sqlite", "curl"};
    const char *option = linking ? "-L" : "-I", *part = linking ? "lib" : "include";
    for (size_t i = 0; i < NOB_ARRAY_LEN(libs); i++)
        nob_cmd_append(cmd, nob_temp_sprintf("%s%s/opt/%s/%s", option, root, libs[i], part));
    nob_cmd_append(cmd, nob_temp_sprintf("%s%s/%s", option, root, part));
}
#endif
static void flags(Nob_Cmd *cmd, bool sanitize) {
    const char *cc = getenv("CC");
    nob_cmd_append(cmd, cc ? cc : "cc", "-std=c23", "-D_GNU_SOURCE", "-DYYJSON_READER_DEPTH_LIMIT=32",
                   "-DYYJSON_WRITER_DEPTH_LIMIT=64", "-fstack-protector-strong", "-fvisibility=hidden",
                   "-ffunction-sections", "-fdata-sections", "-Ithird_party/yyjson",
                   "-Ithird_party/ecec/include", "-Ithird_party/ecec/src", "-Isrc", "-pthread");
#ifdef __APPLE__
    nob_cmd_append(cmd, "-D_DARWIN_C_SOURCE");
    brew_paths(cmd, false);
#else
    nob_cmd_append(cmd, "-Ideps/usr/include");
#endif
    if (sanitize)
        nob_cmd_append(cmd, "-fsanitize=address,undefined", "-fno-omit-frame-pointer", "-g", "-O1");
    else
        nob_cmd_append(cmd, "-O2", "-D_FORTIFY_SOURCE=2", "-DNDEBUG");
}
static bool build(const char *src, const char *target, bool sanitize) {
    static const char *units[] = {"third_party/yyjson/yyjson.c",    "third_party/ecec/src/base64url.c",
                                  "third_party/ecec/src/encrypt.c", "third_party/ecec/src/keys.c",
                                  "third_party/ecec/src/trailer.c", "third_party/ecec/src/decrypt.c",
                                  "third_party/ecec/src/params.c"};
    Nob_Cmd cmd = {0}, link = {0};
    flags(&link, sanitize);
    const char *cpp = sanitize ? "build/process-debug.o" : "build/process.o";
    const char *cpp_inputs[] = {"src/process.cpp", "nob.c"};
    if (nob_needs_rebuild(cpp, cpp_inputs, 2)) {
        nob_cmd_append(&cmd, getenv("CXX") ? getenv("CXX") : "c++", "-std=c++23", "-fno-exceptions",
                       "-fno-rtti", "-Wall", "-Wextra", "-fstack-protector-strong");
        if (sanitize)
            nob_cmd_append(&cmd, "-fsanitize=address,undefined", "-g", "-O1");
        else
            nob_cmd_append(&cmd, "-O2", "-D_FORTIFY_SOURCE=2");
        nob_cmd_append(&cmd, "-c", "src/process.cpp", "-o", cpp);
        if (!nob_cmd_run(&cmd))
            return false;
    }
    nob_cmd_append(&link, cpp);
    nob_cmd_append(&link, "-Wall", "-Wextra", "-Wformat=2", "-Wshadow",
                   "-Werror=implicit-function-declaration", "-Wno-format-nonliteral", "-Wno-unused-function",
                   src);
    // Only the test receiver needs decryption and its parameter decoder.
    size_t unit_count = !strcmp(src, "tests/run.c") ? NOB_ARRAY_LEN(units) : NOB_ARRAY_LEN(units) - 2;
    for (size_t i = 0; i < unit_count; i++) {
        const char *obj = nob_temp_sprintf("build/%s%zu.o", sanitize ? "debug" : "lib", i);
        const char *inputs[] = {units[i],
                                "nob.c",
                                "third_party/yyjson/yyjson.h",
                                "third_party/ecec/include/ece.h",
                                "third_party/ecec/src/ece/keys.h",
                                "third_party/ecec/src/ece/trailer.h"};
        int stale = nob_needs_rebuild(obj, inputs, NOB_ARRAY_LEN(inputs));
        if (stale < 0)
            return false;
        if (stale) {
            flags(&cmd, sanitize);
            nob_cmd_append(&cmd, "-c", units[i], "-o", obj);
            if (!nob_cmd_run(&cmd))
                return false;
        }
        nob_cmd_append(&link, obj);
    }
#ifdef __APPLE__
    nob_cmd_append(&link, "-Wl,-dead_strip");
    brew_paths(&link, true);
#else
    nob_cmd_append(&link, "-Ldeps/usr/lib", "-Wl,-rpath-link,deps/usr/lib",
                   strncmp(target, "build/", 6) == 0
                       ? "-Wl,--disable-new-dtags,-rpath,$ORIGIN/../deps/usr/lib"
                       : "-Wl,--disable-new-dtags,-rpath,$ORIGIN/lib:$ORIGIN/deps/usr/lib",
                   "-Wl,-z,now,-z,relro,--gc-sections");
#endif
    nob_cmd_append(&link, "-lmicrohttpd", "-lsqlite3", "-lfido2", "-lcbor", "-lcrypto", "-lcurl", "-lm", "-o",
                   target);
    return nob_cmd_run(&link);
}
int main(int argc, char **argv) {
    NOB_GO_REBUILD_URSELF(argc, argv);
    const char *target = argc > 1 ? argv[1] : "build";
    if (!strcmp(target, "cookbook")) {
        if (argc != 3 || !nob_mkdir_if_not_exists("build"))
            return 2;
        Nob_Cmd cmd = {0};
        flags(&cmd, false);
#ifdef __APPLE__
        nob_cmd_append(&cmd, nob_temp_sprintf("-I%s/opt/libxml2/include/libxml2", brew_root()),
                       nob_temp_sprintf("-L%s/opt/libxml2/lib", brew_root()));
#else
        nob_cmd_append(&cmd, "-I/usr/include/libxml2");
#endif
        nob_cmd_append(&cmd, "tools/cookbook.c", "third_party/yyjson/yyjson.c", "-lxml2", "-o",
                       "build/cookbook");
        if (!nob_cmd_run(&cmd))
            return 1;
        nob_cmd_append(&cmd, "build/cookbook", argv[2]);
        return nob_cmd_run(&cmd, .stdout_path = "build/cookbook.json") ? 0 : 1;
    }
    bool check = !strcmp(target, "test"), san = !strcmp(target, "sanitize");
    if (!check && !san && strcmp(target, "build")) {
        nob_log(NOB_ERROR, "usage: ./nob [build|test|sanitize|cookbook DIR]");
        return 2;
    }
    if (!nob_mkdir_if_not_exists("build") || !assets())
        return 1;
    if (!build("src/service.c", san ? "build/checked" : "pe-masa", san))
        return 1;
    if (check || san) {
        if (!build("tests/run.c", san ? "build/run-checked" : "build/run", san))
            return 1;
        Nob_Cmd test = {0};
        nob_cmd_append(&test, san ? "./build/run-checked" : "./build/run");
        if (!nob_cmd_run(&test))
            return 1;
    }
    return 0;
}
