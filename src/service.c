#include "domain.h"
#include <microhttpd.h>
#include "auth.c"
#include "drafts.c"
#include "cards.c"
#include "meals.c"
#include "places.c"
#include "outings.c"
#include "changes.c"
#include "calendar.c"
#include "push.c"
typedef struct {
    Str url, mime;
    bool locked;
    Bytes bytes;
} Asset;
#include "../build/assets.inc"
// Validate cached assets only after the same access check as a fresh download.
static Str tags[COUNT(assets)];
static void prepare_assets(void) {
    for (size_t i = 0; i < COUNT(assets); i++)
        tags[i] = fmt("W/\"%s\"", digest_bytes(assets[i].bytes.data, assets[i].bytes.len));
}
static const char page[] = {
#embed "../web/index.html" suffix(, )
    0};
static const char gate[] = {
#embed "../web/signin.html" suffix(, )
    0};
static const char catalog[] = {
#embed "../web/recipes.json" suffix(, )
    0};
static const char store_catalog[] = {
#embed "../web/products.json" suffix(, )
    0};
#include "providers.c"
#include "shopping.c"

typedef struct MHD_Connection Connection;
typedef struct {
    Connection *connection;
    Buffer body;
    bool started, oversize, escaped;
    I deadline;
} Client;

// While the version is unchanged a request is parked, with no stack, SQLite
// statement or thread attached. One clock handles all deadlines.
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t alarm_changed = PTHREAD_COND_INITIALIZER;
static Client *pending_reads[96];
static size_t read_count;
static bool stopping;
static unsigned long wake_generation;
static void resume_at(size_t i) {
    Client *c = pending_reads[i];
    pending_reads[i] = pending_reads[--read_count];
    MHD_resume_connection(c->connection);
}
static void wake_readers(void) {
    pthread_mutex_lock(&lock);
    wake_generation++;
    while (read_count)
        resume_at(read_count - 1);
    pthread_cond_signal(&alarm_changed);
    pthread_mutex_unlock(&lock);
}
#include "recipe_ai.c"
static void *timer_main(void *unused) {
    (void)unused;
    pthread_mutex_lock(&lock);
    while (!stopping) {
        I now = mono(), wait = 22000;
        for (size_t i = 0; i < read_count;) {
            I delay = pending_reads[i]->deadline - now;
            if (delay <= 0)
                resume_at(i);
            else {
                if (delay < wait)
                    wait = delay;
                i++;
            }
        }
        if (!read_count)
            pthread_cond_wait(&alarm_changed, &lock);
        else {
            wait_for(&alarm_changed, &lock, wait);
        }
    }
    while (read_count)
        resume_at(read_count - 1);
    pthread_mutex_unlock(&lock);
    return NULL;
}
static Str lookup(Connection *c, enum MHD_ValueKind type, Str key) {
    Str value = MHD_lookup_connection_value(c, type, key);
    return value ? value : "";
}
static int poll_state(Request *r, Client *client) {
    Connection *con = client->connection;
    bool wait = eq(lookup(con, MHD_GET_ARGUMENT_KIND, "wait"), "1");
    if (wait) {
        // Never block waiting readers on a database operation. The generation
        // covers a concurrent commit between the version read and suspension.
        pthread_mutex_lock(&lock);
        unsigned long generation = wake_generation;
        pthread_mutex_unlock(&lock);
        int seen = 0;
        I rev = version(r->actor, &seen);
        Str expected = fmt("%d-%lld-%d", r->actor, rev, seen);
        pthread_mutex_lock(&lock);
        if (generation == wake_generation && !mem.bad &&
            eq(lookup(con, MHD_HEADER_KIND, "X-Household-Version"), expected)) {
            if (!client->deadline)
                client->deadline = mono() + 22000;
            int code = 204;
            if (!stopping && mono() < client->deadline) {
                if (read_count < COUNT(pending_reads)) {
                    MHD_suspend_connection(con);
                    pending_reads[read_count++] = client;
                    pthread_cond_signal(&alarm_changed);
                    code = 0;
                } else
                    code = 503;
            }
            pthread_mutex_unlock(&lock);
            return code;
        }
        pthread_mutex_unlock(&lock);
    }
    if (!exec_sql("BEGIN"))
        return 500;
    r->out = snapshot(r);
    return commit_db() ? 200 : 500;
}
static enum MHD_Result reply(Connection *con, Request *r, int status, Str mime, Bytes data, bool permanent) {
    // Embedded assets have process lifetime. Give the network library direct
    // ownership of the serialized JSON, HTML or iCalendar instead of copying it.
    struct MHD_Response *res;
    if (permanent || !data.len)
        res = MHD_create_response_from_buffer_static(data.len, data.data);
    else {
        void *body = take(data.data);
        res = MHD_create_response_from_buffer_with_free_callback(data.len, body, free);
        if (!res)
            free(body);
    }
    if (!res)
        return MHD_NO;
#define HEADER(k, v) MHD_add_response_header(res, k, v)
    HEADER("Content-Type", mime);
    HEADER("Content-Security-Policy",
           r->household_page ? csp
                             : "default-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors "
                               "'none'; frame-src 'none'; object-src 'none'; form-action 'none'");
    HEADER("Strict-Transport-Security", "max-age=31536000");
    HEADER("X-Content-Type-Options", "nosniff");
    HEADER("X-Robots-Tag", "noindex, nofollow, noarchive");
    HEADER("Cross-Origin-Resource-Policy", "same-origin");
    HEADER("Permissions-Policy",
           r->household_page ? policy
                             : "camera=(), microphone=(), geolocation=(), publickey-credentials-get=(self), "
                               "publickey-credentials-create=(self)");
    HEADER("Referrer-Policy", "no-referrer");
    // Let repeat launches use the public fonts and sunflower artwork locally.
    // All code, private assets and HTML still go through the origin.
    HEADER("Cache-Control", !r->etag     ? "private, no-store"
                            : r->artwork ? "private, max-age=604800"
                                         : "private, no-cache, must-revalidate");
    if (r->etag)
        HEADER("ETag", r->etag);
    if (r->cookie)
        HEADER("Set-Cookie", r->cookie);
#undef HEADER
    enum MHD_Result ok = MHD_queue_response(con, (unsigned)status, res);
    MHD_destroy_response(res);
    return ok;
}
static Bytes view(Str s) {
    return (Bytes){(const Byte *)s, strlen(s)};
}
static Str render_home(J *state) {
    put(state, "site", display_settings((int)num(state, "actor")));
    Str marker = strstr(page, "@@STATE@@"), data = json(state);
    Buffer b CLEAN(drop_buffer) = {0};
    if (!marker || !append(&b, page, (size_t)(marker - page)))
        return NULL;
    // Only JSON goes inside the script tag. Never emit a literal closing tag.
    for (Str p = data;;) {
        Str less = strchr(p, '<');
        if (!less) {
            if (!append(&b, p, strlen(p)))
                return NULL;
            break;
        }
        if (!append(&b, p, (size_t)(less - p)) || !append(&b, "\\u003c", 6))
            return NULL;
        p = less + 1;
    }
    Str rest = marker + 9;
    if (!append(&b, rest, strlen(rest)))
        return NULL;
    Str html = own(b.p);
    b.p = NULL;
    return html;
}
static int serve_asset(Request *r, Connection *con, const Asset *asset, Bytes *data, Str *mime,
                       bool *permanent) {
    *permanent = true;
    *mime = asset->mime;
    r->artwork = !asset->locked && (eq(*mime, "font/woff2") || prefix(*mime, "image/"));
    r->etag = tags[asset - assets];
    if (matches_tag(lookup(con, MHD_HEADER_KIND, "If-None-Match"), r->etag))
        return 304;
    *data = asset->bytes;
    return 200;
}
static int route(Request *r, Client *c, Str path, Str method, Bytes *data, Str *mime, bool *permanent) {
    Connection *con = c->connection;
    bool post = eq(method, "POST");
    if (!eq(lookup(con, MHD_HEADER_KIND, "Host"), site_host))
        return 404;
    if (!post && !IS(method, "GET", "HEAD"))
        return 405;
    if (c->oversize)
        return 413;
    if (post) {
        if (!eq(lookup(con, MHD_HEADER_KIND, "Origin"), site_origin) ||
            !eq(lookup(con, MHD_HEADER_KIND, "Content-Type"), "application/json"))
            return 403;
        r->in = parse_n(c->body.p, c->body.len, true);
        if (!yyjson_mut_is_obj(r->in))
            return 400;
    }
    const Asset *asset = NULL;
    if (!post)
        for (size_t i = 0; i < COUNT(assets); i++)
            if (eq(assets[i].url, path)) {
                asset = &assets[i];
                break;
            }
    if (asset && !asset->locked)
        return serve_asset(r, con, asset, data, mime, permanent);
    if (!connect_db())
        return 500;
    if (!post && prefix(path, "/calendar/")) {
        if (c->escaped || MHD_get_connection_values(con, MHD_GET_ARGUMENT_KIND, NULL, NULL) > 0)
            return 404;
        Str body = "";
        int status = calendar_feed(r, path + 10, eq(method, "GET"),
                                   lookup(con, MHD_HEADER_KIND, "If-None-Match"), &body);
        *data = view(body);
        *mime = "text/calendar; charset=utf-8";
        return status;
    }
    r->secret = lookup(con, MHD_COOKIE_KIND, COOKIE);
    r->sid = *r->secret ? digest(r->secret) : "";
    if (post && prefix(path, "/auth/")) {
        if (eq(path, "/auth/begin"))
            return auth_begin(r, lookup(con, MHD_HEADER_KIND, "X-Forwarded-For"));
        if (eq(path, "/auth/finish"))
            return auth_finish(r);
        if (eq(path, "/auth/logout")) {
            RUN("DELETE FROM sessions WHERE digest=?", TXT(r->sid));
            r->cookie = session_cookie("");
            return 204;
        }
        return 400;
    }
    r->actor = actor_of(r);
    if (!post && (eq(path, "/join") || (eq(path, "/") && r->actor < 0))) {
        *mime = "text/html; charset=utf-8";
        *data = view(gate);
        *permanent = true;
        return 200;
    }
    if (r->actor < 0)
        return 401;
    if (asset)
        return serve_asset(r, con, asset, data, mime, permanent);
    if (eq(path, "/api/drafts")) {
        if (post && eq(str(r->in, "action"), "card.save") && get(r->in, "draft") && get(r->in, "photo")) {
            int status = change(r);
            if (status == 200)
                renew(r);
            return status;
        }
        return draft_request(r, post);
    }
    if (eq(path, "/api/cover"))
        return post ? change_cover(r)
                    : read_cover(lookup(con, MHD_GET_ARGUMENT_KIND, "id"),
                                 lookup(con, MHD_GET_ARGUMENT_KIND, "tag"), data, mime);
    if (eq(path, "/api/alerts"))
        return alerts(r, post);
    if (eq(path, "/api/basket"))
        return basket(r, post);
    if (eq(path, "/api/calendar")) {
        if (post)
            return calendar_settings(r);
        r->out = calendar_status(r->actor);
        return 200;
    }
    if (post) {
        if (eq(path, "/api/timer"))
            return cooking_alert(r);
        if (eq(path, "/api/change")) {
            int status = change(r);
            if (status == 200)
                renew(r);
            return status;
        }
        if (eq(path, "/api/seen"))
            return mark_seen(r);
        if (eq(path, "/api/map-lookup"))
            return map_lookup(r);
        if (eq(path, "/api/handoff"))
            return handoff(r);
    } else {
        if (eq(path, "/")) {
            renew(r);
            if (!exec_sql("BEGIN"))
                return 500;
            r->out = snapshot(r);
            put(r->out, "drafts", private_drafts(r->actor));
            put(r->out, "assisted", B(recipe_enabled));
            if (!commit_db())
                return 500;
            // Separate local progress across sign-ins without exposing the session cookie.
            put(r->out, "resume", S(digest(fmt("resume:%s", r->sid))));
            Str html = render_home(r->out);
            if (!html)
                return 500;
            r->out = NULL;
            r->household_page = true;
            *data = view(html);
            *mime = "text/html; charset=utf-8";
            return 200;
        }
        if (eq(path, "/api/state")) {
            int status = poll_state(r, c);
            if (status == 200 || status == 204)
                renew(r);
            return status;
        }
        if (eq(path, "/api/notes"))
            return read_notes(r, lookup(con, MHD_GET_ARGUMENT_KIND, "id"),
                              lookup(con, MHD_GET_ARGUMENT_KIND, "before"));
        if (eq(path, "/api/places")) {
            r->out = places();
            return 200;
        }
    }
    return 404;
}
static void *start_request(void *cls, Str uri, Connection *con) {
    (void)cls;
    Client *c = calloc(1, sizeof *c);
    if (c) {
        c->connection = con;
        c->escaped = strchr(uri, '%') != NULL;
    }
    return c;
}
static void completed(void *cls, Connection *con, void **state, enum MHD_RequestTerminationCode why) {
    (void)cls;
    (void)con;
    (void)why;
    Client *c = *state;
    if (!c)
        return;
    drop_buffer(&c->body);
    free(c);
    *state = NULL;
}
static enum MHD_Result handle(void *cls, Connection *con, Str path, Str method, Str version_string, Str chunk,
                              size_t *size, void **state) {
    (void)cls;
    (void)version_string;
    Client *c = *state;
    if (!c)
        return MHD_NO;
    if (!c->started) {
        c->started = true;
        return MHD_YES;
    }
    if (*size) {
        const size_t limit = IS(path, "/api/drafts", "/api/cover") ? 500000 : 65536;
        if (!c->oversize && (*size > limit - c->body.len || !append(&c->body, chunk, *size)))
            c->oversize = true;
        *size = 0;
        return MHD_YES;
    }
    begin_scope();
    Request r = {.actor = -1, .now = ms()};
    Bytes data = view("");
    Str mime = "application/json; charset=utf-8";
    bool permanent = false;
    int status = route(&r, c, path, method, &data, &mime, &permanent);
    rollback_db();
    if (r.changed) {
        wake_readers();
        if (r.event)
            wake_delivery();
        if (eq(str(r.in, "action"), "card.save") && yes(r.in, "illustrate"))
            wake_recipes();
    }
    enum MHD_Result ok = MHD_YES;
    if (status) {
        if (mem.bad) {
            status = 500;
            r.out = NULL;
            r.etag = NULL;
            r.cookie = NULL;
        }
        if (status == 422 && r.problem)
            r.out = OBJ(K("message", S(r.problem)));
        if (status >= 400 && status != 409 && status != 422) {
            r.out = NULL;
            data = view("");
        }
        if (r.out) {
            char *encoded = yyjson_mut_val_write(r.out, 0, &data.len);
            if (!encoded) {
                status = 500;
                data = view("");
            } else
                data.data = own(encoded);
        }
        ok = reply(con, &r, status, mime, data, permanent);
    }
    end_scope();
    return ok;
}
#ifndef PE_TEST
int main(int argc, char **argv) {
    umask(0077);
    signal(SIGPIPE, SIG_IGN);
    Str dir = getenv("HOME_DATA");
    if (!dir)
        dir = "private";
    begin_scope();
    if (argc == 2 && eq(argv[1], "shop")) {
        products = parse(store_catalog);
        matcher_model = getenv("BASKET_MODEL");
        int status = products ? shop_request() : 1;
        end_scope();
        return status;
    }
    Str config = getenv("HOME_CONFIG") ? getenv("HOME_CONFIG") : dir;
    if (!load_site(config)) {
        fputs("Missing or invalid household.json in the configuration directory. See "
              "deploy/household.example.json.\n",
              stderr);
        return 1;
    }
    prepare_assets();
    if (!open_store(dir)) {
        fputs("Could not open household storage\n", stderr);
        return 1;
    }
    if (argc != 1) {
        int result = 2;
        if (argc == 3 && eq(argv[1], "invite"))
            result = invite(argv[2]);
        else if (argc == 3 && eq(argv[1], "signout"))
            result = revoke_access(argv[2], false) ? 0 : 1;
        else if (argc == 4 && eq(argv[1], "recover") && eq(argv[3], "--lost-passkey"))
            result = revoke_access(argv[2], true) ? invite(argv[2]) : 1;
        if (result)
            fputs(result == 2
                      ? "Usage: pe-masa [invite PROFILE | signout PROFILE | recover PROFILE --lost-passkey]\n"
                      : "Operation failed. Check the profile (0 or 1) and whether its passkey is already "
                        "registered.\n",
                  stderr);
        close_db(db);
        end_scope();
        return result;
    }
    fido_init(0);
    if (curl_global_init(CURL_GLOBAL_DEFAULT) != CURLE_OK || !vapid_init())
        return 1;
    recipes = parse(catalog);
    products = parse(store_catalog);
    if (!recipes || !products)
        return 1;
    recipe_enabled = load_recipe_key(config);
    if (!recover_recipes())
        return 1;
    int port = getenv("PORT") ? atoi(getenv("PORT")) : 18942;
    if (port < 1 || port > 65535)
        return 2;
    struct sockaddr_in addr = {.sin_family = AF_INET,
                               .sin_port = htons((unsigned short)port),
                               .sin_addr = {.s_addr = htonl(INADDR_LOOPBACK)}};
    sigset_t set;
    sigemptyset(&set);
    sigaddset(&set, SIGINT);
    sigaddset(&set, SIGTERM);
    pthread_sigmask(SIG_BLOCK, &set, NULL);
    struct MHD_Daemon *daemon =
        MHD_start_daemon(MHD_USE_AUTO_INTERNAL_THREAD | MHD_ALLOW_SUSPEND_RESUME, (unsigned short)port, NULL,
                         NULL, handle, NULL, MHD_OPTION_SOCK_ADDR, &addr, MHD_OPTION_THREAD_POOL_SIZE, 4u,
                         MHD_OPTION_CONNECTION_LIMIT, 128u, MHD_OPTION_CONNECTION_MEMORY_LIMIT, (size_t)32768,
                         MHD_OPTION_CONNECTION_TIMEOUT, 15u, MHD_OPTION_URI_LOG_CALLBACK, start_request, NULL,
                         MHD_OPTION_NOTIFY_COMPLETED, completed, NULL, MHD_OPTION_END);
    if (!daemon)
        return 1;
    pthread_t timer, pusher, writer;
    if (recipe_enabled && pthread_create(&writer, NULL, recipe_main, NULL))
        return 1;
    if (pthread_create(&timer, NULL, timer_main, NULL) || pthread_create(&pusher, NULL, delivery_main, NULL))
        return 1;
    int sig = 0;
    sigwait(&set, &sig);
    if (recipe_enabled) {
        atomic_store(&recipe_stop, true);
        wake_recipes();
        pthread_join(writer, NULL);
        OPENSSL_cleanse(recipe_bearer, sizeof recipe_bearer);
    }
    pthread_mutex_lock(&lock);
    stopping = true;
    pthread_cond_signal(&alarm_changed);
    pthread_mutex_unlock(&lock);
    pthread_join(timer, NULL);
    pthread_mutex_lock(&delivery_lock);
    delivery_stop = true;
    pthread_cond_signal(&delivery_ready);
    pthread_mutex_unlock(&delivery_lock);
    MHD_stop_daemon(daemon);
    pthread_join(pusher, NULL);
    join_basket();
    EVP_PKEY_free(vapid);
    close_db(db);
    curl_global_cleanup();
    end_scope();
    return 0;
}
#endif
