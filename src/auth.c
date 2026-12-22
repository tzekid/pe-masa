#include "domain.h"
#include <fido.h>
#include <cbor.h>
#include <fido/es256.h>
#include <openssl/crypto.h>

enum { SESSION_SECONDS = 14 * 86400 };
typedef struct {
    I until;
    uint64_t source;
    int actor;
    char nonce[44], challenge[44], handle[44], invite[65];
} Challenge;
static Challenge pending[256];
static pthread_mutex_t challenge_lock = PTHREAD_MUTEX_INITIALIZER;
static bool consume(Challenge *c, Str nonce, I now) {
    bool found = false;
    if (strlen(nonce) != 43)
        return false;
    pthread_mutex_lock(&challenge_lock);
    for (size_t i = 0; i < COUNT(pending); i++) {
        if (pending[i].until > now && CRYPTO_memcmp(nonce, pending[i].nonce, 43) == 0) {
            *c = pending[i];
            pending[i] = (Challenge){0};
            found = true;
            break;
        }
    }
    pthread_mutex_unlock(&challenge_lock);
    return found;
}
static int auth_begin(Request *r, Str forwarded) {
    Str code = str(r->in, "code");
    Challenge c = {.until = r->now + 120000, .actor = -1};
    memcpy(c.nonce, token(), 44);
    memcpy(c.challenge, token(), 44);
    J *options = OBJ(K("challenge", S(c.challenge)), K("timeout", N(90000)));
    if (*code) {
        if (strlen(code) != 43)
            return 403;
        memcpy(c.invite, digest(code), 65);
        QUERY(q, "SELECT actor FROM members WHERE invite=? AND until>? AND passkey IS NULL", TXT(c.invite),
              INT(r->now));
        if (!next(q))
            return 403;
        c.actor = (int)ci(q, 0);
        memcpy(c.handle, token(), 44);
        put(options, "rp", OBJ(K("id", S(site_host)), K("name", S("pe masă"))));
        put(options, "user",
            OBJ(K("id", S(c.handle)), K("name", S(people[c.actor])), K("displayName", S(people[c.actor]))));
        put(options, "authenticatorSelection",
            OBJ(K("authenticatorAttachment", S("platform")), K("residentKey", S("required")),
                K("requireResidentKey", B(true)), K("userVerification", S("required"))));
        J *params = arr();
        push(params, OBJ(K("alg", N(COSE_ES256)), K("type", S("public-key"))));
        put(options, "pubKeyCredParams", params);
        put(options, "attestation", S("none"));
    } else {
        put(options, "rpId", S(site_host));
        put(options, "userVerification", S("required"));
    }
    // The local proxy appends the client address at the right. Bound
    // outstanding requests from one client without persisting an address.
    Str last = strrchr(forwarded, ',');
    Str source = trim(last ? last + 1 : forwarded);
    memcpy(&c.source, digest(source), sizeof c.source);
    pthread_mutex_lock(&challenge_lock);
    Challenge *slot = NULL;
    unsigned outstanding = 0;
    for (size_t i = 0; i < COUNT(pending); i++) {
        Challenge *q = &pending[i];
        if (q->until <= r->now)
            slot = q;
        else if (q->source == c.source && q->actor == c.actor)
            outstanding++;
    }
    if (outstanding >= 16)
        slot = NULL;
    if (slot)
        *slot = c;
    pthread_mutex_unlock(&challenge_lock);
    if (!slot)
        return 429;
    r->out = OBJ(K("options", options), K("nonce", S(c.nonce)));
    return 200;
}
// Public keys already stored by both earlier backends use canonical COSE EC2,
// ES256 and P-256. Preserve that representation for rollback and interoperability.
static const Byte xy_prefix[] = {0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20};
static const Byte y_prefix[] = {0x22, 0x58, 0x20};
static bool load_key(Bytes cose, es256_pk_t *pk) {
    if (cose.len != 77 || memcmp(cose.data, xy_prefix, sizeof xy_prefix) ||
        memcmp(cose.data + 42, y_prefix, sizeof y_prefix))
        return false;
    Byte xy[64];
    memcpy(xy, cose.data + 10, 32);
    memcpy(xy + 32, cose.data + 45, 32);
    return es256_pk_from_ptr(pk, xy, sizeof xy) == FIDO_OK;
}
enum { ELIGIBLE = 8, BACKED_UP = 16 };
static bool flags_ok(unsigned f) {
    return (f & 5) == 5 && (!(f & BACKED_UP) || (f & ELIGIBLE));
}
// A WebAuthn "none" response contains a mandatory empty attStmt.
// libfido2's general attestation reader rejects that map on some libcbor
// builds. Decode the envelope with libcbor and delegate authData to libfido2.
static bool read_registration(fido_cred_t *cred, Bytes att) {
    struct cbor_load_result result = {0};
    cbor_item_t *root = cbor_load(att.data, att.len, &result);
    if (!root)
        return false;
    bool ok = false, none = false, empty = false;
    const Byte *auth = NULL;
    size_t len = 0;
    if (result.read != att.len || !cbor_isa_map(root) || !cbor_map_is_definite(root) ||
        cbor_map_size(root) != 3)
        goto done;
    struct cbor_pair *pairs = cbor_map_handle(root);
    for (int i = 0; i < 3; i++) {
        cbor_item_t *k = pairs[i].key, *v = pairs[i].value;
        if (!cbor_isa_string(k) || !cbor_string_is_definite(k))
            goto done;
        size_t n = cbor_string_length(k);
        const Byte *name = cbor_string_handle(k);
        if (n == 3 && !memcmp(name, "fmt", 3)) {
            none = cbor_isa_string(v) && cbor_string_is_definite(v) && cbor_string_length(v) == 4 &&
                   !memcmp(cbor_string_handle(v), "none", 4);
        } else if (n == 7 && !memcmp(name, "attStmt", 7)) {
            empty = cbor_isa_map(v) && cbor_map_is_definite(v) && cbor_map_size(v) == 0;
        } else if (n == 8 && !memcmp(name, "authData", 8) && cbor_isa_bytestring(v) &&
                   cbor_bytestring_is_definite(v)) {
            auth = cbor_bytestring_handle(v);
            len = cbor_bytestring_length(v);
        }
    }
    ok = none && empty && auth && len >= 55 && fido_cred_set_authdata_raw(cred, auth, len) == FIDO_OK;
done:
    cbor_decref(&root);
    return ok;
}
static bool enroll(Request *r, Challenge *c, J *response, Bytes raw, Bytes client, Str id) {
    Bytes att = un64(str(response, "attestationObject"));
    fido_cred_t *cred CLEAN(fido_cred_free) = fido_cred_new();
    if (!cred || !att.len || att.len > 16384 || fido_cred_set_type(cred, COSE_ES256) ||
        fido_cred_set_clientdata(cred, client.data, client.len) || !read_registration(cred, att))
        return false;
    // No attestation is requested. Check RP, presence, verification and the supplied
    // identifier before consuming the single-use invitation in the transaction.
    Byte hash[32];
    unsigned n = 0;
    if (!EVP_Digest(site_host, strlen(site_host), hash, &n, EVP_sha256(), NULL) || n != 32)
        return false;
    unsigned flags = fido_cred_flags(cred);
    if (fido_cred_type(cred) != COSE_ES256 || !flags_ok(flags) || !(flags & CTAP_AUTHDATA_ATT_CRED) ||
        fido_cred_authdata_raw_len(cred) < 55 || memcmp(hash, fido_cred_authdata_raw_ptr(cred), 32) ||
        raw.len != fido_cred_id_len(cred) || memcmp(raw.data, fido_cred_id_ptr(cred), raw.len) ||
        fido_cred_pubkey_len(cred) != 64)
        return false;
    const Byte *xy = fido_cred_pubkey_ptr(cred);
    es256_pk_t *pk CLEAN(es256_pk_free) = es256_pk_new();
    if (!pk || !xy || es256_pk_from_ptr(pk, xy, 64))
        return false;
    Byte cose[77];
    memcpy(cose, xy_prefix, 10);
    memcpy(cose + 10, xy, 32);
    memcpy(cose + 42, y_prefix, 3);
    memcpy(cose + 45, xy + 32, 32);
    if (RUN("UPDATE members SET passkey=?,public=?,counter=?,invite=NULL,until=NULL WHERE actor=? AND "
            "passkey IS NULL AND invite=? AND until>?",
            TXT(id), BIN(cose, 77), INT(fido_cred_sigcount(cred)), INT(c->actor), TXT(c->invite),
            INT(r->now)) != 1)
        return false;
    Bytes handle = un64(c->handle);
    return handle.len == 32 && RUN("INSERT INTO bindings VALUES(?,?,?)", INT(c->actor),
                                   BIN(handle.data, handle.len), INT(!!(flags & ELIGIBLE))) == 1;
}
static bool login(Challenge *c, J *response, Bytes client, Str id) {
    Bytes handle = un64(str(response, "userHandle")), sig = un64(str(response, "signature")),
          auth = un64(str(response, "authenticatorData"));
    if (!handle.len || handle.len > 64 || !sig.len || sig.len > 128 || auth.len < 37 || auth.len > 4096)
        return false;
    unsigned flags = auth.data[32];
    if (!flags_ok(flags) || (flags & CTAP_AUTHDATA_ATT_CRED))
        return false;
    bool backup = flags & ELIGIBLE;
    I before = 0;
    es256_pk_t *pk CLEAN(es256_pk_free) = es256_pk_new();
    fido_assert_t *a CLEAN(fido_assert_free) = fido_assert_new();
    if (!pk || !a)
        return false;
    {
        QUERY(q,
              "SELECT m.actor,m.public,m.counter,b.handle,b.backup FROM members m LEFT JOIN bindings b ON "
              "m.actor=b.actor WHERE m.passkey=?",
              TXT(id));
        if (!next(q) || !load_key(cb(q, 1), pk))
            return false;
        c->actor = (int)ci(q, 0);
        before = ci(q, 2);
        if (sqlite3_column_type(q, 3) != SQLITE_NULL) {
            Bytes prior = cb(q, 3);
            if (prior.len != handle.len || CRYPTO_memcmp(handle.data, prior.data, prior.len) ||
                ci(q, 4) != backup)
                return false;
        }
    }
    if (fido_assert_set_count(a, 1) || fido_assert_set_rp(a, site_host) ||
        fido_assert_set_up(a, FIDO_OPT_TRUE) || fido_assert_set_uv(a, FIDO_OPT_TRUE) ||
        fido_assert_set_clientdata(a, client.data, client.len) ||
        fido_assert_set_authdata_raw(a, 0, auth.data, auth.len) ||
        fido_assert_set_sig(a, 0, sig.data, sig.len) || fido_assert_verify(a, 0, COSE_ES256, pk) != FIDO_OK)
        return false;
    I count = fido_assert_sigcount(a, 0);
    if ((count || before) && count <= before)
        return false;
    RUN("UPDATE members SET counter=? WHERE actor=?", INT(count), INT(c->actor));
    RUN("INSERT OR IGNORE INTO bindings VALUES(?,?,?)", INT(c->actor), BIN(handle.data, handle.len),
        INT(backup));
    return !mem.bad;
}
static Str session_cookie(Str id) {
    return fmt(COOKIE "=%s; Max-Age=%d; Path=/; Secure; HttpOnly; SameSite=Strict", id,
               *id ? SESSION_SECONDS : 0);
}
static int auth_finish(Request *r) {
    Challenge c;
    if (!consume(&c, str(r->in, "nonce"), r->now))
        return 403;
    J *key = get(r->in, "response"), *response = get(key, "response");
    Str id = str(key, "rawId");
    Bytes raw = un64(id), client = un64(str(response, "clientDataJSON"));
    if (!eq(str(key, "type"), "public-key") || !raw.len || raw.len > 1023 || !eq(id, str(key, "id")) ||
        !eq(id, b64(raw.data, raw.len)) || !client.len || client.len > 4096)
        return 403;
    J *cd = parse_n((Str)client.data, client.len, true);
    if (!eq(str(cd, "origin"), site_origin) || !eq(str(cd, "challenge"), c.challenge) ||
        get(cd, "topOrigin") || (get(cd, "crossOrigin") && !yyjson_mut_is_false(get(cd, "crossOrigin"))) ||
        !eq(str(cd, "type"), c.actor >= 0 ? "webauthn.create" : "webauthn.get"))
        return 403;
    if (!exec_sql("BEGIN IMMEDIATE"))
        return 500;
    bool verified = c.actor >= 0 ? enroll(r, &c, response, raw, client, id) : login(&c, response, client, id);
    if (!verified)
        return 403;
    Str secret = token();
    RUN("DELETE FROM sessions WHERE expires<=? OR digest=?", INT(r->now), TXT(r->sid));
    RUN("INSERT INTO sessions VALUES(?,?,?)", TXT(digest(secret)), INT(c.actor),
        INT(r->now + SESSION_SECONDS * 1000LL));
    if (!commit_db())
        return 500;
    r->cookie = session_cookie(secret);
    return 204;
}
static int actor_of(Request *r) {
    if (!*r->sid)
        return -1;
    HOT(q, "SELECT actor,expires FROM sessions WHERE digest=? AND expires>?", TXT(r->sid), INT(r->now));
    if (!next(q))
        return -1;
    r->expires = ci(q, 1);
    return (int)ci(q, 0);
}
static void renew(Request *r) {
    if (r->expires >= r->now + 13LL * 86400000)
        return;
    if (RUN("UPDATE sessions SET expires=? WHERE digest=? AND expires>? AND expires<?",
            INT(r->now + SESSION_SECONDS * 1000LL), TXT(r->sid), INT(r->now),
            INT(r->now + 13LL * 86400000)) == 1)
        r->cookie = session_cookie(r->secret);
}
static int invite(Str id) {
    if (!IS(id, "0", "1"))
        return 1;
    Str code = token();
    if (RUN("INSERT INTO members(actor,invite,until) VALUES(?,?,?) ON CONFLICT(actor) DO UPDATE SET "
            "invite=excluded.invite,until=excluded.until WHERE members.passkey IS NULL",
            INT(atoi(id)), TXT(digest(code)), INT(ms() + 3600000)) != 1)
        return 1;
    printf("%s/join#%s\n", site_origin, code);
    return 0;
}

// Host console only. Recovering a lost key invalidates the old sign-in,
// notification and calendar credentials without touching shared content.
static bool revoke_access(Str profile, bool lost) {
    if (!IS(profile, "0", "1") || !exec_sql("BEGIN IMMEDIATE"))
        return false;
    int who = atoi(profile);
    RUN("DELETE FROM sessions WHERE actor=?", INT(who));
    if (lost) {
        RUN("DELETE FROM bindings WHERE actor=?", INT(who));
        RUN("DELETE FROM calendars WHERE actor=?", INT(who));
        if (RUN("UPDATE members SET passkey=NULL,public=NULL,counter=NULL,invite=NULL,until=NULL WHERE "
                "actor=?",
                INT(who)) != 1)
            mem.bad = true;
    }
    return commit_db();
}
