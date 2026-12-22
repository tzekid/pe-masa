// Scratch values live through one request. Only the completed HTTP body
// transfers to the network layer, which owns it until the last byte is sent.
#pragma once
#include <arpa/inet.h>
#include <ctype.h>
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <limits.h>
#include <math.h>
#include <pthread.h>
#include <signal.h>
#include <sqlite3.h>
#include <stdarg.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#include <curl/curl.h>
#include <openssl/evp.h>
#include <openssl/rand.h>
#include <ece.h>
#include "yyjson.h"

#define COOKIE "__Host-pe-masa"
#define COUNT(a) (sizeof(a) / sizeof((a)[0]))
#define CLEAN(fn) __attribute__((cleanup(fn)))
#define FMT(a, b) __attribute__((format(printf, a, b)))
typedef long long I;
typedef const char *Str;
typedef yyjson_mut_val J;
typedef unsigned char Byte;
typedef struct {
    const Byte *data;
    size_t len;
} Bytes;
typedef struct {
    char *p;
    size_t len, cap;
} Buffer;
static bool eq(Str a, Str b) {
    return a && b && strcmp(a, b) == 0;
}
static bool prefix(Str s, Str p) {
    return s && strncmp(s, p, strlen(p)) == 0;
}
static I ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_REALTIME, &t);
    return (I)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}
static I mono(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (I)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}
static void drop_buffer(Buffer *b) {
    free(b->p);
}
static bool append(Buffer *b, const void *ptr, size_t n) {
    if (n > 64u * 1024 * 1024 - b->len || (!ptr && n))
        return false;
    if (b->len + n + 1 > b->cap) {
        size_t cap = b->cap ? b->cap : 256;
        while (cap < b->len + n + 1)
            cap *= 2;
        char *fresh = realloc(b->p, cap);
        if (!fresh)
            return false;
        b->p = fresh;
        b->cap = cap;
    }
    if (n)
        memcpy(b->p + b->len, ptr, n);
    b->p[b->len += n] = 0;
    return true;
}
// A typical request fits in the inline block. Longer operations (e.g. calendar
// export) grow one block at a time without allocating a node for every string.
typedef struct Owned {
    struct Owned *previous;
    size_t count;
    void *data[16];
} Owned;
typedef struct {
    yyjson_mut_doc *doc;
    Owned local, *top;
    bool bad;
} Scope;
static thread_local Scope mem;
static void begin_scope(void) {
    mem.top = &mem.local;
    mem.doc = yyjson_mut_doc_new(NULL);
    if (!mem.doc)
        abort();
}
static void end_scope(void) {
    yyjson_mut_doc_free(mem.doc);
    while (mem.top) {
        Owned *block = mem.top;
        mem.top = block->previous;
        for (size_t i = 0; i < block->count; i++)
            free(block->data[i]);
        if (block != &mem.local)
            free(block);
    }
    mem = (Scope){0};
}
static void *own(void *p) {
    if (!p)
        abort();
    if (mem.top->count == COUNT(mem.top->data)) {
        Owned *next = malloc(sizeof *next);
        if (!next)
            abort();
        next->count = 0;
        next->previous = mem.top;
        mem.top = next;
    }
    mem.top->data[mem.top->count++] = p;
    return p;
}
static void *take(const void *p) {
    for (Owned *b = mem.top; b; b = b->previous) {
        for (size_t i = b->count; i > 0; i--) {
            if (b->data[i - 1] == p) {
                void *ptr = b->data[i - 1];
                b->data[i - 1] = NULL;
                return ptr;
            }
        }
    }
    abort(); // Only buffers owned by this request can be transferred.
}
static char *buf(size_t n) {
    if (n == SIZE_MAX)
        abort();
    return own(calloc(n + 1, 1));
}
static Str copy_n(const void *src, size_t len) {
    char *p = buf(len);
    if (len)
        memcpy(p, src, len);
    return p;
}
static Str FMT(1, 2) fmt(Str format, ...) {
    va_list ap;
    va_start(ap, format);
    char *s = NULL;
    int n = vasprintf(&s, format, ap);
    va_end(ap);
    if (n < 0)
        abort();
    return own(s);
}
static size_t runes(Str s) {
    size_t n = 0;
    for (; *s; s++)
        n += ((*s & 0xc0) != 0x80);
    return n;
}
static Str trim(Str s) {
    while (*s && isspace((Byte)*s))
        s++;
    size_t n = strlen(s);
    while (n && isspace((Byte)s[n - 1]))
        n--;
    return s[n] ? copy_n(s, n) : s;
}
static bool text_ok(Str s, size_t limit) {
    return s && *trim(s) && runes(s) <= limit;
}
static Str as_str(J *v) {
    const char *s = yyjson_mut_get_str(v);
    return s ? s : "";
}
static J *get(J *o, Str k) {
    return yyjson_mut_obj_get(o, k);
}
static Str str(J *o, Str k) {
    return as_str(get(o, k));
}
static I num(J *o, Str k) {
    return yyjson_mut_get_sint(get(o, k));
}
static bool yes(J *o, Str k) {
    return yyjson_mut_is_true(get(o, k));
}
static J *at(J *v, size_t n) {
    return yyjson_mut_arr_get(v, n);
}
static size_t len(J *v) {
    return yyjson_mut_arr_size(v);
}
// The current value belongs to its parent. Clone it before inserting into another container.
#define FOREACH(a, n, m, v)                                                                                  \
    for (yyjson_mut_arr_iter n = yyjson_mut_arr_iter_with(a); yyjson_mut_arr_iter_has_next(&n);)             \
        for (J *v = yyjson_mut_arr_iter_next(&n), *m = v; m; m = NULL)
