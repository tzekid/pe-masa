#pragma once
#include "base.h"
static thread_local sqlite3 *db;
static pthread_key_t db_slot;
static char database[PATH_MAX];
// Statements stay local to their SQLite connection. Only hot, read-only
// lookups opt in, so unusual request paths cannot grow this table.
typedef struct {
    Str sql;
    sqlite3_stmt *stmt;
    bool busy;
} Prepared;
static thread_local Prepared prepared[12];
static void close_db(void *p) {
    for (size_t i = 0; i < COUNT(prepared); i++)
        sqlite3_finalize(prepared[i].stmt);
    memset(prepared, 0, sizeof prepared);
    sqlite3_close(p);
}
static bool exec_sql(Str sql) {
    if (sqlite3_exec(db, sql, NULL, NULL, NULL) == SQLITE_OK)
        return true;
    fprintf(stderr, "SQLite error %d\n", sqlite3_extended_errcode(db));
    mem.bad = true;
    return false;
}
// Each HTTP worker and each background worker has its own WAL connection.
static bool connect_db(void) {
    if (db)
        return true;
    sqlite3 *d = NULL;
    if (sqlite3_open_v2(database, &d, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_NOMUTEX,
                        NULL) != SQLITE_OK) {
        sqlite3_close(d);
        return false;
    }
    db = d;
    pthread_setspecific(db_slot, d);
    sqlite3_busy_timeout(d, 3000);
    sqlite3_db_config(d, SQLITE_DBCONFIG_DEFENSIVE, 1, NULL);
    return exec_sql("PRAGMA foreign_keys=ON;PRAGMA synchronous=FULL;PRAGMA trusted_schema=OFF");
}
static bool open_store(Str dir) {
    static const char schema[] = {
#embed "schema.sql" suffix(, )
        0};
    if (mkdir(dir, 0700) && errno != EEXIST)
        return false;
    int n = snprintf(database, sizeof database, "%s/home.sqlite", dir);
    return n > 0 && (size_t)n < sizeof database && !pthread_key_create(&db_slot, close_db) && connect_db() &&
           exec_sql("PRAGMA journal_mode=WAL") && exec_sql(schema);
}
typedef sqlite3_stmt *Query;
typedef struct {
    int type;
    I integer;
    const void *bytes;
    size_t len;
} Bind;
#define INT(i)                                                                                               \
    (Bind) {                                                                                                 \
        .type = SQLITE_INTEGER, .integer = (i)                                                               \
    }
#define TXT(t)                                                                                               \
    (Bind) {                                                                                                 \
        .type = SQLITE_TEXT, .bytes = (t)                                                                    \
    }
#define BIN(b, n)                                                                                            \
    (Bind) {                                                                                                 \
        .type = SQLITE_BLOB, .bytes = (b), .len = (n)                                                        \
    }
static void finalize(Query *q) {
    if (!*q)
        return;
    for (size_t i = 0; i < COUNT(prepared) && prepared[i].sql; i++) {
        if (prepared[i].stmt == *q) {
            sqlite3_reset(*q);
            sqlite3_clear_bindings(*q);
            prepared[i].busy = false;
            return;
        }
    }
    sqlite3_finalize(*q);
}
static Query prepare(Str sql, Bind *args, bool cache_read) {
    Query q = NULL;
    if (cache_read)
        for (size_t i = 0; i < COUNT(prepared); i++) {
            Prepared *p = &prepared[i];
            if (!p->sql) {
                if (sqlite3_prepare_v3(db, sql, -1, SQLITE_PREPARE_PERSISTENT, &p->stmt, NULL) != SQLITE_OK)
                    goto fail;
                p->sql = sql;
            }
            if (!p->busy && p->sql == sql) {
                p->busy = true;
                q = p->stmt;
                break;
            }
        }
    if (!q && sqlite3_prepare_v2(db, sql, -1, &q, NULL) != SQLITE_OK)
        goto fail;
    int i = 0;
    for (; args->type; args++) {
        i++;
        int rc = args->type == SQLITE_INTEGER ? sqlite3_bind_int64(q, i, args->integer)
                 : args->type == SQLITE_BLOB
                     ? sqlite3_bind_blob64(q, i, args->bytes, args->len, SQLITE_TRANSIENT)
                     : sqlite3_bind_text(q, i, args->bytes, -1, SQLITE_TRANSIENT);
        if (rc != SQLITE_OK)
            goto fail;
    }
    if (i == sqlite3_bind_parameter_count(q))
        return q;
fail:
    finalize(&q);
    mem.bad = true;
    fprintf(stderr, "Statement error %d\n", sqlite3_errcode(db));
    return NULL;
}
#define PREPARE(cache, sql, ...) prepare(sql, (Bind[]){__VA_ARGS__ __VA_OPT__(, ){0}}, cache)
#define QUERY(q, ...) Query q CLEAN(finalize) = PREPARE(false, __VA_ARGS__)
#define HOT(q, ...) Query q CLEAN(finalize) = PREPARE(true, __VA_ARGS__)
static bool next(Query q) {
    if (!q)
        return false;
    int rc = sqlite3_step(q);
    if (rc != SQLITE_ROW && rc != SQLITE_DONE) {
        mem.bad = true;
        fprintf(stderr, "Step error %d\n", rc);
    }
    return rc == SQLITE_ROW;
}
static int execute(Query q) {
    if (!q)
        return -1;
    int rc = sqlite3_step(q);
    int n = sqlite3_changes(db);
    sqlite3_finalize(q);
    if (rc == SQLITE_DONE)
        return n;
    fprintf(stderr, "Write error %d\n", rc);
    mem.bad = true;
    return -1;
}
#define RUN(...) execute(PREPARE(false, __VA_ARGS__))
static I ci(Query q, int i) {
    return sqlite3_column_int64(q, i);
}
static Str cs(Query q, int i) {
    const Byte *p = sqlite3_column_text(q, i);
    return p ? copy_n(p, (size_t)sqlite3_column_bytes(q, i)) : "";
}
static Bytes cb(Query q, int i) {
    const void *p = sqlite3_column_blob(q, i);
    size_t n = (size_t)sqlite3_column_bytes(q, i);
    return (Bytes){(const Byte *)copy_n(p, n), n};
}
static J *cj(Query q, int i) {
    Str p = (Str)sqlite3_column_text(q, i);
    J *j = parse_n(p, (size_t)sqlite3_column_bytes(q, i), false);
    if (!j)
        mem.bad = true;
    return j;
}
static bool commit_db(void) {
    if (!mem.bad && exec_sql("COMMIT"))
        return true;
    sqlite3_exec(db, "ROLLBACK", NULL, NULL, NULL);
    return false;
}
static void rollback_db(void) {
    if (db && !sqlite3_get_autocommit(db))
        sqlite3_exec(db, "ROLLBACK", NULL, NULL, NULL);
}
static J *load_house(I *revision) {
    HOT(q, "SELECT revision,data FROM household WHERE id=1");
    if (!next(q)) {
        mem.bad = true;
        return NULL;
    }
    *revision = ci(q, 0);
    return cj(q, 1);
}
static I version(int actor, int *seen) {
    HOT(q,
        "SELECT revision,(SELECT count(*) FROM updates WHERE recipient=? AND seen=1) FROM household WHERE "
        "id=1",
        INT(actor));
    if (!next(q)) {
        mem.bad = true;
        return -1;
    }
    if (seen)
        *seen = (int)ci(q, 1);
    return ci(q, 0);
}
