#include "domain.h"

static J *calendar_status(int actor) {
    QUERY(q, "SELECT generation,created,fetched FROM calendars WHERE actor=?", INT(actor));
    J *s = OBJ(K("actor", N(actor)));
    if (next(q)) {
        put(s, "generation", S(cs(q, 0)));
        put(s, "created", N(ci(q, 1)));
        if (ci(q, 2))
            put(s, "fetched", N(ci(q, 2)));
    }
    return s;
}
static int calendar_settings(Request *r) {
    if (!integer(get(r->in, "actor"), r->actor, r->actor))
        return 400;
    if (!exec_sql("BEGIN IMMEDIATE"))
        return 500;
    Str gen = str(calendar_status(r->actor), "generation"), op = str(r->in, "action");
    if (!eq(gen, str(r->in, "generation")))
        return reject(r, "Your calendar link changed on another device. Reopen Apple Calendar settings.");
    Str link = NULL;
    if (eq(op, "disable") && *gen)
        RUN("DELETE FROM calendars WHERE actor=?", INT(r->actor));
    else if ((eq(op, "enable") && !*gen) || (eq(op, "replace") && *gen)) {
        Str secret = token();
        RUN("INSERT INTO calendars VALUES(?,?,?,?,0) ON CONFLICT(actor) DO UPDATE SET "
            "digest=excluded.digest,generation=excluded.generation,created=excluded.created,fetched=0",
            INT(r->actor), TXT(digest(secret)), TXT(token()), INT(r->now));
        link = fmt("%s/calendar/%s.ics", site_origin, secret);
    } else
        return 400;
    r->out = calendar_status(r->actor);
    if (link)
        put(r->out, "link", S(link));
    return commit_db() ? 200 : 500;
}
typedef struct {
    Str key, name, desc, location;
    time_t start;
    int duration;
    J *version, *pin;
} Appointment;
static int chronological(const void *pa, const void *pb) {
    const Appointment *a = pa, *b = pb;
    if (a->start == b->start)
        return strcmp(a->key, b->key);
    return a->start > b->start ? 1 : -1;
}
static Str escape_ical(Str s) {
    char *text = buf(2 * strlen(s));
    size_t n = 0;
    for (; *s; s++) {
        if (*s == '\n' || *s == '\r' || prefix(s, "\xe2\x80\xa8") || prefix(s, "\xe2\x80\xa9")) {
            if (*s == '\r' && s[1] == '\n')
                s++;
            else if ((Byte)*s == 0xe2)
                s += 2;
            text[n++] = '\\';
            text[n++] = 'n';
        } else if ((Byte)*s == 0xc2 && (Byte)s[1] >= 0x80 && (Byte)s[1] <= 0x9f)
            s++;
        else if ((Byte)*s >= 32 && *s != 127) {
            if (strchr(",;\\", *s))
                text[n++] = '\\';
            text[n++] = *s;
        }
    }
    return text;
}
static void ical(Buffer *b, Str s) {
    size_t left = strlen(s), width = 75;
    while (left > width) {
        size_t end = width;
        while (end && ((Byte)s[end] & 0xc0) == 0x80)
            end--;
        if (!end || !append(b, s, end) || !append(b, "\r\n ", 3)) {
            mem.bad = true;
            return;
        }
        left -= end;
        s += end;
        width = 74;
    }
    if (!append(b, s, left) || !append(b, "\r\n", 2))
        mem.bad = true;
}
static Str utc(time_t t) {
    return stamp(t, "%Y%m%dT%H%M%SZ", true);
}
static Str write_feed(Appointment *events, size_t n, I created) {
    Buffer b = {0};
    qsort(events, n, sizeof *events, chronological);
    ical(&b, "BEGIN:VCALENDAR");
    ical(&b, "VERSION:2.0");
    ical(&b, "PRODID:-//pe masă//Household plans//EN");
    ical(&b, "CALSCALE:GREGORIAN");
    ical(&b, "NAME:pe masă");
    ical(&b, "X-WR-CALNAME:pe masă");
    ical(&b, fmt("X-WR-TIMEZONE:%s", zone));
    ical(&b, "X-APPLE-CALENDAR-COLOR:#913453");
    ical(&b, "REFRESH-INTERVAL;VALUE=DURATION:PT15M");
    ical(&b, "X-PUBLISHED-TTL:PT15M");
    for (size_t i = 0; i < n; i++) {
        Appointment e = events[i];
        char *key = own(strdup(e.key));
        char *sep = strpbrk(key, "/:");
        if (!sep) {
            mem.bad = true;
            break;
        }
        Str code = *sep == '/' ? "%2F" : "%3A";
        *sep = 0;
        Str modified = utc(e.version ? num(e.version, "changed") : created / 1000);
        ical(&b, "BEGIN:VEVENT");
        ical(&b, fmt("UID:%s-%s@%s", key, sep + 1, site_host));
        ical(&b, fmt("DTSTAMP:%s", modified));
        ical(&b, fmt("LAST-MODIFIED:%s", modified));
        ical(&b, fmt("SEQUENCE:%lld", num(e.version, "sequence")));
        ical(&b, fmt("DTSTART:%s", utc(e.start)));
        ical(&b, fmt("DTEND:%s", utc(e.start + e.duration)));
        ical(&b, "STATUS:CONFIRMED");
        ical(&b, "CLASS:PRIVATE");
        ical(&b, fmt("SUMMARY:%s", escape_ical(e.name)));
        if (e.desc)
            ical(&b, fmt("DESCRIPTION:%s", escape_ical(e.desc)));
        if (e.location && *e.location)
            ical(&b, fmt("LOCATION:%s", escape_ical(e.location)));
        if (e.pin)
            ical(&b, fmt("GEO:%.6f;%.6f", yyjson_mut_get_num(get(e.pin, "lat")),
                         yyjson_mut_get_num(get(e.pin, "lng"))));
        ical(&b, fmt("URL:%s/#open=%s%s%s", site_origin, key, code, sep + 1));
        ical(&b, "END:VEVENT");
    }
    ical(&b, "END:VCALENDAR");
    if (!b.p) {
        mem.bad = true;
        return "";
    }
    return own(b.p);
}
static int calendar_feed(Request *r, Str path, bool record, Str match, Str *body) {
    if (strlen(path) != 47 || strcmp(path + 43, ".ics"))
        return 404;
    Str hash = digest(copy_n(path, 43));
    if (!exec_sql("BEGIN"))
        return 500;
    I created, fetched;
    {
        QUERY(q, "SELECT created,fetched FROM calendars WHERE digest=?", TXT(hash));
        if (!next(q))
            return 404;
        created = ci(q, 0);
        fetched = ci(q, 1);
    }
    I rev;
    J *meals = get(load_house(&rev), "meals"), *plans = outings(r->now);
    if (!yyjson_mut_is_obj(meals) || !commit_db())
        return 500;
    Str oldest = date_at(r->now, -1);
    Appointment *all = own(calloc(1 + yyjson_mut_obj_size(meals) + len(plans), sizeof *all));
    size_t n = 0;
    MEMBERS (meals, it, k) {
        J *m = get(VAL(k), "agreed");
        if (!m || yes(VAL(k), "apart"))
            continue;
        Str key = as_str(k);
        if (!slot_key(key))
            return 500;
        if (strcmp(key, oldest) < 0)
            continue;
        Str day = copy_n(key, 10), id = str(m, "id"), name = dish_title(m);
        if (!*name || !integer(get(m, "cook"), 0, 2))
            return 500;
        time_t t = civil(day, str(m, "time"));
        if (t < 0)
            return 500;
        time_t prep = t - num(card_id(id) ? m : get(recipes, id), "minutes") * 60;
        Str slot = ((Str[]){"Breakfast", "Lunch", "Dinner"})[key[11] - '0'],
            cook = num(m, "cook") == 2 ? NULL : people[num(m, "cook")];
        Str desc = eq(id, "custom")
                       ? (cook ? fmt("%s handles it.", cook) : "Together.")
                       : fmt("%s. Start at %s%s (%s).", cook ? fmt("%s cooks", cook) : "Cook together",
                             stamp(prep, "%H:%M", false),
                             eq(day, stamp(prep, "%Y-%m-%d", false)) ? "" : " the night before", zone);
        all[n++] =
            (Appointment){key, fmt("%s · %s", slot, name), desc, NULL, t, 3600, get(m, "calendar"), NULL};
    }
    FOREACH (plans, it, tmp, o) {
        J *p = get(o, "agreed");
        if (!p || *str(o, "closed") || strcmp(str(p, "date"), oldest) < 0)
            continue;
        Str where = str(p, "address");
        J *pin = get(p, "pin");
        time_t t = civil(str(p, "date"), str(p, "time"));
        if (t < 0 || !id_ok(str(o, "id")) || !*str(p, "name") || (pin && !pin_ok(pin)))
            return 500;
        if (!*where && pin)
            where =
                fmt("%.6f, %.6f", yyjson_mut_get_num(get(pin, "lat")), yyjson_mut_get_num(get(pin, "lng")));
        all[n++] = (Appointment){
            fmt("outing:%s", str(o, "id")), str(p, "name"), NULL, where, t, 7200, get(p, "calendar"), pin};
    }
    *body = write_feed(all, n, created);
    if (mem.bad)
        return 500;
    if (record && r->now - fetched > 60000)
        RUN("UPDATE calendars SET fetched=? WHERE digest=?", INT(r->now), TXT(hash));
    r->etag = fmt("\"%s\"", digest(*body));
    if (matches_tag(match, r->etag)) {
        *body = "";
        return 304;
    }
    return 200;
}
