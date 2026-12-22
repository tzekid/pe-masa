// Real browser transport over inherited pipes. Each phone has an empty profile,
// its own virtual passkey and a TLS pin scoped to this disposable test.
#include <openssl/pem.h>
#include <openssl/x509v3.h>
#include <spawn.h>
#include <ftw.h>

typedef struct {
    pid_t pid;
    FILE *read, *write;
    int sequence;
    Str session;
} Phone;
static Phone phones[2];
static Str tls_key, tls_cert, tls_pin;
static void test_identity(void) {
    EVP_PKEY *key = EVP_PKEY_Q_keygen(NULL, NULL, "EC", "prime256v1");
    X509 *cert = X509_new();
    CHECK(key && cert && X509_set_version(cert, 2) && ASN1_INTEGER_set(X509_get_serialNumber(cert), 1));
    CHECK(X509_gmtime_adj(X509_getm_notBefore(cert), -60) && X509_gmtime_adj(X509_getm_notAfter(cert), 3600));
    CHECK(X509_set_pubkey(cert, key));
    X509_NAME *subject = X509_NAME_new();
    CHECK(subject);
    CHECK(X509_NAME_add_entry_by_txt(subject, "CN", MBSTRING_ASC, (const Byte *)site_host, -1, -1, 0));
    CHECK(X509_set_subject_name(cert, subject) && X509_set_issuer_name(cert, subject));
    X509_NAME_free(subject);
    X509_EXTENSION *san = X509V3_EXT_conf_nid(NULL, NULL, NID_subject_alt_name, fmt("DNS:%s", site_host));
    CHECK(san && X509_add_ext(cert, san, -1) && X509_sign(cert, key, EVP_sha256()) > 0);
    X509_EXTENSION_free(san);
    BIO *b = BIO_new(BIO_s_mem());
    char *s;
    CHECK(b && PEM_write_bio_PrivateKey(b, key, NULL, NULL, 0, NULL, NULL));
    long n = BIO_get_mem_data(b, &s);
    CHECK(n > 0);
    tls_key = copy_n(s, (size_t)n);
    BIO_reset(b);
    CHECK(PEM_write_bio_X509(b, cert));
    n = BIO_get_mem_data(b, &s);
    CHECK(n > 0);
    tls_cert = copy_n(s, (size_t)n);
    Byte *der = NULL, hash[32];
    unsigned size;
    int length = i2d_PUBKEY(key, &der);
    CHECK(length > 0 && EVP_Digest(der, (size_t)length, hash, &size, EVP_sha256(), NULL) && size == 32);
    Byte *raw = (Byte *)buf(48);
    CHECK(EVP_EncodeBlock(raw, hash, 32) > 0);
    tls_pin = (Str)raw;
    OPENSSL_free(der);
    BIO_free(b);
    X509_free(cert);
    EVP_PKEY_free(key);
}
static J *call(Phone *p, Str method, J *params) {
    int id = ++p->sequence;
    J *request = OBJ(K("id", N(id)), K("method", S(method)), K("params", params ? params : obj()),
                     K("sessionId", p->session ? S(p->session) : NULL));
    CHECK(fprintf(p->write, "%s%c", json(request), 0) > 0 && fflush(p->write) == 0);
    for (;;) {
        char *line = NULL;
        size_t cap = 0;
        ssize_t n = getdelim(&line, &cap, 0, p->read);
        CHECK(n > 0);
        J *msg = parse_n(line, (size_t)n - 1, false);
        free(line);
        CHECK(msg && !eq(str(msg, "method"), "Runtime.exceptionThrown"));
        if (num(msg, "id") != id)
            continue;
        if (get(msg, "error"))
            fprintf(stderr, "%s: %s\n", method, str(get(msg, "error"), "message"));
        CHECK(!get(msg, "error"));
        return get(msg, "result");
    }
}
static J *js(Phone *p, Str code) {
    J *result = call(p, "Runtime.evaluate",
                     OBJ(K("expression", S(code)), K("returnByValue", B(true)), K("userGesture", B(true)),
                         K("awaitPromise", B(true))));
    if (get(result, "exceptionDetails"))
        fprintf(stderr, "Browser script: %s\n", str(get(result, "result"), "description"));
    CHECK(!get(result, "exceptionDetails"));
    return get(get(result, "result"), "value");
}
static void wait_ui(Phone *p, Str expr) {
    I until = mono() + 10000;
    do {
        if (yyjson_mut_is_true(js(p, fmt("!!(%s)", expr))))
            return;
        usleep(65000);
    } while (mono() < until);
    fprintf(stderr, "Timed out: %s\n%s\n", expr, as_str(js(p, "document.body?.innerText.slice(0,480)")));
    exit(1);
}
static void see(Phone *p, Str text) {
    wait_ui(p, fmt("document.body?.innerText.includes(%s)", json(S(text))));
}
static void click(Phone *p, Str selector) {
    Str el = fmt("document.querySelector(%s)", json(S(selector)));
    wait_ui(p, fmt("%s?.offsetWidth && !%s.disabled&&!document.body.classList.contains('working')", el, el));
    js(p, fmt("%s.click()", el));
}
static void tap(Phone *p, Str action) {
    click(p, fmt("[data-do='%s']", action));
}
static void swipe(Phone *p, Str selector, int dx, int dy) {
    J *start = js(p, fmt("(()=>{const b=document.querySelector(%s).getBoundingClientRect();"
                         "return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2)}})()",
                         json(S(selector))));
    for (int i = 0; i <= 6; i++) {
        J *points = arr();
        if (i < 6)
            push(points,
                 OBJ(K("x", N(num(start, "x") + dx * i / 5)), K("y", N(num(start, "y") + dy * i / 5))));
        call(p, "Input.dispatchTouchEvent",
             OBJ(K("type", S(!i      ? "touchStart"
                             : i < 6 ? "touchMove"
                                     : "touchEnd")),
                 K("touchPoints", points)));
    }
}
static void tab(Phone *p, Str name) {
    click(p, fmt("nav [data-value='%s']", name));
}
static void fill(Phone *p, Str selector, Str value) {
    js(p, fmt("(()=>{const e=document.querySelector(%s);e.value=%s;e.dispatchEvent(new "
              "Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()",
              json(S(selector)), json(S(value))));
}
static void size_phone(Phone *p, int width) {
    call(p, "Emulation.setDeviceMetricsOverride",
         OBJ(K("width", N(width)), K("height", N(780)), K("deviceScaleFactor", N(1)), K("mobile", B(true))));
}
static void navigate(Phone *p, Str suffix) {
    call(p, "Page.navigate", OBJ(K("url", S(fmt("%s%s", site_origin, suffix)))));
}
extern char **environ;
static Phone *join_phone(int actor, Str dir, int port) {
    Phone *p = &phones[actor];
    int in[2], out[2];
    CHECK(!pipe(in) && !pipe(out));
    for (int i = 0; i < 2; i++) {
        fcntl(in[i], F_SETFD, FD_CLOEXEC);
        fcntl(out[i], F_SETFD, FD_CLOEXEC);
    }
    Str bin = getenv("CHROME");
#ifdef __APPLE__
    if (!bin)
        bin = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
#else
    if (!bin)
        bin = "/usr/bin/chromium";
#endif
    Str args[] = {bin,
                  "--headless",
                  "--disable-sync",
                  "--no-first-run",
                  "--no-default-browser-check",
                  "--disable-background-networking",
                  "--disable-component-update",
                  "--remote-debugging-pipe",
                  "--no-proxy-server",
                  fmt("--user-data-dir=%s/browser-%d", dir, actor),
                  fmt("--ignore-certificate-errors-spki-list=%s", tls_pin),
                  fmt("--host-resolver-rules=MAP %s 127.0.0.1:%d, MAP * ~NOTFOUND", site_host, port),
                  "about:blank",
                  NULL};
    posix_spawn_file_actions_t actions;
    CHECK(!posix_spawn_file_actions_init(&actions));
    CHECK(!posix_spawn_file_actions_adddup2(&actions, in[0], 3) &&
          !posix_spawn_file_actions_adddup2(&actions, out[1], 4));
    CHECK(!posix_spawn_file_actions_addopen(&actions, 2, "/dev/null", O_WRONLY, 0));
    CHECK(!posix_spawn(&p->pid, bin, &actions, NULL, (char *const *)args, environ));
    posix_spawn_file_actions_destroy(&actions);
    close(in[0]);
    close(out[1]);
    p->write = fdopen(in[1], "w");
    p->read = fdopen(out[0], "r");
    CHECK(p->write && p->read);
    Str target = str(call(p, "Target.createTarget", OBJ(K("url", S("about:blank")))), "targetId");
    p->session = str(call(p, "Target.attachToTarget", OBJ(K("targetId", S(target)), K("flatten", B(true)))),
                     "sessionId");
    CHECK(*p->session);
    call(p, "Runtime.enable", NULL);
    call(p, "WebAuthn.enable", NULL);
    call(p, "WebAuthn.addVirtualAuthenticator",
         OBJ(K("options", parse("{\"protocol\":\"ctap2\",\"transport\":\"internal\",\"hasResidentKey\":true,"
                                "\"hasUserVerification\":true,\"isUserVerified\":true,"
                                "\"automaticPresenceSimulation\":true}"))));
    size_phone(p, actor ? 375 : 390);
    Str code = token();
    CHECK(RUN("INSERT INTO members(actor,invite,until) VALUES(?,?,?)", INT(actor), TXT(digest(code)),
              INT(ms() + 60000)) == 1);
    navigate(p, fmt("/join#%s", code));
    see(p, "Create my passkey");
    click(p, "#unlock");
    wait_ui(p, "document.querySelector('main .schedule')");
    see(p, people[actor]);
    return p;
}
// Optional visual evidence from the isolated, synthetic profiles.
static void capture(Phone *p, Str name) {
    Str dir = getenv("CAPTURES");
    if (!dir)
        return;
    js(p, "document.fonts.ready.then(()=>Promise.all(Array.from(document.images, "
          "i=>i.decode().catch(()=>{}))))");
    Str raw = str(call(p, "Page.captureScreenshot", NULL), "data");
    size_t n = strlen(raw);
    CHECK(n > 4 && n < 8000000 && n % 4 == 0);
    Byte *bytes = (Byte *)buf(n);
    int decoded = EVP_DecodeBlock(bytes, (const Byte *)raw, (int)n);
    CHECK(decoded > 2);
    size_t count = (size_t)decoded - (raw[n - 1] == '=') - (raw[n - 2] == '=');
    FILE *f = fopen(fmt("%s/%s.png", dir, name), "wb");
    CHECK(f && fwrite(bytes, 1, count, f) == count && fclose(f) == 0);
}
static void stop_phones(void) {
    for (size_t i = 0; i < 2; i++) {
        Phone *p = &phones[i];
        if (p->pid <= 0)
            continue;
        if (p->write) {
            fprintf(p->write, "{\"id\":%d,\"method\":\"Browser.close\"}%c", ++p->sequence, 0);
            fclose(p->write);
        }
        for (int tries = 0; tries < 50; tries++) {
            if (waitpid(p->pid, NULL, WNOHANG) == p->pid) {
                p->pid = 0;
                break;
            }
            usleep(60000);
        }
        if (p->pid > 0) {
            kill(p->pid, SIGKILL);
            waitpid(p->pid, NULL, 0);
            p->pid = 0;
        }
        if (p->read)
            fclose(p->read);
    }
}
