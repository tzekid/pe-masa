#pragma once
#include "domain.h"

static void deduct(J *v, I count) {
    I held = num(v, "held"), bought = num(v, "bought");
    I from_home = count < held ? count : held;
    I left = held + bought - count;
    put(v, "held", N(held - from_home));
    put(v, "bought", N(bought - (count - from_home)));
    J *check = get(v, "check");
    if (!left)
        del(v, "check");
    else if (num(check, "amount") > left)
        put(check, "amount", N(left));
}

static void remember_counts(Request *r, J *before, J *after) {
    Str cache = fmt("pantry:%d", r->actor);
    J *batch =
        OBJ(K("before", before), K("after", after), K("batch", N(r->rev)), K("until", N(r->now + 30000)));
    RUN("INSERT OR REPLACE INTO settings VALUES(?,?)", TXT(cache), TXT(json(batch)));
}

// Update only the foods shown on the sheet. Keep one short-lived undo per
// cook. A partner's newer count must never be overwritten by that undo.
static int check_stock(Request *r, J *h) {
    J *c = r->in, *stock = get(h, "stock"), *used = get(c, "used");
    Str op = str(c, "action"), cache = fmt("pantry:%d", r->actor);
    if (eq(op, "restore-stock")) {
        QUERY(q, "SELECT value FROM settings WHERE key=?", TXT(cache));
        J *last = next(q) ? cj(q, 0) : NULL;
        if (!last || num(last, "until") < r->now || num(c, "batch") != num(last, "batch"))
            return reject(r, "This undo expired. Check your groceries.");
        MEMBERS (get(last, "after"), it, k) {
            Str food = as_str(k);
            if (!yyjson_mut_equals(VAL(k), get(stock, food)))
                return reject(r, "Groceries changed. Your newer amounts are safe.");
            put(stock, food, clone_json(get(get(last, "before"), food)));
        }
        RUN("DELETE FROM settings WHERE key=?", TXT(cache));
        return 200;
    }
    bool check = eq(op, "check-stock");
    Str meal = str(c, "meal");
    bool dinners = check && eq(meal, "dinners");
    Str id = str(c, "id");
    J *dish = card_id(id) ? get(get(h, "book"), id) : get(recipes, id);
    if (!yyjson_mut_is_obj(used) || (!check && !dish))
        return 400;
    if (!eq(str(c, "day"), date_at(r->now, 0)))
        return reject(r, "The day changed. Reopen groceries.");
    J *before = obj(), *after = obj();
    MEMBERS (stock, it, k) {
        Str food = as_str(k);
        J *v = VAL(k);
        if (check ? !get(v, "check") : !get(get(dish, "needs"), food))
            continue;
        J *question = get(v, "check");
        if (dinners && (yes(question, "review") || get(check_parts(question), "earlier")))
            continue;
        if (check && *meal && !dinners &&
            !(yes(question, "review") ? eq(meal, "inventory") : get(check_parts(question), meal) != NULL))
            continue;
        I held = num(v, "held"), bought = num(v, "bought"), available = held + bought;
        if (!available || yes(v, "assumed"))
            continue;
        I balance = check && yes(question, "review") ? num(question, "balance") : 0;
        if (balance && num(used, food) > balance)
            return reject(r, "New purchases are separate. Reopen groceries to check the earlier amount.");
        if (!integer(get(used, food), 0, available))
            return reject(r, "Check your current amounts.");
        I count = num(used, food);
        // An automatic estimate cannot consume later purchases. Require
        // the exact adjustment for this food as well as a valid total.
        I planned = num(question, "amount");
        if (dinners && count > planned &&
            !integer(get(get(c, "extraUsed"), food), count - planned, count - planned))
            return reject(r, "Reopen groceries to check the earlier amounts.");
        put(before, food, clone_json(v));
        deduct(v, count);
        put(v, "counted", S(date_at(r->now, 0)));
        if (check && *meal && !dinners && !eq(meal, "inventory"))
            remove_check(v, meal);
        else if (check)
            del(v, "check");
        put(after, food, clone_json(v));
    }
    if (!yyjson_mut_obj_size(after) || yyjson_mut_obj_size(after) != yyjson_mut_obj_size(used))
        return reject(r, "Your list changed. Check groceries again.");
    remember_counts(r, before, after);
    return 200;
}

