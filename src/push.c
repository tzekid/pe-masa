#include "domain.h"
#include <ece/keys.h>
#include <openssl/ecdsa.h>
#include <openssl/crypto.h>

static EVP_PKEY *vapid;
static char vapid_public[90];
static pthread_mutex_t delivery_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t delivery_ready = PTHREAD_COND_INITIALIZER;
static bool dirty = true, delivery_stop = false;
static void wake_delivery(void) {
    pthread_mutex_lock(&delivery_lock);
    dirty = true;
    pthread_cond_signal(&delivery_ready);
    pthread_mutex_unlock(&delivery_lock);
}
static bool vapid_init(void) {
    Byte exported[65];
    Str saved = NULL;
    {
        QUERY(q, "SELECT value FROM settings WHERE key='vapid'");
        if (next(q))
            saved = cs(q, 0);
    }
    if (saved) {
        Str dot = strchr(saved, '.');
        if (!dot)
            return false;
        Bytes key = un64(copy_n(saved, (size_t)(dot - saved)));
        if (key.len != 32)
            return false;
        vapid = ece_import_private_key(key.data, key.len);
    } else
        vapid = ece_generate_key();
    if (!vapid || !ece_export_public_key(vapid, exported, sizeof exported))
        return false;
    Str public = b64(exported, sizeof exported);
    if (strlen(public) >= sizeof vapid_public)
        return false;
    strcpy(vapid_public, public);
    if (saved)
        return eq(public, strchr(saved, '.') + 1);
    Byte key[32];
    if (!ece_export_private_key(vapid, key, sizeof key))
        return false;
    return RUN("INSERT INTO settings VALUES('vapid',?)", TXT(fmt("%s.%s", b64(key, sizeof key), public))) ==
           1;
}
static void free_md(EVP_MD_CTX **p) {
    EVP_MD_CTX_free(*p);
}
static void free_signature(ECDSA_SIG **s) {
    ECDSA_SIG_free(*s);
}
static void free_key(EVP_PKEY **v) {
    EVP_PKEY_free(*v);
}
static Str authorization(Str audience) {
    // RFC 8292. OpenSSL signs the JWT, then DER is converted to JOSE's fixed fields.
    static Str header = "eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCJ9";
    Str claims = json(OBJ(K("aud", S(audience)), K("exp", N(time(NULL) + 3600)), K("sub", S(site_origin))));
    Str input = fmt("%s.%s", header, b64(claims, strlen(claims)));
    EVP_MD_CTX *ctx CLEAN(free_md) = EVP_MD_CTX_new();
    Byte der[96], raw[64];
    size_t size = sizeof der;
    if (!ctx || EVP_DigestSignInit(ctx, NULL, EVP_sha256(), NULL, vapid) != 1 ||
        EVP_DigestSign(ctx, der, &size, (const Byte *)input, strlen(input)) != 1)
        return NULL;
    const Byte *ptr = der;
    ECDSA_SIG *sig CLEAN(free_signature) = d2i_ECDSA_SIG(NULL, &ptr, (long)size);
    if (!sig || BN_bn2binpad(ECDSA_SIG_get0_r(sig), raw, 32) != 32 ||
        BN_bn2binpad(ECDSA_SIG_get0_s(sig), raw + 32, 32) != 32)
        return NULL;
    return fmt("Authorization: vapid t=%s.%s, k=%s", input, b64(raw, sizeof raw), vapid_public);
}
static Str push_origin(Str endpoint) {
    if (!prefix(endpoint, "https://") || strlen(endpoint) > 3000 || strpbrk(endpoint, "# \r\n\t\\"))
        return NULL;
    Str end = strchr(endpoint + 8, '/');
    if (!end || strlen(end) < 5)
        return NULL;
    Str host = copy_n(endpoint + 8, (size_t)(end - endpoint - 8));
    if (!IS(host, "web.push.apple.com", "fcm.googleapis.com", "updates.push.services.mozilla.com",
            "push.services.mozilla.com"))
        return NULL;
    return fmt("https://%s", host);
}
static bool sub_keys(J *s, Bytes *key, Bytes *auth) {
    J *keys = get(s, "keys");
    *key = un64(str(keys, "p256dh"));
    *auth = un64(str(keys, "auth"));
    if (auth->len != 16 || key->len != 65 || key->data[0] != 4)
        return false;
    EVP_PKEY *pk CLEAN(free_key) = ece_import_public_key(key->data, key->len);
    return pk != NULL;
}
static J *alert_body(J *u, bool details, int count) {
    Str k = str(u, "kind"), target = str(u, "target"), title = "pe masă",
        body = "Your household has an update.";
    Str meal = slot_key(target) ? ((Str[]){"Breakfast", "Lunch", "Dinner"})[target[11] - '0'] : "Meal";
    if (eq(k, "timer"))
        body = "Time’s up. Check your cooking timer.";
    else if (eq(k, "test"))
        body = "Alerts are working on this device.";
    else if (eq(k, "card"))
        body = "Your shared cookbook has changed.";
    else if (eq(k, "recipeReply"))
        body = "A new note on a recipe.";
    else if (IS(k, "task", "assignment"))
        body = "Your shared tasks have changed.";
    else if (eq(k, "place"))
        body = "A new place to explore together.";
    else if (eq(k, "placeReply"))
        body = "New reply about a saved place.";
    else if (eq(k, "outing.reply"))
        body = "New message about an outing.";
    else if (eq(k, "outing.propose"))
        body = "An outing is waiting for your reply.";
    else if (eq(k, "outing.accept"))
        body = "Your outing is confirmed.";
    else if (eq(k, "outing.cancel"))
        body = "An outing was cancelled.";
    else if (prefix(k, "outing."))
        body = "Your outing plans have changed.";
    else if (eq(k, "reply"))
        body = fmt("New reply about %s", slot_key(target) ? slots[target[11] - '0'] : "a meal");
    else if (details && slot_key(target)) {
        title = str(u, "title");
        body = str(u, "detail");
    } else if (eq(k, "ask"))
        body = fmt("%s question waiting for you", meal);
    else if (eq(k, "propose"))
        body = fmt("%s proposal to review", meal);
    else if (eq(k, "accept"))
        body = fmt("%s agreed", meal);
    else if (eq(k, "cancel"))
        body = fmt("%s cancelled", meal);
    else if (eq(k, "pass"))
        body = fmt("%s decision updated", meal);
    else if (eq(k, "apart"))
        body = fmt("%s plans changed", meal);
    // Targets are server-issued slot keys or URL-safe identifiers. Keep the
    // original fields for workers installed before declarative push shipped.
    I rev = num(u, "rev");
    J *notice = OBJ(K("title", S(title)), K("body", S(body)), K("tag", S(fmt("pe-%s", target))),
                    K("navigate", S(fmt("%s/#open=%s&rev=%lld", site_origin, target, rev))),
                    K("data", OBJ(K("target", S(target)), K("rev", N(rev)))));
    J *message = OBJ(K("web_push", N(8030)), K("notification", notice), K("title", S(title)),
                     K("body", S(body)), K("target", S(target)), K("rev", N(rev)));
    if (!eq(k, "timer")) {
        put(notice, "app_badge", S(fmt("%d", count)));
        put(message, "count", N(count));
    }
    return message;
}
static size_t discard(char *data, size_t sz, size_t count, void *user) {
    (void)data;
    (void)user;
    return sz * count;
}
static int post_envelope(Str url, Str auth, Str topic, Bytes data) {
    CURL *c = curl_easy_init();
    if (!c)
        return 0;
    struct curl_slist *headers = NULL;
    Str fields[] = {auth,
                    "Content-Encoding: aes128gcm",
                    "Content-Type: application/octet-stream",
                    prefix(topic, "timer:") ? "TTL: 30" : "TTL: 3600",
                    "Urgency: high",
                    fmt("Topic: %.24s", digest(topic))};
    for (size_t i = 0; i < COUNT(fields); i++) {
        struct curl_slist *h = curl_slist_append(headers, fields[i]);
        if (!h) {
            curl_slist_free_all(headers);
            curl_easy_cleanup(c);
            return 0;
        }
        headers = h;
    }
    curl_easy_setopt(c, CURLOPT_URL, url);
    curl_easy_setopt(c, CURLOPT_NOSIGNAL, 1L);
    curl_easy_setopt(c, CURLOPT_TIMEOUT_MS, 9000L);
    curl_easy_setopt(c, CURLOPT_HTTPHEADER, headers);
    curl_easy_setopt(c, CURLOPT_POSTFIELDS, (const char *)data.data);
    curl_easy_setopt(c, CURLOPT_POSTFIELDSIZE, (long)data.len);
    curl_easy_setopt(c, CURLOPT_WRITEFUNCTION, discard);
    long code = 0;
    if (!curl_easy_perform(c))
        curl_easy_getinfo(c, CURLINFO_RESPONSE_CODE, &code);
    curl_slist_free_all(headers);
    curl_easy_cleanup(c);
    return (int)code;
}
typedef int (*SendEnvelope)(Str, Str, Str, Bytes);
static int send_alert(J *sub, int actor, J *u, bool details, SendEnvelope send) {
    Str endpoint = str(sub, "endpoint"), origin = push_origin(endpoint);
    Bytes key, auth;
    if (!origin || !sub_keys(sub, &key, &auth))
        return 400;
    int count;
    {
        QUERY(q, "SELECT count(DISTINCT target) FROM updates WHERE recipient=? AND seen=0", INT(actor));
        if (!next(q))
            return 0;
        count = (int)ci(q, 0);
    }
    Str body = json(alert_body(u, details, count)), v = authorization(origin);
    size_t size = ece_aes128gcm_payload_max_length(4096, 0, strlen(body));
    if (!v || !size || size > 4096)
        return 400;
    Byte *bytes = (Byte *)buf(size);
    if (ece_webpush_aes128gcm_encrypt(key.data, key.len, auth.data, auth.len, 4096, 0, (const Byte *)body,
                                      strlen(body), bytes, &size) != ECE_OK)
        return 400;
    int code = send(endpoint, v, str(u, "target"), (Bytes){bytes, size});
    if (code == 404 || code == 410)
        RUN("DELETE FROM devices WHERE endpoint=? AND actor=?", TXT(endpoint), INT(actor));
    return code;
}
// A timer is local unless its cook asks for a phone alert. The opaque ID
// changes on every resume so late cancellation cannot stop the next run.
static int cooking_alert(Request *r) {
    Str id = str(r->in, "timer"), device = str(r->in, "device"), endpoint;
    if (!integer(get(r->in, "actor"), r->actor, r->actor) || !id_ok(id) ||
        !integer(get(r->in, "delay"), 0, 12 * 3600000))
        return 400;
    I delay = num(r->in, "delay");
    if (!exec_sql("BEGIN IMMEDIATE"))
        return 500;
    {
        QUERY(q, "SELECT endpoint FROM devices WHERE session=? AND actor=?", TXT(r->sid), INT(r->actor));
        if (!next(q))
            return 409;
        endpoint = cs(q, 0);
        if (!eq(device, digest(endpoint)))
            return 409;
    }
    if (!delay)
        RUN("DELETE FROM cooking_alerts WHERE endpoint=? AND timer=?", TXT(endpoint), TXT(id));
    else {
        RUN("DELETE FROM cooking_alerts WHERE endpoint=? AND due<?", TXT(endpoint), INT(r->now - 30000));
        if (RUN("INSERT INTO cooking_alerts SELECT ?1,?2,?3 WHERE "
                "(SELECT count(*) FROM cooking_alerts WHERE endpoint=?1 AND timer<>?2)<2 "
                "ON CONFLICT(endpoint,timer) DO UPDATE SET due=excluded.due",
                TXT(endpoint), TXT(id), INT(r->now + delay)) != 1)
            return 409;
    }
    if (!commit_db())
        return 500;
    wake_delivery();
    return 204;
}
static int alerts(Request *r, bool configure) {
    Str op = configure ? str(r->in, "action") : "";
    bool details = yes(r->in, "details");
    if (configure && !integer(get(r->in, "actor"), r->actor, r->actor))
        return 400;
    if (eq(op, "on")) {
        J *v = get(r->in, "subscription");
        Str ep = str(v, "endpoint");
        Bytes k, a;
        if (!push_origin(ep) || !sub_keys(v, &k, &a))
            return 400;
        J *clean = OBJ(K("endpoint", S(ep)),
                       K("keys", OBJ(K("auth", S(b64(a.data, a.len))), K("p256dh", S(b64(k.data, k.len))))));
        if (!exec_sql("BEGIN IMMEDIATE"))
            return 500;
        RUN("DELETE FROM devices WHERE session=? OR endpoint=?", TXT(r->sid), TXT(ep));
        RUN("INSERT INTO devices VALUES(?,?,?,?,?)", TXT(ep), INT(r->actor), TXT(r->sid), TXT(json(clean)),
            INT(details));
        if (!commit_db())
            return 500;
    } else if (eq(op, "off"))
        RUN("DELETE FROM devices WHERE session=?", TXT(r->sid));
    else if (eq(op, "details"))
        RUN("UPDATE devices SET details=? WHERE session=?", INT(details), TXT(r->sid));
    else if (eq(op, "test")) {
        J *sub = NULL;
        {
            QUERY(q, "SELECT subscription FROM devices WHERE session=?", TXT(r->sid));
            if (!next(q))
                return 400;
            sub = cj(q, 0);
        }
        int code = send_alert(sub, r->actor, OBJ(K("kind", S("test")), K("target", S("alerts"))), false,
                              post_envelope);
        if (code == 404 || code == 410)
            return reject(r, "This subscription expired. Connect this device again.");
        if (code < 200 || code >= 300)
            return reject(r, "The push service did not accept the test. Try again shortly.");
    } else if (configure)
        return 400;
    QUERY(q,
          "SELECT (SELECT details FROM devices WHERE session=?1 LIMIT 1),"
          "EXISTS(SELECT 1 FROM devices d JOIN sessions s ON s.digest=d.session AND s.actor=d.actor "
          "WHERE s.expires>?2 AND d.actor<>?3),"
          "EXISTS(SELECT 1 FROM devices d JOIN sessions s ON s.digest=d.session AND s.actor=d.actor "
          "WHERE s.expires>?2 AND d.actor=?3 AND d.session<>?1),"
          "(SELECT endpoint FROM devices WHERE session=?1 LIMIT 1)",
          TXT(r->sid), INT(r->now), INT(r->actor));
    if (!next(q))
        return 500;
    r->out = OBJ(K("enabled", B(sqlite3_column_type(q, 0) != SQLITE_NULL)), K("details", B(ci(q, 0))),
                 K("actor", N(r->actor)), K("partner", B(ci(q, 1))), K("elsewhere", B(ci(q, 2))),
                 K("device", sqlite3_column_type(q, 3) != SQLITE_NULL ? S(digest(cs(q, 3))) : NULL),
                 K("publicKey", S(vapid_public)));
    return 200;
}
// Return an absolute deadline, zero for more work, or -1 to wait for a commit.
static I deliver_update(SendEnvelope send) {
    I now = ms(), rev, attempts, actor;
    J *sub = NULL, *u = NULL;
    bool details = false;
    Str endpoint;
    {
        QUERY(q, "SELECT "
                 "q.rev,q.endpoint,q.due,q.attempts,d.details,d.subscription,s.expires,u.recipient,u.info,u."
                 "seen FROM push_queue q JOIN updates u ON q.rev=u.rev JOIN devices d ON "
                 "q.endpoint=d.endpoint JOIN sessions s ON s.digest=d.session WHERE d.actor=u.recipient AND "
                 "s.actor=d.actor ORDER BY q.due,q.rev LIMIT 1");
        if (!next(q))
            return mem.bad ? now + 5000 : -1;
        if (ci(q, 2) > now)
            return ci(q, 2);
        rev = ci(q, 0);
        endpoint = cs(q, 1);
        attempts = ci(q, 3);
        actor = ci(q, 7);
        details = ci(q, 4);
        if (!ci(q, 9) && ci(q, 6) > now) {
            sub = cj(q, 5);
            u = cj(q, 8);
        }
    }
    static const int backoff[] = {2, 10, 60, 300, 900};
    if (u && sub && now - num(u, "when") < 3600000) {
        int code = send_alert(sub, (int)actor, u, details, send);
        if ((!code || code == 408 || code == 429 || code >= 500) && attempts >= 0 &&
            (size_t)attempts < COUNT(backoff)) {
            RUN("UPDATE push_queue SET attempts=attempts+1,due=? WHERE rev=? AND endpoint=?",
                INT(ms() + 1000LL * backoff[attempts]), INT(rev), TXT(endpoint));
            return mem.bad ? now + 5000 : 0;
        }
    }
    RUN("DELETE FROM push_queue WHERE rev=? AND endpoint=?", INT(rev), TXT(endpoint));
    return mem.bad ? now + 5000 : 0;
}
static I deliver_one(SendEnvelope send) {
    I due = -1, now = ms();
    Str endpoint = NULL, timer = NULL;
    J *sub = NULL;
    int actor = 0;
    {
        QUERY(q, "SELECT a.due,a.endpoint,a.timer,d.subscription,d.actor,s.expires FROM cooking_alerts a "
                 "JOIN devices d ON a.endpoint=d.endpoint JOIN sessions s ON d.session=s.digest "
                 "AND d.actor=s.actor ORDER BY a.due LIMIT 1");
        if (next(q) && (due = ci(q, 0)) <= now) {
            endpoint = cs(q, 1);
            timer = cs(q, 2);
            if (ci(q, 5) > now && now - due < 30000) {
                sub = cj(q, 3);
                actor = (int)ci(q, 4);
            }
        }
    }
    if (mem.bad)
        return now + 1000;
    if (endpoint) {
        // Claim once. A stop, sign-out or opt-out that won this race suppresses delivery.
        if (RUN("DELETE FROM cooking_alerts WHERE endpoint=? AND timer=? AND due=?", TXT(endpoint),
                TXT(timer), INT(due)) == 1 &&
            sub)
            send_alert(sub, actor, OBJ(K("kind", S("timer")), K("target", S(fmt("timer:%s", timer)))), false,
                       send);
        return mem.bad ? now + 1000 : 0;
    }
    I update = deliver_update(send);
    return due >= 0 && (update < 0 || due < update) ? due : update;
}
static struct timespec deadline(I when) {
    return (struct timespec){.tv_sec = when / 1000, .tv_nsec = (when % 1000) * 1000000};
}
static int wait_for(pthread_cond_t *cond, pthread_mutex_t *mutex, I delay) {
    if (delay <= 0)
        return ETIMEDOUT;
#ifdef __APPLE__
    struct timespec t = deadline(delay);
    return pthread_cond_timedwait_relative_np(cond, mutex, &t);
#else
    struct timespec t = deadline(mono() + delay);
    return pthread_cond_clockwait(cond, mutex, CLOCK_MONOTONIC, &t);
#endif
}
static void *delivery_main(void *unused) {
    (void)unused;
    I due = -1;
    for (;;) {
        pthread_mutex_lock(&delivery_lock);
        while (!delivery_stop && !dirty && due != 0) {
            if (due < 0)
                pthread_cond_wait(&delivery_ready, &delivery_lock);
            else {
                if (wait_for(&delivery_ready, &delivery_lock, due - ms()) == ETIMEDOUT)
                    break;
            }
        }
        bool stop = delivery_stop;
        dirty = false;
        pthread_mutex_unlock(&delivery_lock);
        if (stop)
            return NULL;
        begin_scope();
        due = connect_db() ? deliver_one(post_envelope) : ms() + 5000;
        end_scope();
    }
}
