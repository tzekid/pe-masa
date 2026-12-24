#include "domain.h"
#include "pantry.h"

static Str dish_title(J *p) {
    Str id = str(p, "id");
    return (eq(id, "custom") || card_id(id)) ? str(p, "name") : str(get(recipes, id), "name");
}
static Str description(J *p) {
    Str name = dish_title(p), id = str(p, "id"), when = str(p, "time");
    I role = num(p, "cook");
    Str cook = role == 2 ? "Together" : people[role == 1];
    if (eq(id, "custom"))
        return role == 2 ? fmt("%s · %s · Together", name, when)
                         : fmt("%s · %s · %s handles it", name, when, cook);
    if (eq(id, "tantuni"))
        name = fmt("%s · 4 wraps", name);
    J *needs = get(get(recipes, id), "needs");
    I eggs = num(needs, "eggs"), g = num(needs, "chili") + num(needs, "beans");
    if (eggs)
        name = fmt("%s · %lld egg%s", name, eggs, eggs == 1 ? "" : "s");
    if (g)
        name = fmt("%s · %lld g", name, g);
    return role == 2 ? fmt("%s · %s · Cook together", name, when)
                     : fmt("%s · %s · %s cooks", name, when, cook);
}
static J *agreement(Request *r) {
    return OBJ(K("sequence", N(r->rev)), K("changed", N(r->now / 1000)));
}
static unsigned meal_diff(J *a, J *b) {
    return (!eq(str(a, "id"), str(b, "id")) || !eq(str(a, "name"), str(b, "name")) ? 1u : 0u) |
           (!eq(str(a, "time"), str(b, "time")) ? 2u : 0u) | (num(a, "cook") != num(b, "cook") ? 4u : 0u);
}
static int meal_change(Request *r, J *meals) {
    J *c = r->in;
    Str k = str(c, "key"), action = str(c, "action"), who = people[r->actor];
    if (!slot_key(k))
        return 400;
    Str day = copy_n(k, 10), slot = slots[k[11] - '0'];
    if (strcmp(day, date_at(r->now, 0)) < 0 || strcmp(day, date_at(r->now, 6)) > 0)
        return 400;
    Str now = stamp(r->now / 1000, "%H:%M", false);
    J *m = get(meals, k);
    if (!m) {
        m = OBJ(K("chat", arr()));
        put(meals, k, m);
    }
    J *chat = get(m, "chat"), *a = get(m, "agreed"), *p = get(m, "pending"), *ask = get(m, "ask");
    if (get(a, "cooked") && !eq(action, "reply"))
        return reject(r, "Undo cooking before changing this meal.");
    Str title, detail = "", log = NULL;
    Str question = fmt("What do you fancy for %s?", slot);
    if (eq(action, "reply")) {
        if (!text_ok(str(c, "message"), 500))
            return 400;
        detail = trim(str(c, "message"));
        title = fmt("%s replied", who);
        push(chat, OBJ(K("by", N(r->actor)), K("at", S(now)), K("text", S(detail))));
    } else if (eq(action, "ask")) {
        if (a || p || ask)
            return 400;
        put(m, "ask", OBJ(K("by", N(r->actor)), K("at", S(now))));
        put(m, "apart", B(false));
        title = fmt("%s asked about %s", who, slot);
        detail = question;
    } else if (eq(action, "propose")) {
        J *input = get(c, "proposal");
        Str id = str(input, "id"), name = trim(str(input, "name")), time = str(input, "time");
        bool custom = eq(id, "custom");
        J *card = card_id(id) ? recipe_by_id(id) : NULL;
        if (card_id(id) && (!card || num(input, "version") != num(card, "version")))
            return 409;
        if (custom && (!text_ok(name, 80) || strpbrk(name, "\r\n\t")))
            return reject(r, "Give the meal a name of up to 80 characters.");
        if ((!card && !custom && (!get(recipes, id) || *name)) || !valid_clock(time) ||
            !integer(get(input, "cook"), 0, 2))
            return 400;
        if (civil(day, time) < 0)
            return reject(r, date_error);
        J *offer = OBJ(K("id", S(id)), K("name", custom ? S(name) : NULL), K("time", S(time)),
                       K("cook", N(num(input, "cook"))), K("by", N(r->actor)), K("at", S(now)));
        if (card) {
            put(offer, "name", S(str(card, "name")));
            put(offer, "minutes", N(num(card, "minutes")));
            put(offer, "version", N(num(card, "version")));
        }
        if ((a && !meal_diff(a, offer)) || (p && !meal_diff(p, offer)))
            return 400;
        if (ask)
            push(chat, OBJ(K("by", N(num(ask, "by"))), K("at", S(str(ask, "at"))), K("text", S(question))));
        J *prior = a ? a : p;
        if (!a && p && num(p, "by") == r->actor && get(m, "before"))
            prior = get(m, "before");
        put(m, "before", clone_json(prior));
        put(m, "pending", offer);
        del(m, "ask");
        put(m, "apart", B(false));
        title = fmt("%s suggested %s", who, dish_title(offer));
        detail = description(offer);
        if (prior) {
            unsigned diff = meal_diff(prior, offer);
            if (!custom && diff == 4)
                title = fmt("%s %s", who,
                            num(offer, "cook") == 2          ? "suggested cooking together"
                            : num(offer, "cook") == r->actor ? "offered to cook"
                                                             : "asked you to cook");
            else if (!custom && diff == 2)
                title = fmt("%s suggested %s instead of %s", who, time, str(prior, "time"));
            else if (custom || diff != 1)
                title = fmt("%s suggested changes to %s", who, slot);
            log = fmt("%s proposed %s", who, detail);
        } else if (len(chat))
            log = fmt("%s suggested %s", who, detail);
    } else {
        if (eq(action, "accept")) {
            if (!p || num(p, "by") == r->actor)
                return 400;
            if (civil(day, str(p, "time")) < 0)
                return reject(r, date_error);
            J *accepted = clone_json(p);
            put(accepted, "calendar", agreement(r));
            put(m, "agreed", accepted);
            title = fmt("%s agreed to %s", who, slot);
            detail = description(accepted);
            log = fmt("%s agreed · %s", who, detail);
        } else if (eq(action, "pass")) {
            if (!p && !ask)
                return 400;
            bool mine = num(p ? p : ask, "by") == r->actor;
            title = mine ? fmt("%s withdrew the suggestion", who)
                    : a  ? fmt("%s kept the current plan", who)
                         : fmt("%s passed on %s", who, slot);
            detail = a ? fmt("Still agreed · %s", description(a)) : p ? description(p) : "";
            log = title;
        } else if (IS(action, "apart", "cancel")) {
            bool apart = eq(action, "apart");
            if ((!apart && (!a || p)) || (apart && a && p))
                return 400;
            if (a)
                detail = description(a);
            put(m, "apart", B(apart));
            del(m, "agreed");
            title = apart ? fmt("%s will eat separately", who) : fmt("%s cancelled %s", who, slot);
            log = title;
        } else
            return 400;
        del(m, "ask");
        del(m, "pending");
        del(m, "before");
    }
    if (log)
        push(chat, OBJ(K("event", S(log)), K("by", N(r->actor)), K("at", S(now))));
    retain(chat, 250);
    event(r, action, k, title, detail);
    return 200;
}

