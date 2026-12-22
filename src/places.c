#include "domain.h"

static bool pin_ok(J *p) {
    J *a = get(p, "lat"), *b = get(p, "lng");
    return yyjson_mut_is_num(a) && yyjson_mut_is_num(b) && fabs(yyjson_mut_get_num(a)) <= 85.05112878 &&
           fabs(yyjson_mut_get_num(b)) <= 180;
}
static Str collapse(Str input) {
    char *p = buf(strlen(input));
    size_t i = 0;
    bool space = false;
    for (Str s = input; *s; s++) {
        if (isspace((Byte)*s)) {
            space = true;
            continue;
        }
        if (i && space)
            p[i++] = ' ';
        p[i++] = *s;
        space = false;
    }
    return p;
}
// Short links are the only URLs sent to a resolver. Strip the query and
// fragment, allow one opaque segment and check each redirect separately.
static bool map_link(Str s, Str *short_url) {
    if (!prefix(s, "https://") || strlen(s) > 4096 || strpbrk(s, "\\ \r\n\t"))
        return false;
    Str host = s + 8;
    size_t n = strcspn(host, "/?#");
    Str path = host + n;
    host = copy_n(host, n);
    path = copy_n(path, strcspn(path, "?#"));
    Str segment = NULL;
    if (eq(host, "maps.app.goo.gl") && *path == '/')
        segment = path + 1;
    if (eq(host, "goo.gl") && prefix(path, "/maps/"))
        segment = path + 6;
    if (IS(host, "maps.apple", "maps.apple.com") && prefix(path, "/p/"))
        segment = path + 3;
    if (segment) {
        size_t k = strspn(segment, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-");
        if (k < 4 || k > 128 || !IS(segment + k, "", "/"))
            return false;
        if (short_url)
            *short_url = fmt("https://%s%s", host, path);
        return true;
    }
    if (eq(host, "maps.apple.com"))
        return true;
    if (IS(host, "www.openstreetmap.org", "openstreetmap.org")) {
        if (*path != '/')
            return false;
        return IS(copy_n(path + 1, strcspn(path + 1, "/")), "", "node", "way", "relation", "go", "search",
                  "directions", "map");
    }
    if (IS(host, "maps.google.com", "maps.google.de") && IS(path, "", "/"))
        return true;
    return IS(host, "maps.google.com", "maps.google.de", "www.google.de", "google.de", "www.google.com",
              "google.com") &&
           (eq(path, "/maps") || prefix(path, "/maps/"));
}
static Str message_time(I now) {
    return trim(stamp(now / 1000, "%e %b · %H:%M", false));
}
static bool place_fields(J *p, J *f, bool importing) {
    if (!yyjson_mut_is_obj(f))
        return false;
    Str name = collapse(str(f, "name")), purpose = importing ? "" : str(f, "purpose"),
        category = importing ? "other" : str(f, "category");
    Str link = trim(str(f, "link")), address = trim(str(f, "address")),
        note = importing ? "" : trim(str(f, "note"));
    J *pin = get(f, "pin"), *tags = importing ? NULL : get(f, "tags"), *out = arr();
    if (yyjson_mut_is_null(pin))
        pin = NULL;
    if (!IS(purpose, "", "visit", "address") ||
        !IS(category, "eat", "coffee", "drinks", "outdoors", "see", "trip", "other") || !text_ok(name, 100) ||
        runes(address) > 220 || runes(note) > 500 || (*link && !map_link(link, NULL)) ||
        (pin && !pin_ok(pin)) || (importing && !*link && !pin) || len(tags) > 10)
        return false;
    FOREACH (tags, it, t, v) {
        Str tag = collapse(as_str(v));
        if (!text_ok(tag, 30) || strpbrk(tag, ",#"))
            return false;
        bool found = false;
        FOREACH (out, seen, k, x)
            if (!strcasecmp(as_str(x), tag))
                found = true;
        if (!found)
            push(out, S(tag));
    }
    put(p, "pin",
        pin ? OBJ(K("lat", clone_json(get(pin, "lat"))), K("lng", clone_json(get(pin, "lng"))))
            : yyjson_mut_null(mem.doc));
    put(p, "tags", out);
    put(p, "name", S(name));
    put(p, "address", S(address));
    put(p, "link", S(link));
    put(p, "category", S(category));
    put(p, "note", S(note));
    put(p, "purpose", *purpose ? S(purpose) : NULL);
    return true;
}
static int forget_place(Request *r, Str id) {
    Str today = date_at(r->now, 0);
    J *all = outings(r->now);
    FOREACH (all, it, t, o) {
        bool linked = false;
        Str const fields[] = {"pending", "agreed", "before"};
        for (size_t i = 0; i < COUNT(fields); i++) {
            J *p = get(o, fields[i]);
            if (!eq(str(p, "spot"), id))
                continue;
            if (i < 2 && strcmp(str(p, "date"), today) >= 0)
                return reject(
                    r, "This place has an upcoming outing. Change or cancel that plan before deleting it.");
            linked = true;
            put(o, fields[i],
                OBJ(K("date", S(str(p, "date"))), K("time", S(str(p, "time"))), K("by", N(num(p, "by"))),
                    K("category", S("other")), K("name", S("Removed place")), K("spot", S("")),
                    K("address", S(""))));
        }
        J *kept = arr();
        FOREACH (get(o, "chat"), msgs, tmp, m) {
            if (eq(str(m, "venue"), id) && (*str(m, "event") || yes(m, "offer")))
                linked = true;
            else
                push(kept, clone_json(m));
        }
        if (linked) {
            put(o, "chat", kept);
            RUN("UPDATE outings SET data=? WHERE id=?", TXT(json(o)), TXT(str(o, "id")));
        }
    }
    RUN("DELETE FROM updates WHERE json_extract(info,'$.venue')=? OR target=?", TXT(id),
        TXT(fmt("place:%s", id)));
    RUN("DELETE FROM outings WHERE until<?", TXT(date_at(r->now, -7)));
    RUN("UPDATE places SET data=NULL,rev=? WHERE id=?", INT(r->rev), TXT(id));
    return 200;
}
static J *place_by_id(Str id, bool *exists) {
    QUERY(q, "SELECT data FROM places WHERE id=?", TXT(id));
    *exists = next(q);
    return *exists && sqlite3_column_type(q, 0) != SQLITE_NULL ? cj(q, 0) : NULL;
}
enum { DUPLICATE = 490 };
static int edit_place(Request *r, J *f, bool importing) {
    J *c = r->in;
    int by = r->actor;
    Str who = people[by], op = importing ? "place.add" : str(c, "action"),
        id = importing ? copy_n(digest(token()), 32) : str(c, "id");
    if (!id_ok(id))
        return 400;
    bool exists = false;
    J *p = place_by_id(id, &exists);
    bool add = eq(op, "place.add"), edit = eq(op, "place.edit"), archived = yes(p, "archived"),
         address = eq(str(p, "purpose"), "address");
    Str kind = "quiet", title;
    if (add) {
        QUERY(count, "SELECT count(*) FROM places WHERE data IS NOT NULL");
        if (!next(count) || ci(count, 0) >= 1000)
            return 400;
        if (exists)
            return 409;
        J *hearts = arr();
        for (int i = 0; i < 2; i++)
            push(hearts, B(i == by && !eq(str(f, "purpose"), "address")));
        p = OBJ(K("id", S(id)), K("creator", N(by)), K("added", N(r->now)), K("replies", arr()),
                K("hearts", hearts), K("archived", B(false)), K("visited", N(0)));
        kind = yes(c, "forOuting") ? "" : "place";
        title = fmt("%s saved a place", who);
    } else {
        if (!p || (!IS(op, "place.reply", "place.heart") && num(p, "version") != num(c, "placeVersion")))
            return 409;
        if (archived && !IS(op, "place.archive", "place.delete"))
            return 400;
        if (edit)
            title = fmt("%s edited a place", who);
        else if (eq(op, "place.heart")) {
            bool v = yes(c, "value");
            J *a = get(p, "hearts");
            if (address || !yyjson_mut_is_bool(get(c, "value")) || yyjson_mut_get_bool(at(a, by)) == v)
                return 400;
            yyjson_mut_arr_replace(a, by, B(v));
            kind = v ? "placeHeart" : "";
            title = fmt("%s wants to go", who);
        } else if (eq(op, "place.visit")) {
            if (address)
                return 400;
            bool undo = num(p, "visited") != 0;
            put(p, "visited", N(undo ? 0 : r->now));
            title = fmt("%s %s", who, undo ? "put a place back on the list" : "marked a place as visited");
        } else if (eq(op, "place.archive")) {
            put(p, "archived", B(!archived));
            title = fmt("%s %s a place", who, archived ? "restored" : "archived");
        } else if (eq(op, "place.delete"))
            return archived ? forget_place(r, id) : 400;
        else if (eq(op, "place.reply")) {
            Str text = trim(str(c, "message"));
            if (!text_ok(text, 500))
                return 400;
            J *chat = get(p, "replies");
            push(chat, OBJ(K("by", N(by)), K("text", S(text)), K("at", S(message_time(r->now)))));
            retain(chat, 50);
            kind = "placeReply";
            title = fmt("%s replied about a place", who);
        } else
            return 400;
    }
    if (add || edit) {
        if (!place_fields(p, f, importing))
            return 400;
        if (importing || !yes(c, "allowDuplicate")) {
            QUERY(q,
                  "SELECT 1 FROM places WHERE data IS NOT NULL AND id<>?1 AND ((?2<>'' AND "
                  "json_extract(data,'$.link')=?2) OR (lower(json_extract(data,'$.name'))=lower(?3) AND "
                  "json_extract(data,'$.address')=?4)) LIMIT 1",
                  TXT(id), TXT(str(p, "link")), TXT(str(p, "name")), TXT(str(p, "address")));
            if (next(q))
                return DUPLICATE;
        }
    }
    if (!IS(op, "place.reply", "place.heart")) {
        put(p, "version", N(r->rev));
        put(p, "editedBy", N(by));
    }
    if (*kind)
        event(r, kind, fmt("place:%s", id), title, str(p, "name"));
    RUN("INSERT INTO places(id,rev,data) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET "
        "data=excluded.data,rev=excluded.rev",
        TXT(id), INT(r->rev), TXT(json(p)));
    return 200;
}
static int place_change(Request *r) {
    if (!eq(str(r->in, "action"), "place.import"))
        return edit_place(r, get(r->in, "place"), false);
    J *rows = get(r->in, "imports");
    if (!len(rows) || len(rows) > 20)
        return 400;
    int count = 0;
    FOREACH (rows, it, t, f) {
        int rc = edit_place(r, f, true);
        if (rc == 200)
            count++;
        else if (rc != DUPLICATE)
            return rc;
    }
    if (!count)
        return 409;
    event(r, "place", "places", fmt("%s shared %d place%s", people[r->actor], count, count == 1 ? "" : "s"),
          "");
    return 200;
}
