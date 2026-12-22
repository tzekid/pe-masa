#include "domain.h"

static void curl_cleanup(CURL **p) {
    if (*p)
        curl_easy_cleanup(*p);
}
static size_t receive_map(char *data, size_t sz, size_t count, void *user) {
    Buffer *b = user;
    if (sz && count > (262144 - b->len) / sz)
        return 0;
    return append(b, data, sz * count) ? sz * count : 0;
}
static Str expand_map(Str input) {
    I limit = mono() + 7000;
    for (unsigned i = 0; i < 2; i++) {
        Str url = NULL;
        if (!map_link(input, &url))
            return NULL;
        if (!url)
            return input;
        CURL *curl CLEAN(curl_cleanup) = curl_easy_init();
        if (!curl)
            return NULL;
        long left = (long)(limit - mono());
        if (left < 1)
            return NULL;
        curl_easy_setopt(curl, CURLOPT_URL, url);
        curl_easy_setopt(curl, CURLOPT_NOSIGNAL, 1L);
        curl_easy_setopt(curl, CURLOPT_USERAGENT, agent);
        curl_easy_setopt(curl, CURLOPT_TIMEOUT_MS, left);
        curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, discard);
        curl_easy_setopt(curl, CURLOPT_MAXFILESIZE_LARGE, (curl_off_t)262144);
        if (curl_easy_perform(curl))
            return "";
        char *location = NULL;
        curl_easy_getinfo(curl, CURLINFO_REDIRECT_URL, &location);
        if (!location)
            return "";
        input = copy_n(location, strlen(location));
        if (prefix(input, "https://consent.google.com/")) {
            Str key = strstr(input, "?continue=");
            if (!key)
                key = strstr(input, "&continue=");
            if (!key)
                return "";
            key += 10;
            int n = 0;
            char *dest = curl_easy_unescape(curl, key, (int)strcspn(key, "&#"), &n);
            if (!dest)
                return "";
            input = n > 0 && strlen(dest) == (size_t)n ? copy_n(dest, (size_t)n) : "";
            curl_free(dest);
        }
        if (!map_link(input, NULL))
            return "";
    }
    return input;
}
static J *filter_hits(J *data) {
    J *hits = arr();
    FOREACH (get(data, "features"), it, tmp, feature) {
        if (len(hits) >= 6)
            continue;
        J *xy = get(get(feature, "geometry"), "coordinates");
        if (len(xy) != 2)
            continue;
        J *pin = OBJ(K("lat", clone_json(at(xy, 1))), K("lng", clone_json(at(xy, 0))));
        if (!pin_ok(pin))
            continue;
        J *v = get(feature, "properties");
        Str street = trim(fmt("%s %s", str(v, "street"), str(v, "housenumber")));
        Str title = str(v, "name");
        if (!*title)
            title = street;
        if (!text_ok(title, 100))
            continue;
        Str city = str(v, "city");
        if (!*city)
            city = str(v, "locality");
        if (!*city)
            city = str(v, "state");
        Str parts[] = {street, trim(fmt("%s %s", str(v, "postcode"), city)), str(v, "country")}, address = "";
        for (size_t i = 0; i < COUNT(parts); i++)
            if (*parts[i] && !eq(title, parts[i]))
                address = fmt("%s%s%s", address, *address ? ", " : "", parts[i]);
        if (runes(address) <= 220)
            push(hits, OBJ(K("name", S(title)), K("address", S(address)), K("pin", pin)));
    }
    return hits;
}
static pthread_mutex_t lookup_lock = PTHREAD_MUTEX_INITIALIZER;
static struct {
    char key[65];
    char *value;
} cache[64];
static I last_search;
static int map_lookup(Request *r) {
    Str link = str(r->in, "link"), query = trim(str(r->in, "query"));
    if (pthread_mutex_trylock(&lookup_lock))
        return 429;
    int status = 400;
    if (*link) {
        Str result = expand_map(link);
        if (result) {
            r->out = OBJ(K("link", S(result)));
            status = 200;
        }
    } else if (text_ok(query, 220) && runes(query) >= 2 && !strstr(query, "://")) {
        Str key = digest(query);
        size_t index = strtoul(copy_n(key, 4), NULL, 16) % COUNT(cache);
        if (cache[index].value && eq(key, cache[index].key)) {
            r->out = parse(cache[index].value);
            status = 200;
        } else if (mono() - last_search < 1000)
            status = 429;
        else {
            status = 503;
            last_search = mono();
            CURL *c CLEAN(curl_cleanup) = curl_easy_init();
            Buffer bytes CLEAN(drop_buffer) = {0};
            char *encoded = c ? curl_easy_escape(c, query, 0) : NULL;
            if (encoded) {
                Str url = fmt("https://photon.komoot.io/api/?limit=6&q=%s", encoded);
                curl_free(encoded);
                curl_easy_setopt(c, CURLOPT_URL, url);
                curl_easy_setopt(c, CURLOPT_NOSIGNAL, 1L);
                curl_easy_setopt(c, CURLOPT_USERAGENT, agent);
                curl_easy_setopt(c, CURLOPT_TIMEOUT_MS, 6000L);
                curl_easy_setopt(c, CURLOPT_WRITEFUNCTION, receive_map);
                curl_easy_setopt(c, CURLOPT_WRITEDATA, &bytes);
                long code = 0;
                if (!curl_easy_perform(c))
                    curl_easy_getinfo(c, CURLINFO_RESPONSE_CODE, &code);
                J *answer = code == 200 ? parse_n(bytes.p, bytes.len, true) : NULL;
                if (answer) {
                    r->out = filter_hits(answer);
                    free(cache[index].value);
                    cache[index].value = strdup(json(r->out));
                    memcpy(cache[index].key, key, 65);
                    status = 200;
                }
            }
        }
    }
    pthread_mutex_unlock(&lookup_lock);
    return status;
}