// Store a relative choice with the cook, but put a concrete local date on
// each task. A batch has one activity and no partial writes on failure.
static int quick_tasks(Request *r, J *tasks) {
    J *entry = get(r->in, "entry");
    Str when = str(entry, "when"), text = str(entry, "text");
    if (!integer(get(entry, "who"), 0, 2) || !IS(when, "today", "tomorrow", "none"))
        return 400;
    Str due = eq(when, "none") ? NULL : date_at(r->now, eq(when, "tomorrow"));
    I owner = num(entry, "who");
    char *raw = own(strdup(text)), *saveptr = NULL;
    Str first = NULL, id = NULL;
    int n = 0;
    for (char *line = strtok_r(raw, "\r\n", &saveptr); line; line = strtok_r(NULL, "\r\n", &saveptr)) {
        Str title = trim(line);
        if (!*title)
            continue;
        if (len(tasks) >= 500)
            return reject(r, "This list holds up to 500 tasks.");
        if (++n > 60 || !text_ok(title, 120))
            return reject(r, "Add up to 60 tasks, with 120 characters per line.");
        id = token();
        if (n == 1)
            first = title;
        push(tasks, OBJ(K("id", S(id)), K("text", S(title)), K("who", N(owner)),
                        K("due", due ? S(due) : NULL), K("done", B(false))));
    }
    if (!n)
        return 400;
    J *pref = OBJ(K("who", N(owner)), K("when", S(when)));
    if (RUN("INSERT OR REPLACE INTO settings VALUES(?,?)", TXT(fmt("tasks:%d", r->actor)), TXT(json(pref))) !=
        1)
        return 500;
    // Both people see these in the list. Only a handoff needs a new alert.
    if (owner != r->actor) {
        bool assigned = owner != 2;
        Str count = n == 1 ? "a task" : fmt("%d tasks", n);
        Str title = fmt("%s %s %s", people[r->actor], assigned ? "assigned you" : "added", count);
        event(r, assigned ? "assignment" : "task", n == 1 ? fmt("task:%s", id) : "tasks", title,
              n == 1 ? first : fmt("%s + %d more", first, n - 1));
    }
    return 200;
}

