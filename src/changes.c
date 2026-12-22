#include "domain.h"
static bool record_event(Request *r) {
    J *u = r->event;
    if (!u)
        return true;
    int to = 1 - r->actor;
    Str target = str(u, "target"), kind = str(u, "kind");
    RUN("INSERT INTO updates(rev,recipient,target,info) VALUES(?,?,?,?)", INT(r->rev), INT(to), TXT(target),
        TXT(json(u)));
    if (!IS(kind, "quiet", "shopping", "placeHeart", ""))
        RUN("INSERT INTO push_queue(rev,endpoint,due) SELECT ?,endpoint,? FROM devices d JOIN sessions s ON "
            "s.digest=d.session WHERE d.actor=? AND s.actor=d.actor AND s.expires>?",
            INT(r->rev), INT(r->now), INT(to), INT(r->now));
    time_t now = r->now / 1000;
    struct tm before;
    localtime_r(&now, &before);
    before.tm_mday -= 7;
    before.tm_isdst = -1;
    RUN("DELETE FROM updates WHERE rev<=? OR json_extract(info,'$.when')<?", INT(r->rev - 250),
        INT((I)mktime(&before) * 1000 + r->now % 1000));
    if (strchr(target, '/') || prefix(target, "task:") || prefix(target, "outing:") ||
        IS(kind, "recipeReply", "placeReply"))
        RUN("UPDATE updates SET seen=1 WHERE recipient=? AND target=? AND seen=0", INT(r->actor),
            TXT(target));
    return !mem.bad;
}
static int change(Request *r) {
    J *c = r->in;
    Str op = str(c, "action");
    if (!integer(get(c, "actor"), r->actor, r->actor))
        return 400;
    if (!exec_sql("BEGIN IMMEDIATE"))
        return 500;
    bool place = prefix(op, "place."), outing = prefix(op, "outing.");
    int rc = 200;
    I prev = 0;
    J *h = NULL;
    if (place || outing || eq(op, "recipe.reply")) {
        r->rev = version(r->actor, NULL) + 1;
        rc = place ? place_change(r) : outing ? outing_change(r) : write_note(r);
        if (rc == 200)
            RUN("UPDATE household SET revision=? WHERE id=1", INT(r->rev));
    } else {
        h = load_house(&prev);
        r->rev = prev + 1;
        if (!h)
            return 500;
        if (!integer(get(c, "revision"), prev, prev))
            rc = 409;
        else if ((rc = house_change(r, h)) == 200) {
            if (RUN("UPDATE household SET data=?,revision=? WHERE id=1 AND revision=?", TXT(json(h)),
                    INT(r->rev), INT(prev)) != 1)
                return 500;
        }
    }
    bool dup = rc == DUPLICATE;
    if (rc != 200) {
        rollback_db();
        if (rc != 409 && !dup)
            return rc;
        if (!exec_sql("BEGIN"))
            return 500;
    } else if (!record_event(r))
        return 500;
    r->out = snapshot(r);
    if (place || (outing && rc != 200))
        put(r->out, "placeData", places());
    if (dup)
        put(r->out, "duplicate", B(true));
    if (!commit_db())
        return 500;
    r->changed = rc == 200;
    return dup ? 409 : rc;
}
static int mark_seen(Request *r) {
    if (!integer(get(r->in, "rev"), LLONG_MIN, LLONG_MAX) || !text_ok(str(r->in, "target"), 120))
        return 400;
    r->changed = RUN("UPDATE updates SET seen=1 WHERE recipient=? AND target=? AND rev<=? AND seen=0",
                     INT(r->actor), TXT(str(r->in, "target")), INT(num(r->in, "rev"))) > 0;
    return 204;
}