// Complete one agreement or one shopping request. Quantities and the end of demand
// must share the same transaction, including when both cooks tap Finish.
static int reconcile(Request *r, J *h) {
    J *c = r->in, *stock = get(h, "stock");
    Str key = str(c, "key"), id = str(c, "id");
    bool undo = eq(str(c, "action"), "uncook"), solo = eq(key, "shopping");
    J *a = NULL, *done = NULL, *requests = get(h, "shoppingFor");
    if (solo) {
        // Undo is only for the immediately preceding completion. This also
        // prevents reviving an old request after an agreement or a recipe edit.
        if (undo) {
            QUERY(q, "SELECT value FROM settings WHERE key='solo-cook'");
            J *last = next(q) ? cj(q, 0) : NULL;
            if (!last || !eq(str(last, "id"), id) || num(last, "rev") != r->rev - 1 ||
                num(c, "sequence") != num(last, "rev") || num(last, "actor") != r->actor ||
                num(last, "until") < r->now || get(requests, id))
                return reject(r, "Your list changed. Check groceries before adding the dish again.");
            done = get(last, "used");
        } else if (!get(requests, id) || !integer(get(c, "sequence"), num(requests, id), num(requests, id)))
            return reject(r, "That request changed. Check groceries before finishing.");
    } else {
        if (!slot_key(key) || strcmp(copy_n(key, 10), date_at(r->now, -1)) < 0)
            return 400;
        J *m = get(get(h, "meals"), key);
        a = get(m, "agreed");
        done = get(a, "cooked");
        I seq = num(get(a, "calendar"), "sequence");
        if (!a || yes(a, "askedStock") || get(m, "pending") || !eq(str(a, "id"), id) || !!done != undo ||
            !integer(get(c, "sequence"), seq, seq))
            return reject(r, "That meal changed. Check the plan before updating groceries.");
    }
    J *dish = card_id(id) ? get(get(h, "book"), id) : get(recipes, id);
    if (!dish)
        return 400;
    J *needs = get(dish, "needs"), *used = get(c, "used"), *adjustments = obj();
    if (!undo && (!yyjson_mut_is_obj(used) || yyjson_mut_obj_size(used) != yyjson_mut_obj_size(needs)))
        return 400;
    MEMBERS (needs, it, k) {
        Str food = as_str(k);
        J *v = get(stock, food), *row = get(done, food);
        I held = num(v, "held"), bought = num(v, "bought");
        if (undo) {
            if (!row || (!solo && yes(c, "keepCounts")))
                continue;
            if (held != num(row, "held") || bought != num(row, "bought") || yes(v, "assumed"))
                return reject(r, "Quantities changed since cooking. Check groceries before undoing.");
            if (get(v, "check") || get(row, "check")) {
                if (!get(v, "check") || !get(row, "check") ||
                    !yyjson_mut_equals(get(v, "check"), get(row, "check")))
                    return reject(r, "Stock was reviewed since cooking. Keep current amounts.");
            }
            put(v, "counted", clone_json(get(row, "priorDate")));
            put(v, "check", clone_json(get(row, "priorCheck")));
            put(v, "held", N(held + num(row, "fromHome")));
            put(v, "bought", N(bought + num(row, "fromShop")));
        } else {
            if (!integer(get(used, food), 0, yes(v, "assumed") ? 0 : held + bought))
                return reject(r, "Check the amount used against the quantity in groceries.");
            I count = num(used, food);
            if (!count)
                continue;
            I from_home = count < held ? count : held, from_shop = count - from_home;
            J *previous_check = clone_json(get(v, "check"));
            J *prior_date = clone_json(get(v, "counted"));
            deduct(v, count);
            // Confirmed use dates this balance. Undo restores the older review.
            if (yes(previous_check, "review"))
                del(v, "check");
            put(v, "counted", S(date_at(r->now, 0)));
            held -= from_home;
            bought -= from_shop;

            put(adjustments, food,
                OBJ(K("priorDate", prior_date), K("priorCheck", previous_check),
                    K("check", clone_json(get(v, "check"))), K("held", N(held)), K("bought", N(bought)),
                    K("fromHome", N(from_home)), K("fromShop", N(from_shop))));
        }
    }
    if (!solo)
        put(a, "cooked", undo ? NULL : adjustments);
    else if (undo) {
        put(requests, id, N(r->rev));
        RUN("DELETE FROM settings WHERE key='solo-cook'");
    } else {
        del(requests, id);
        J *last = OBJ(K("id", S(id)), K("rev", N(r->rev)), K("actor", N(r->actor)),
                      K("until", N(r->now + 30000)), K("used", adjustments));
        RUN("INSERT OR REPLACE INTO settings VALUES('solo-cook',?)", TXT(json(last)));
    }
    event(r, "quiet", key, fmt("%s %s cooking", people[r->actor], undo ? "undid" : "finished"),
          str(dish, "name"));
    return 200;
}

