#include "domain.h"

static int check_time(Request *r, Str day, Str clock) {
    time_t t = civil(day, clock);
    if (t < 0)
        return reject(r, date_error);
    if (strcmp(day, date_at(r->now, 365)) > 0)
        return reject(r, "Choose a date in the next 365 days.");
    if (t <= r->now / 1000)
        return reject(r, "That time has passed. Pick a later time.");
    return 200;
}
static bool same_offer(J *x, J *y) {
    if (!x || !y)
        return false;
    const Str fields[] = {"spot", "date", "time", "name", "address", "link"};
    for (size_t i = 0; i < COUNT(fields); i++)
        if (!eq(str(x, fields[i]), str(y, fields[i])))
            return false;
    J *p = get(x, "pin"), *q = get(y, "pin");
    return (!p && !q) || (p && q && yyjson_mut_equals(p, q));
}
static int offer_for(Request *r, J **out) {
    J *c = r->in;
    Str id = str(c, "spot"), day = str(c, "date"), clock = str(c, "time");
    if (!id_ok(id))
        return 400;
    int rc = check_time(r, day, clock);
    if (rc != 200)
        return rc;
    bool found;
    J *p = place_by_id(id, &found);
    if (!p)
        return reject(r, "This place was removed. Choose another place.");
    Str purpose = str(p, "purpose"), name = str(p, "name"), address = str(p, "address"),
        link = str(p, "link"), cat = str(p, "category");
    J *pin = get(p, "pin");
    if (yyjson_mut_is_null(pin))
        pin = NULL;
    bool legacy = !*purpose && eq(cat, "other") && (*address || pin || *link) &&
                  (!strcasecmp(name, "home") || !strcasecmp(name, "work"));
    if (legacy || yes(p, "archived") || eq(purpose, "address"))
        return reject(r, "Choose an outing from your saved places.");
    if (num(c, "placeVersion") != num(p, "version"))
        return 409;
    *out = OBJ(K("spot", S(id)), K("name", S(name)), K("address", S(address)), K("category", S(cat)),
               K("link", *link ? S(link) : NULL), K("pin", clone_json(pin)), K("date", S(day)),
               K("time", S(clock)), K("by", N(r->actor)));
    return 200;
}
static int outing_change(Request *r) {
    J *c = r->in;
    Str id = str(c, "id"), op = str(c, "action"), text = trim(str(c, "message")), who = people[r->actor],
        today = date_at(r->now, 0);
    bool propose = eq(op, "outing.propose"), reply = eq(op, "outing.reply");
    if (!id_ok(id) || runes(text) > 500)
        return 400;
    J *o = NULL;
    {
        QUERY(q, "SELECT data FROM outings WHERE id=?", TXT(id));
        if (next(q))
            o = cj(q, 0);
    }
    if (!o) {
        if (!propose || num(c, "outingVersion"))
            return 409;
        o = OBJ(K("id", S(id)), K("chat", arr()));
    }
    if (*str(o, "closed") || (!reply && num(o, "version") != num(c, "outingVersion")))
        return 409;
    J *a = get(o, "agreed"), *p = get(o, "pending"), *label = p ? p : a, *chat = get(o, "chat");
    Str title;
    if (propose) {
        J *offer = NULL;
        int rc = offer_for(r, &offer);
        if (rc != 200)
            return rc;
        if (same_offer(offer, p) || same_offer(offer, a))
            return reject(r, "Choose a different place, date or time.");
        QUERY(q,
              "SELECT 1 FROM outings WHERE id<>?1 AND until>=?2 AND ("
              "(json_extract(data,'$.pending.spot')=?3 AND json_extract(data,'$.pending.date')=?4 AND "
              "json_extract(data,'$.pending.time')=?5) OR "
              "(json_extract(data,'$.agreed.spot')=?3 AND json_extract(data,'$.agreed.date')=?4 AND "
              "json_extract(data,'$.agreed.time')=?5)) LIMIT 1",
              TXT(id), TXT(today), TXT(str(c, "spot")), TXT(str(c, "date")), TXT(str(c, "time")));
        if (next(q))
            return reject(r, "That place and time are already in your plans.");
        if (!p || num(p, "by") != r->actor)
            put(o, "before", clone_json(p));
        if (*text)
            put(offer, "note", S(text));
        put(o, "pending", offer);
        label = offer;
        title = fmt("%s %s", who, (p || a) ? "suggested a change" : "invited you out");
    } else if (eq(op, "outing.accept")) {
        if (!p || num(p, "by") == r->actor)
            return 400;
        int rc = check_time(r, str(p, "date"), str(p, "time"));
        if (rc != 200)
            return rc;
        J *confirmed = clone_json(p);
        put(confirmed, "calendar", agreement(r));
        put(o, "agreed", confirmed);
        del(o, "pending");
        del(o, "before");
        title = fmt("%s accepted the outing", who);
    } else if (eq(op, "outing.pass")) {
        if (!p)
            return 400;
        bool mine = num(p, "by") == r->actor;
        title = fmt("%s %s", who,
                    a ? (mine ? "withdrew the change" : "kept the original plan")
                      : (mine ? "withdrew the invitation" : "declined the invitation"));
        if (a) {
            label = a;
            del(o, "before");
        } else {
            put(o, "closed", S(title));
            put(o, "before", clone_json(p));
        }
        del(o, "pending");
    } else if (eq(op, "outing.cancel")) {
        if (!a || p)
            return 400;
        title = fmt("%s cancelled the outing", who);
        put(o, "closed", S(title));
        put(o, "before", clone_json(a));
        del(o, "agreed");
    } else if (reply && label && *text)
        title = fmt("%s replied about an outing", who);
    else
        return 400;
    Str venue = str(label, "spot");
    time_t day = civil(str(label, "date"), "12:00");
    Str detail = fmt("%s · %s %d %s at %s", str(label, "name"), stamp(day, "%a", false),
                     atoi(str(label, "date") + 8), stamp(day, "%b", false), str(label, "time"));
    put(event(r, op, fmt("outing:%s", id), title, detail), "venue", S(venue));
    if (!reply) {
        put(o, "version", N(r->rev));
        if (!propose || p || a)
            push(chat, OBJ(K("event", S(fmt("%s · %s", title, detail))), K("venue", S(venue)), K("by", N(0)),
                           K("at", S(""))));
    }
    if (*text && (propose || reply))
        push(chat, OBJ(K("by", N(r->actor)), K("text", S(text)), K("at", S(message_time(r->now))),
                       K("venue", S(venue)), K("offer", propose ? B(true) : NULL)));
    retain(chat, 40);
    Str until = today;
    for (int i = 0; i < 2; i++) {
        Str d = str(get(o, i ? "agreed" : "pending"), "date");
        if (strcmp(d, until) > 0)
            until = d;
    }
    RUN("DELETE FROM outings WHERE until<?", TXT(date_at(r->now, -7)));
    RUN("INSERT INTO outings VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET "
        "data=excluded.data,until=excluded.until",
        TXT(id), TXT(until), TXT(json(o)));
    return 200;
}