#define MEMBERS(o, it, k)                                                                                    \
    for (yyjson_mut_obj_iter it = yyjson_mut_obj_iter_with(o); yyjson_mut_obj_iter_has_next(&it);)           \
        for (J *k = yyjson_mut_obj_iter_next(&it); k; k = NULL)
#define VAL(k) yyjson_mut_obj_iter_get_val(k)
static J *checked(J *p) {
    if (!p)
        abort();
    return p;
}
static J *arr(void) {
    return checked(yyjson_mut_arr(mem.doc));
}
static J *obj(void) {
    return checked(yyjson_mut_obj(mem.doc));
}
static J *S(Str v) {
    return checked(yyjson_mut_strcpy(mem.doc, v ? v : ""));
}
static J *N(I v) {
    return checked(yyjson_mut_sint(mem.doc, v));
}
static J *B(bool b) {
    return checked(yyjson_mut_bool(mem.doc, b));
}
static J *clone_json(J *v) {
    return v ? checked(yyjson_mut_val_mut_copy(mem.doc, v)) : NULL;
}
static void push(J *a, J *v) {
    if (!yyjson_mut_arr_append(a, v))
        mem.bad = true;
}
static void del(J *o, Str k) {
    yyjson_mut_obj_remove_key(o, k);
}
static void put(J *o, Str k, J *v) {
    if (!v)
        del(o, k);
    else if (!yyjson_mut_obj_put(o, S(k), v))
        mem.bad = true;
}
typedef struct {
    Str k;
    J *v;
} Pair;
#define K(k, v) {k, v}
#define OBJ(...) object((Pair[]){__VA_ARGS__, {NULL, NULL}})
static J *object(Pair *pairs) {
    J *o = obj();
    for (; pairs->k; pairs++)
        if (pairs->v && !yyjson_mut_obj_add(o, S(pairs->k), pairs->v))
            mem.bad = true;
    return o;
}
static bool in(Str s, Str const options[]) {
    for (; *options; options++)
        if (eq(s, *options))
            return true;
    return false;
}
#define IS(s, ...) in(s, (Str const[]){__VA_ARGS__, NULL})
static bool integer(J *v, I lo, I hi) {
    return yyjson_mut_is_int(v) && yyjson_mut_get_sint(v) >= lo && yyjson_mut_get_sint(v) <= hi;
}
static bool clean_json(J *v) {
    if (yyjson_mut_is_str(v))
        return strlen(as_str(v)) == yyjson_mut_get_len(v);
    if (yyjson_mut_is_arr(v)) {
        FOREACH (v, it, step, value)
            if (!clean_json(value))
                return false;
    }
    if (yyjson_mut_is_obj(v)) {
        if (yyjson_mut_obj_size(v) > 128)
            return false;
        MEMBERS (v, it, k)
            if (!clean_json(k) || get(v, as_str(k)) != VAL(k) || !clean_json(VAL(k)))
                return false;
    }
    return true;
}
static J *parse_n(Str raw, size_t n, bool external) {
    if (!n || !raw)
        return NULL;
    yyjson_doc *doc = yyjson_read(raw, n, 0);
    if (!doc)
        return NULL;
    J *v = yyjson_val_mut_copy(mem.doc, yyjson_doc_get_root(doc));
    yyjson_doc_free(doc);
    if (external && v) {
        // Reject NULs and ambiguous keys before using the DOM with C strings.
        if (!clean_json(v))
            return NULL;
    }
    return v;
}
static J *parse(Str raw) {
    return raw ? parse_n(raw, strlen(raw), false) : NULL;
}
// GET and HEAD use weak comparison for representation validators.
static bool matches_tag(Str header, Str tag) {
    if (!header || !*header)
        return false;
    Str key = prefix(tag, "W/") ? tag + 2 : tag;
    char *cursor = own(strdup(header));
    while (cursor) {
        Str value = trim(strsep(&cursor, ","));
        if (eq(value, "*") || eq(prefix(value, "W/") ? value + 2 : value, key))
            return true;
    }
    return false;
}
static Str json(J *o) {
    if (!o)
        return "null";
    char *data = yyjson_mut_val_write(o, 0, NULL);
    if (!data) {
        mem.bad = true;
        return "null";
    }
    return own(data);
}
static Str b64(const void *raw, size_t n) {
    size_t bound = (n + 2) / 3 * 4;
    char *out = buf(bound);
    size_t written = ece_base64url_encode(raw, n, ECE_BASE64URL_OMIT_PADDING, out, bound);
    if (n && !written)
        mem.bad = true;
    return out;
}
static Bytes un64(Str s) {
    size_t n = strlen(s);
    if (!n || n > 65536)
        return (Bytes){0};
    Byte *data = (Byte *)buf(n);
    size_t got = ece_base64url_decode(s, n, ECE_BASE64URL_IGNORE_PADDING, data, n);
    return (Bytes){data, got};
}
static Str token(void) {
    Byte key[32];
    if (RAND_bytes(key, sizeof key) != 1)
        abort();
    return b64(key, sizeof key);
}
static Str digest_bytes(const void *s, size_t size) {
    Byte data[32];
    unsigned n = 0;
    if (!EVP_Digest(s, size, data, &n, EVP_sha256(), NULL) || n != 32)
        abort();
    static const char digits[] = "0123456789abcdef";
    char *hex = buf(64);
    for (size_t i = 0; i < 32; i++) {
        hex[i * 2] = digits[data[i] >> 4];
        hex[i * 2 + 1] = digits[data[i] & 15];
    }
    return hex;
}
static Str digest(Str s) {
    return digest_bytes(s, strlen(s));
}
