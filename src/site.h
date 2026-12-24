#pragma once
#include "base.h"

// Loaded once, before any threads start. Only public display fields enter the signed-in page.
static Str site_host, site_origin, zone, people[2], pet, camera, cookbook, matcher_model, csp, policy, agent;
static bool rewe, shopping_browser;

static bool hostname_ok(Str s) {
    size_t n = strlen(s);
    if (!n || n > 253 || !strchr(s, '.'))
        return false;
    for (Str p = s;;) {
        size_t k = strcspn(p, ".");
        if (!k || k > 63 || p[0] == '-' || p[k - 1] == '-' ||
            strspn(p, "abcdefghijklmnopqrstuvwxyz0123456789-") != k)
            return false;
        if (!p[k])
            return true;
        p += k + 1;
    }
}
static bool label_ok(Str s) {
    if (!text_ok(s, 32) || strpbrk(s, "<>\"&") || strlen(trim(s)) != strlen(s))
        return false;
    for (; *s; s++)
        if ((Byte)*s < 32)
            return false;
    return true;
}
static bool configure(J *site) {
    Str h = str(site, "host"), tz = str(site, "timezone"), cam = str(site, "cameraHost"),
        animal = str(site, "pet");
    Str book = str(site, "cookbook");
    J *pair = get(site, "people");
    Str a = as_str(at(pair, 0)), b = as_str(at(pair, 1));
    if (!hostname_ok(h) || len(pair) != 2 || !label_ok(a) || !label_ok(b) || eq(a, b))
        return false;
    if (!*tz || strlen(tz) > 90 || *tz == '/' ||
        strspn(tz, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/_+-") != strlen(tz))
        return false;
    struct stat tzfile;
    if (stat(fmt("/usr/share/zoneinfo/%s", tz), &tzfile) || !S_ISREG(tzfile.st_mode))
        return false;
    if ((*cam && (!hostname_ok(cam) || eq(cam, h))) || (*animal && !label_ok(animal)))
        return false;
    if (*book) {
        if (!prefix(book, "https://") || strlen(book) > 400)
            return false;
        Str path = strchr(book + 8, '/');
        if (!path || !hostname_ok(copy_n(book + 8, (size_t)(path - book - 8))) ||
            strspn(path, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/_-.") !=
                strlen(path) ||
            strstr(path, "..") || book[strlen(book) - 1] != '/')
            return false;
    }
    if (setenv("TZ", tz, 1))
        return false;
    tzset();
    site_host = h;
    site_origin = fmt("https://%s", site_host);
    zone = tz;
    people[0] = a;
    people[1] = b;
    pet = *animal ? animal : "Pet";
    camera = *cam ? fmt("https://%s", cam) : "";
    cookbook = book;
    matcher_model = str(site, "matcherModel");
    if (!*matcher_model)
        matcher_model = getenv("BASKET_MODEL");
    rewe = yes(site, "rewe");
    shopping_browser = rewe && yes(site, "shoppingBrowser");
    agent = fmt("pe-masa-places/1.0 (%s)", site_origin);
    csp =
        fmt("default-src 'self'; img-src 'self' data: blob: https://tile.openstreetmap.org; base-uri 'none'; "
            "frame-ancestors 'none'; frame-src %s; object-src 'none'; form-action 'none'",
            *camera ? camera : "'none'");
    Str frame = *camera ? fmt(" \"%s\"", camera) : "";
    policy = fmt("camera=(), microphone=(%s), geolocation=(self), publickey-credentials-get=(self%s), "
                 "publickey-credentials-create=(self)",
                 *camera ? fmt("self%s", frame) : "", frame);
    return true;
}
static bool load_site(Str dir) {
    FILE *f = fopen(fmt("%s/household.json", dir), "rb");
    if (!f)
        return false;
    char data[4097];
    size_t n = fread(data, 1, sizeof data, f);
    bool ok = feof(f) && !ferror(f);
    fclose(f);
    return ok && n < sizeof data && configure(parse_n(data, n, true));
}
static bool matching_enabled(void) {
    return (getenv("BASKET_CLI") && *getenv("BASKET_CLI")) ||
           (getenv("SHOP_SOCKET") && *getenv("SHOP_SOCKET"));
}
static J *display_settings(int actor) {
    J *names = arr();
    push(names, S(people[0]));
    push(names, S(people[1]));
    return OBJ(K("people", names), K("timezone", S(zone)), K("camera", S(camera)), K("pet", S(pet)),
               K("cookbook", S(cookbook)), K("rewe", B(rewe)),
               K("shoppingBrowser", B(actor == 0 && shopping_browser)),
               K("matching", B(actor == 0 && rewe && matching_enabled())));
}