// Keep a single occurrence. Missed weeks never create a backlog.
static Str following_due(Str due, I now, bool weekly) {
    Str today = date_at(now, 0);
    if (!*due)
        return date_at(now, weekly ? 7 : 1);
    struct tm d = {.tm_hour = 12, .tm_isdst = -1};
    strptime(due, "%Y-%m-%d", &d);
    mktime(&d);
    if (strcmp(due, today) < 0) {
        time_t t = now / 1000;
        struct tm local;
        localtime_r(&t, &local);
        return date_at(now, weekly ? (d.tm_wday - local.tm_wday + 6) % 7 + 1 : 1);
    }
    d.tm_mday += weekly ? 7 : 1;
    d.tm_isdst = -1;
    return stamp(mktime(&d), "%Y-%m-%d", false);
}
static int list_change(Request *r, J *h) {
    J *c = r->in;
    Str kind = str(c, "kind"), op = str(c, "action"), who = people[r->actor];
    if (!IS(kind, "tasks", "extras"))
        return 400;
    bool task = eq(kind, "tasks");
    J *a = get(h, kind);
    if (eq(op, "add-groceries")) {
        if (task)
            return 400;
        char *raw = own(strdup(str(c, "message"))), *state = NULL;
        size_t n = 0;
        Str first = "";
        for (char *s = strtok_r(raw, "\r\n", &state); s; s = strtok_r(NULL, "\r\n", &state)) {
            Str line = trim(s);
            if (!*line)
                continue;
            if (++n > 60 || len(a) >= 500)
                return reject(r, "Add up to 60 items at once, with up to 500 on the list.");
            if (!text_ok(line, 120))
                return reject(r, "Keep each item to 120 characters.");
            if (n == 1)
                first = line;
            push(a, OBJ(K("id", S(token())), K("text", S(line)), K("who", N(r->actor)), K("done", B(false))));
        }
        if (!n)
            return 400;
        event(r, "quiet", "groceries", fmt("%s added groceries", who), n == 1 ? first : fmt("%zu items", n));
        return 200;
    }
    if (eq(op, "clear") && task) {
        J *open = arr();
        FOREACH (a, it, tmp, v)
            if (!yes(v, "done"))
                push(open, clone_json(v));
        put(h, kind, open);
        event(r, "quiet", "tasks", fmt("%s cleared completed tasks", who), "");
        return 200;
    }
    bool add = eq(op, "add-task");
    if (add && !task)
        return 400;
    if (add && get(get(c, "entry"), "when"))
        return quick_tasks(r, a);
    if (!add && !integer(get(c, "index"), 0, (I)len(a)))
        return 400;
    size_t index = add ? len(a) : (size_t)num(c, "index");
    J *old = eq(op, "insert") ? NULL : at(a, index);
    if (task && eq(op, "tick") && get(c, "id") &&
        (!old || !eq(str(old, "id"), str(c, "id")) || yes(old, "done") != yes(c, "expected")))
        return 409;
    Str topic = task ? "task" : "quiet", what = task ? "a task" : "an item", detail = str(old, "text"),
        id = str(old, "id"), title;
    if (task && !*id) {
        Str restore = str(get(c, "entry"), "id");
        if (eq(op, "insert") && strlen(restore) == 43 &&
            strspn(restore, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-") == 43) {
            FOREACH (a, it, tmp, row)
                if (eq(str(row, "id"), restore))
                    return 409;
            id = restore;
        } else
            id = token();
    }
    if (IS(op, "put", "insert", "add-task")) {
        J *e = get(c, "entry");
        Str due = str(e, "due");
        Str repeat = str(get(e, "repeat") ? e : old, "repeat");
        if (*repeat && (!task || !IS(repeat, "daily", "weekly") || yes(e, "done")))
            return 400;
        I who_id = num(e, "who");
        if (!text_ok(str(e, "text"), 120) || !integer(get(e, "who"), 0, task ? 2 : 1) ||
            (!old && len(a) >= 500) || (*due && (!task || !valid_day(due))))
            return 400;
        detail = trim(str(e, "text"));
        J *entry = OBJ(K("id", S(*id ? id : token())), K("text", S(detail)), K("due", *due ? S(due) : NULL),
                       K("who", N(who_id)), K("done", B(yes(e, "done"))));
        if (*repeat)
            put(entry, "repeat", S(repeat));
        title = fmt("%s %s %s", who, old ? "updated" : "added", what);
        if (task && (!old || num(old, "who") != who_id)) {
            if (who_id == 1 - r->actor) {
                topic = "assignment";
                title = fmt("%s assigned you a task", who);
            } else if (old && who_id == r->actor) {
                topic = "assignment";
                title = fmt("%s took over a task", who);
            } else if (old)
                title = fmt("%s made a task available to either of you", who);
        }
        if (old)
            yyjson_mut_arr_replace(a, index, entry);
        else if (!yyjson_mut_arr_insert(a, entry, index))
            return 500;
    } else if (eq(op, "tick") && old) {
        bool was = yes(old, "done");
        if (task && *str(old, "repeat")) {
            if (!get(c, "expectedDue") || !eq(str(c, "expectedDue"), str(old, "due")))
                return 409;
            Str due = following_due(str(old, "due"), r->now, eq(str(old, "repeat"), "weekly"));
            if (!valid_day(due))
                return reject(r, "Choose a date in range for the next task.");
            put(old, "due", S(due));
        } else
            put(old, "done", B(!was));
        if (!task)
            return 200;
        put(old, "id", S(id));
        title = fmt("%s %s a task", who, was ? "reopened" : "finished");
    } else if (eq(op, "delete") && old) {
        yyjson_mut_arr_remove(a, index);
        title = fmt("%s removed %s", who, what);
    } else
        return 400;
    if (!(task && !old && !eq(op, "insert") && num(get(c, "entry"), "who") == r->actor))
        event(r, topic, task ? fmt("task:%s", id) : "groceries", title, detail);
    return 200;
}
static int house_change(Request *r, J *h) {
    J *c = r->in;
    Str op = str(c, "action");
    Str oldest = date_at(r->now, -1);
    MEMBERS (get(h, "meals"), it, k)
        if (strcmp(as_str(k), oldest) < 0)
            yyjson_mut_obj_iter_remove(&it);
    RUN("DELETE FROM settings WHERE key IN ('cleared','solo-cook') AND json_extract(value,'$.until')<?",
        INT(r->now));
    if (IS(op, "cook", "uncook"))
        return reconcile(r, h);
    if (IS(op, "favourite", "shop-dish"))
        return choose_dish(r, h);
    if (IS(op, "clear-bought", "restore-bought"))
        return clear_bought(r, h);
    if (IS(op, "card.save", "card.remove"))
        return edit_card(r, h);
    if (eq(op, "stock")) {
        Str id = str(c, "id");
        J *v = get(c, "stock");
        bool found = kitchen_food(id);
        MEMBERS (recipes, itr, rk)
            if (num(get(VAL(rk), "needs"), id) > 0)
                found = true;
        if (!found || !integer(get(v, "held"), 0, 99999) || !integer(get(v, "bought"), 0, 99999) ||
            (yes(v, "assumed") && !IS(id, "seasoning", "fryingOil", "sunflower", "oil")))
            return 400;
        put(get(h, "stock"), id,
            OBJ(K("held", N(num(v, "held"))), K("bought", N(num(v, "bought"))),
                K("assumed", B(yes(v, "assumed")))));
        return 200;
    }
    if (IS(op, "add-task", "add-groceries", "tick", "insert", "delete", "put", "clear"))
        return list_change(r, h);
    int rc = meal_change(r, get(h, "meals"));
    if (rc == 200 && eq(op, "accept")) {
        Str id = str(get(get(get(h, "meals"), str(c, "key")), "agreed"), "id");
        if (get(h, "shoppingFor"))
            del(get(h, "shoppingFor"), id);
        if (!eq(id, "custom")) {
            J *recent = arr();
            push(recent, S(id));
            FOREACH (get(h, "recent"), it, tmp, dish)
                if (len(recent) < 5 && !eq(as_str(dish), id))
                    push(recent, clone_json(dish));
            put(h, "recent", recent);
        }
    }
    return rc;
}
