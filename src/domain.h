#pragma once
#include "db.h"
#include "site.h"
static Str const slots[] = {"breakfast", "lunch", "dinner"};
static J *recipes, *products;
typedef struct {
    int actor;
    I now, rev;
    Str sid, secret, cookie, problem, etag;
    I expires;
    J *in, *out, *event;
    bool changed, artwork, household_page;
} Request;
static int reject(Request *r, Str msg) {
    r->problem = msg;
    return 422;
}
static Str stamp(time_t t, Str format, bool utc) {
    struct tm d;
    if (!(utc ? gmtime_r(&t, &d) : localtime_r(&t, &d)))
        return "";
    char *result = buf(100);
    if (!strftime(result, 100, format, &d))
        return "";
    return result;
}
static Str date_at(I now, int days) {
    struct tm tm;
    time_t t = now / 1000;
    localtime_r(&t, &tm);
    tm.tm_hour = 12;
    tm.tm_mday += days;
    tm.tm_isdst = -1;
    return stamp(mktime(&tm), "%Y-%m-%d", false);
}
static bool valid_day(Str day) {
    if (strlen(day) != 10 || day[4] != '-' || day[7] != '-')
        return false;
    struct tm tm = {.tm_hour = 12, .tm_isdst = -1};
    char *end = strptime(day, "%Y-%m-%d", &tm);
    return end && !*end && eq(stamp(mktime(&tm), "%Y-%m-%d", false), day);
}
static bool valid_clock(Str s) {
    return strlen(s) == 5 && s[2] == ':' && isdigit((Byte)s[0]) && isdigit((Byte)s[1]) &&
           isdigit((Byte)s[3]) && isdigit((Byte)s[4]) && atoi(s) < 24 && atoi(s + 3) < 60;
}
static time_t civil(Str day, Str clock) {
    if (!valid_day(day) || !valid_clock(clock))
        return -1;
    Str format = "%Y-%m-%d %H:%M", s = fmt("%s %s", day, clock);
    struct tm d = {.tm_isdst = -1};
    if (!strptime(s, format, &d))
        return -1;
    struct tm alternate = d;
    time_t t = mktime(&d);
    if (!eq(s, stamp(t, format, false)))
        return -1;
    // Some zones change by 30 minutes. Try the other daylight setting
    // instead of assuming every fold is exactly one hour.
    alternate.tm_isdst = !d.tm_isdst;
    time_t other = mktime(&alternate);
    if (other != t && eq(s, stamp(other, format, false)))
        return -1;
    return t;
}
static bool slot_key(Str k) {
    return strlen(k) == 12 && k[10] == '/' && k[11] >= '0' && k[11] <= '2' && valid_day(copy_n(k, 10));
}
static bool id_ok(Str id) {
    return strlen(id) == 32 && strspn(id, "0123456789abcdef") == 32;
}
static Str date_error = "Choose a different time. The clocks change that night.";
static J *event(Request *r, Str kind, Str target, Str title, Str detail) {
    r->event = OBJ(K("when", N(r->now)), K("rev", N(r->rev)), K("kind", S(kind)), K("target", S(target)),
                   K("title", S(title)), K("detail", S(detail)), K("read", B(false)));
    return r->event;
}
static void retain(J *a, size_t limit) {
    while (len(a) > limit)
        yyjson_mut_arr_remove_first(a);
}
static J *outings(I now) {
    HOT(q, "SELECT data FROM outings WHERE until>=? ORDER BY rowid DESC", TXT(date_at(now, -7)));
    J *list = arr();
    while (next(q))
        push(list, cj(q, 0));
    return list;
}
static J *places(void) {
    QUERY(q, "SELECT rev,data FROM places ORDER BY rev DESC");
    J *a = arr();
    I rev = 0;
    while (next(q)) {
        if (!rev)
            rev = ci(q, 0);
        if (sqlite3_column_type(q, 1) != SQLITE_NULL)
            push(a, cj(q, 1));
    }
    return OBJ(K("items", a), K("rev", N(rev)));
}
// Show one total per ingredient, but keep recent dinners separate. A skipped
// or rescheduled dinner must not spend what belongs to another. At most seven
// named meals and a single older balance survive per food.
static J *check_parts(J *check) {
    J *parts = clone_json(get(check, "parts"));
    if (parts)
        return parts;
    parts = obj();
    if (check && !yes(check, "review")) {
        Str key = str(check, "key");
        put(parts, *key ? key : "earlier",
            OBJ(K("dish", S(str(check, "dish"))), K("amount", N(num(check, "amount")))));
    }
    return parts;
}
static void set_check(J *v, J *parts, I limit) {
    I total = 0;
    Str key = "", oldest = "";
    MEMBERS (parts, it, k) {
        key = as_str(k);
        if (!eq(key, "earlier") && (!*oldest || strcmp(key, oldest) < 0))
            oldest = key;
        total += num(VAL(k), "amount");
    }
    if (!total || !limit) {
        del(v, "check");
        return;
    }
    if (yyjson_mut_obj_size(parts) > (get(parts, "earlier") ? 8 : 7)) {
        I amount = num(get(parts, "earlier"), "amount") + num(get(parts, oldest), "amount");
        del(parts, oldest);
        put(parts, "earlier", OBJ(K("amount", N(amount))));
    }
    if (yyjson_mut_obj_size(parts) > 1 || eq(key, "earlier"))
        key = "";
    put(v, "check",
        OBJ(K("key", S(key)), K("dish", S(str(get(parts, key), "dish"))),
            K("amount", N(total < limit ? total : limit)), K("parts", parts)));
}
static void remove_check(J *v, Str key) {
    J *check = get(v, "check"), *parts = check_parts(check);
    del(parts, key);
    set_check(v, parts, num(check, "amount"));
}
// Reads project the same state as the next write. Time never spends groceries.
static void stock_questions(J *h, I now) {
    Str today = date_at(now, 0), week = date_at(now, -7);
    J *needed = obj();
    MEMBERS (get(h, "meals"), it, k) {
        Str key = as_str(k);
        J *meal = get(VAL(k), "agreed");
        if (!meal || get(meal, "cooked") || yes(meal, "askedStock"))
            continue;
        bool past = strcmp(key, today) < 0;
        if (past)
            put(meal, "askedStock", B(true));
        Str id = str(meal, "id");
        J *dish = get(get(h, "book"), id);
        if (!dish)
            dish = get(recipes, id);
        MEMBERS (get(dish, "needs"), ingredients, f) {
            if (!past) {
                put(needed, as_str(f), B(true));
                continue;
            }
            J *v = get(get(h, "stock"), as_str(f)), *old = get(v, "check");
            I available = num(v, "held") + num(v, "bought"), amount = yyjson_mut_get_sint(VAL(f));
            if (!available || !amount || yes(v, "assumed"))
                continue;
            J *parts = check_parts(old);
            put(parts, key,
                OBJ(K("dish", S(str(dish, "name"))),
                    K("amount", N(amount < available ? amount : available))));
            I cap = num(old, "amount") + amount;
            set_check(v, parts, cap < available ? cap : available);
        }
    }
    // A planning week is a reminder, never a claim about freshness. Only
    // interrupt for old or undated counts when they would hide a purchase.
    MEMBERS (get(h, "shoppingFor"), requests, k) {
        Str id = as_str(k);
        J *dish = get(get(h, "book"), id);
        MEMBERS (get(dish ? dish : get(recipes, id), "needs"), ingredients, f)
            put(needed, as_str(f), B(true));
    }
    MEMBERS (get(h, "stock"), counts, k) {
        if (yes(get(VAL(k), "check"), "review") && !get(needed, as_str(k)))
            del(VAL(k), "check");
    }
    MEMBERS (needed, items, k) {
        Str food = as_str(k);
        J *v = get(get(h, "stock"), food);
        if (!v || get(v, "check") || yes(v, "assumed") ||
            IS(food, "seasoning", "oil", "fryingOil", "sunflower") || !(num(v, "held") + num(v, "bought")) ||
            strcmp(str(v, "counted"), week) > 0)
            continue;
        put(v, "check", OBJ(K("review", B(true)), K("amount", N(0))));
    }
}
static J *snapshot(Request *r) {
    I rev = 0;
    J *h = load_house(&rev);
    if (!h)
        return NULL;
    Str day = date_at(r->now, 0);
    stock_questions(h, r->now);
    put(h, "stockDay", S(day));
    put(h, "revision", N(rev));
    put(h, "actor", N(r->actor));
    {
        HOT(q, "SELECT value FROM settings WHERE key=?", TXT(fmt("tasks:%d", r->actor)));
        if (next(q))
            put(h, "taskDefaults", cj(q, 0));
    }
    put(h, "outings", outings(r->now));
    {
        HOT(q, "SELECT COALESCE(MAX(rev),0) FROM places");
        if (next(q))
            put(h, "placeRevision", N(ci(q, 0)));
    }
    J *notes = obj();
    {
        HOT(q, "SELECT dish,max(rev) FROM recipe_notes GROUP BY dish");
        while (next(q))
            put(notes, cs(q, 0), N(ci(q, 1)));
    }
    put(h, "notes", notes);
    J *updates = arr();
    int seen = 0;
    HOT(q, "SELECT info,seen FROM updates WHERE recipient=? ORDER BY rev DESC", INT(r->actor));
    while (next(q)) {
        J *u = cj(q, 0);
        bool read = ci(q, 1) != 0;
        seen += read;
        put(u, "read", B(read));
        push(updates, u);
    }
    put(h, "updates", updates);
    put(h, "seen", N(seen));
    return h;
}
static bool card_id(Str id) {
    return prefix(id, "card-") && id_ok(id + 5);
}
static J *recipe_by_id(Str id) {
    if (!card_id(id))
        return get(recipes, id);
    I rev;
    return get(get(load_house(&rev), "book"), id);
}
static Str dish_key(Str id) {
    if (card_id(id))
        return id;
    if (prefix(id, "menemen-"))
        return "menemen-5";
    if (prefix(id, "chili-") || prefix(id, "beans-"))
        return "chili-eggs-800";
    return IS(id, "pork", "tantuni") ? id : "scramble-5";
}
static int read_notes(Request *r, Str id, Str before) {
    if (!recipe_by_id(id))
        return 400;
    char *end = NULL;
    errno = 0;
    I high = *before ? strtoll(before, &end, 10) : LLONG_MAX;
    if (high <= 0 || errno || (end && *end))
        return 400;
    QUERY(q,
          "SELECT rev,variant,author,at,body FROM recipe_notes WHERE dish=? AND rev<? ORDER BY rev DESC "
          "LIMIT 31",
          TXT(dish_key(id)), INT(high));
    r->out = arr();
    while (next(q))
        push(r->out, OBJ(K("rev", N(ci(q, 0))), K("id", S(cs(q, 1))), K("by", N(ci(q, 2))),
                         K("at", N(ci(q, 3))), K("text", S(cs(q, 4)))));
    return 200;
}
static int write_note(Request *r) {
    Str id = str(r->in, "id"), text = trim(str(r->in, "message"));
    J *recipe = recipe_by_id(id);
    if (!recipe || !text_ok(text, 500))
        return 400;
    Str dish = dish_key(id);
    put(event(r, "recipeReply", fmt("recipe:%s", dish),
              fmt("%s commented on %s", people[r->actor], str(recipe, "name")), text),
        "variant", S(id));
    RUN("INSERT INTO recipe_notes VALUES (?,?,?,?,?,?)", INT(r->rev), TXT(dish), TXT(id), INT(r->actor),
        INT(r->now), TXT(text));
    return 200;
}