// The undo buffer stays out of normal snapshots, even at the 500-row limit.
static int clear_bought(Request *r, J *h) {
    J *a = get(h, "extras");
    if (eq(str(r->in, "action"), "restore-bought")) {
        QUERY(q, "SELECT value FROM settings WHERE key='cleared'");
        J *old = next(q) ? cj(q, 0) : NULL, *items = get(old, "rows");
        if (!old || num(old, "rev") != num(r->in, "batch") || num(old, "actor") != r->actor ||
            num(old, "until") < r->now || len(items) + len(a) > 500)
            return reject(r, "Couldn’t restore those items. Check the latest list.");
        FOREACH (items, it, step, row)
            push(a, clone_json(row));
        RUN("DELETE FROM settings WHERE key='cleared'");
        return 200;
    }
    J *bought = arr(), *open = arr();
    FOREACH (a, it, step, v)
        push(yes(v, "done") ? bought : open, clone_json(v));
    if (!len(bought))
        return 400;
    J *batch =
        OBJ(K("actor", N(r->actor)), K("rev", N(r->rev)), K("until", N(r->now + 30000)), K("rows", bought));
    RUN("INSERT OR REPLACE INTO settings VALUES('cleared',?)", TXT(json(batch)));
    put(h, "extras", open);
    return 200;
}

// New demand can reuse an old purchase. Remember which checks were
// introduced by an agreement so undo leaves pre-existing questions alone.
static J *review_purchases(J *h, J *recipe, I now) {
    J *reviews = obj();
    Str threshold = date_at(now, -3);
    MEMBERS (get(recipe, "needs"), ingredients, k) {
        Str food = as_str(k);
        J *v = get(get(h, "stock"), food);
        if (num(v, "bought") && !yes(v, "assumed") && !get(v, "check") &&
            !IS(food, "seasoning", "oil", "fryingOil", "sunflower", "sumac", "paprika") &&
            strcmp(str(v, "counted"), threshold) <= 0) {
            put(v, "check", OBJ(K("review", B(true)), K("amount", N(0))));
            put(reviews, food, B(true));
        }
    }
    return reviews;
}

static int choose_dish(Request *r, J *h) {
    Str id = str(r->in, "id");
    bool favourite = eq(str(r->in, "action"), "favourite");
    Str field = favourite ? "favourites" : "shoppingFor";
    J *dish = card_id(id) ? get(get(h, "book"), id) : get(recipes, id);
    if (!dish || !yyjson_mut_is_bool(get(r->in, "enabled")))
        return 400;
    if (!favourite && !yyjson_mut_obj_size(get(dish, "needs")))
        return 400;
    J *list = get(h, field);
    if (!list) {
        list = obj();
        put(h, field, list);
    }
    if (yes(r->in, "enabled")) {
        if (favourite && !get(list, id) && yyjson_mut_obj_size(list) >= 5)
            return reject(r, "Unpin a favourite before adding another. There are five spaces.");
        if (!favourite) {
            MEMBERS (get(h, "meals"), it, k) {
                J *meal = get(VAL(k), "agreed");
                if (!get(meal, "cooked") && eq(str(meal, "id"), id) &&
                    strcmp(copy_n(as_str(k), 10), date_at(r->now, 0)) >= 0)
                    return reject(r, "This dish is already on the list.");
            }
        }
        if (!favourite && !get(list, id))
            review_purchases(h, dish, r->now);
        put(list, id, N(r->rev));
    } else
        del(list, id);
    return 200;
}
