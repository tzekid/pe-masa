// Use a fresh household in the disposable test database.
static void shopping_cycles(void) {
    CHECK(RUN("UPDATE household SET data=? WHERE id=1", TXT("{\"meals\":{},\"stock\":{\"eggs\":{\"held\":2,"
                                                            "\"bought\":10}},\"tasks\":[],\"extras\":[]}")) ==
          1);
    I rev = version(0, NULL);
    Str id = "menemen-5";
    save(0, OBJ(K("action", S("shop-dish")), K("id", S(id)), K("enabled", B(true))), rev++, 200);
    J *used = obj();
    MEMBERS (get(get(recipes, id), "needs"), it, k)
        put(used, as_str(k), N(eq(as_str(k), "eggs") ? 5 : 0));
    J *solo = OBJ(K("action", S("cook")), K("key", S("shopping")), K("id", S(id)), K("sequence", N(rev)),
                  K("used", clone_json(used)));
    Request one = save(0, clone_json(solo), rev++, 200);
    CHECK(!get(get(one.out, "shoppingFor"), id) && num(get(get(one.out, "stock"), "eggs"), "bought") == 7);
    save(1, clone_json(solo), rev, 422);
    J *restore =
        OBJ(K("action", S("uncook")), K("key", S("shopping")), K("id", S(id)), K("sequence", N(rev)));
    save(1, clone_json(restore), rev, 422);
    Request again = save(0, restore, rev++, 200);
    CHECK(num(get(again.out, "shoppingFor"), id) == rev &&
          num(get(get(again.out, "stock"), "eggs"), "held") == 2);
    save(0, clone_json(solo), rev, 422);
    puts("PASS shopping-only cooking, owner undo, previous request cannot be reused");
    for (int day = 0; day < 2; ++day) {
        Str key = fmt("%s/2", date_at(ms(), day));
        J *meal = OBJ(K("id", S(id)), K("time", S("19:00")), K("cook", N(2)));
        save(0, OBJ(K("action", S("propose")), K("key", S(key)), K("proposal", meal)), rev++, 200);
        Request approved = save(1, choice(key), rev++, 200);
        CHECK(!get(get(approved.out, "shoppingFor"), id));
        J *finish = OBJ(K("action", S("cook")), K("key", S(key)), K("id", S(id)), K("sequence", N(rev)),
                        K("used", clone_json(used)));
        Request done = save(0, finish, rev++, 200);
        J *eggs = get(get(done.out, "stock"), "eggs");
        CHECK(num(eggs, "bought") == 7 - 5 * day && num(eggs, "held") == 0);
        save(1, clone_json(finish), rev - 1, 409);
        save(1, clone_json(finish), rev, 422);
        if (!day) {
            J *undo = clone_json(finish);
            put(undo, "action", S("uncook"));
            Request restored = save(1, undo, rev++, 200);
            eggs = get(get(restored.out, "stock"), "eggs");
            CHECK(num(eggs, "held") == 2 && num(eggs, "bought") == 10);
            save(0, clone_json(finish), rev++, 200);
        }
    }
    puts("PASS shopping without a plan, agreement, two meals, mixed stock, duplicate cooks and shared undo");
    Request lines = save(0,
                         OBJ(K("action", S("add-groceries")), K("kind", S("extras")),
                             K("message", S(" apples \n  \n\t\n oats"))),
                         rev++, 200);
    CHECK(len(get(lines.out, "extras")) == 2 && eq(str(at(get(lines.out, "extras"), 1), "text"), "oats"));
    Str date = date_at(ms(), 0);
    J *entry = OBJ(K("text", S("Wash towels")), K("due", S(date)), K("who", N(2)), K("repeat", S("weekly")));
    Request added =
        save(0, OBJ(K("action", S("add-task")), K("kind", S("tasks")), K("entry", entry)), rev++, 200);
    J *tick = OBJ(K("action", S("tick")), K("kind", S("tasks")),
                  K("id", S(str(at(get(added.out, "tasks"), 0), "id"))), K("index", N(0)),
                  K("expectedDue", S(date)));
    Request next_week = save(1, tick, rev++, 200);
    CHECK(eq(str(at(get(next_week.out, "tasks"), 0), "due"), date_at(ms(), 7)));
    save(0, clone_json(tick), rev, 409);
    puts("PASS weekly task rollover and rejection of a repeated tap from another profile");
}

static void pantry_rollover(void) {
    I rev = version(0, NULL);
    Str today = date_at(ms(), 0), key = fmt("%s/2", today), id = "menemen-5";
    J *meals = obj(),
      *initial = OBJ(K("meals", meals), K("stock", OBJ(K("eggs", OBJ(K("held", N(2)), K("bought", N(10)))))),
                     K("extras", arr()), K("tasks", arr()));
    for (int day = -10; day <= -9; day++)
        put(meals, fmt("%s/2", date_at(ms(), day)), OBJ(K("agreed", OBJ(K("id", S(id))))));
    CHECK(RUN("UPDATE household SET data=? WHERE id=1", TXT(json(initial))) == 1);
    Request reader = {.actor = 0, .now = ms()};
    J *eggs = get(get(snapshot(&reader), "stock"), "eggs");
    CHECK(num(get(eggs, "check"), "amount") == 10 && num(eggs, "bought") == 10);
    CHECK(!get(get(get(load_house(&rev), "stock"), "eggs"), "check"));
    Request order =
        save(0, OBJ(K("action", S("shop-dish")), K("id", S(id)), K("enabled", B(true))), rev++, 200);
    CHECK(num(get(get(get(order.out, "stock"), "eggs"), "check"), "amount") == 10 &&
          !get(get(order.out, "meals"), fmt("%s/2", date_at(ms(), -9))));
    J *used = OBJ(K("eggs", N(5))),
      *check = OBJ(K("action", S("check-stock")), K("day", S(today)), K("used", used));
    J *late = clone_json(check);
    put(late, "day", S(date_at(ms(), -1)));
    save(0, late, rev, 422);
    Request partial = save(0, clone_json(check), rev++, 200);
    eggs = get(get(partial.out, "stock"), "eggs");
    CHECK(!get(eggs, "check") && num(eggs, "held") == 0 && num(eggs, "bought") == 7);
    J *undo = OBJ(K("action", S("restore-stock")), K("batch", N(rev)));
    save(1, clone_json(undo), rev, 422);
    Request restored = save(0, undo, rev++, 200);
    eggs = get(get(restored.out, "stock"), "eggs");
    CHECK(num(get(eggs, "check"), "amount") == 10 && num(eggs, "held") == 2);
    put(used, "eggs", N(0));
    Request skip = save(1, check, rev++, 200);
    eggs = get(get(skip.out, "stock"), "eggs");
    CHECK(!get(eggs, "check") && num(eggs, "bought") == 10);
    J *again = OBJ(K("action", S("restore-stock")), K("batch", N(rev)));
    save(
        0,
        OBJ(K("action", S("use-stock")), K("day", S(today)), K("id", S(id)), K("used", OBJ(K("eggs", N(3))))),
        rev++, 200);
    save(1, again, rev, 422);
    puts("PASS late plans aggregate once, partial use, skipped meals, spontaneous cooking and partner-safe "
         "undo");
    J *proposal = OBJ(K("id", S(id)), K("time", S("19:30")), K("cook", N(2)));
    save(0, OBJ(K("action", S("propose")), K("key", S(key)), K("proposal", proposal)), rev++, 200);
    save(1, choice(key), rev++, 200);
    J *reopen = OBJ(K("action", S("reopen")), K("key", S(key)), K("batch", N(rev)));
    save(0, clone_json(reopen), rev, 422);
    Request reopened = save(1, clone_json(reopen), rev++, 200);
    J *m = get(get(reopened.out, "meals"), key);
    CHECK(!get(m, "agreed") && get(m, "pending") && num(get(reopened.out, "shoppingFor"), id) == rev);
    save(1, choice(key), rev++, 200);
    save(1, reopen, rev, 422);
    puts("PASS only the answering cook can undo the latest acceptance, restoring suggestion and shopping "
         "request");
}

static void move_dinner(void) {
    I rev = version(0, NULL);
    Str today = fmt("%s/2", date_at(ms(), 0)), next = fmt("%s/2", date_at(ms(), 1));
    J *move = OBJ(K("action", S("propose")), K("key", S(next)),
                  K("proposal", OBJ(K("id", S("menemen-5")), K("time", S("19:30")), K("cook", N(2)),
                                    K("from", S(today)))));
    Request before = save(0, clone_json(move), rev++, 200);
    CHECK(get(get(get(before.out, "meals"), today), "agreed") &&
          !get(get(get(before.out, "meals"), next), "agreed"));
    Request moved = save(1, choice(next), rev++, 200);
    CHECK(!get(get(get(moved.out, "meals"), today), "agreed") &&
          get(get(get(moved.out, "meals"), next), "agreed"));
    CHECK(yyjson_mut_equals(get(before.out, "stock"), get(moved.out, "stock")));
    Request back = save(1, OBJ(K("action", S("reopen")), K("batch", N(rev)), K("key", S(next))), rev, 200);
    rev++;
    CHECK(get(get(get(back.out, "meals"), today), "agreed") &&
          get(get(get(back.out, "meals"), next), "pending"));
    save(0, OBJ(K("action", S("cancel")), K("key", S(today))), rev++, 200);
    save(1, choice(next), rev, 422);
    puts("PASS postponed dinner stays put until agreement, undo restores both slots and a stale move is "
         "refused");
    J *add = OBJ(K("action", S("add-groceries")), K("kind", S("extras")), K("message", S("Milk")));
    Request one = save(0, clone_json(add), rev++, 200);
    save(1, OBJ(K("action", S("tick")), K("kind", S("extras")), K("index", N(0))), rev++, 200);
    Request two = save(1, add, rev++, 200);
    J *items = get(two.out, "extras");
    CHECK(len(items) == 1 && !yes(at(items, 0), "done") &&
          !eq(str(at(items, 0), "id"), str(at(get(one.out, "extras"), 0), "id")));
    puts("PASS repeated manual item reopens once with a new shopping identity");
}

static void overlapping_checks(void) {
    I rev = version(0, NULL);
    J *meals = obj(), *eggs = OBJ(K("held", N(0)), K("bought", N(10)));
    J *home = OBJ(K("meals", meals), K("stock", OBJ(K("eggs", eggs))), K("tasks", arr()), K("extras", arr()));
    Str today = date_at(ms(), 0), key = fmt("%s/2", today), yesterday = fmt("%s/2", date_at(ms(), -1));
    for (int day = -2; day < 0; day++) {
        J *meal = OBJ(K("id", S("menemen-5")), K("time", S("19:00")), K("cook", N(0)),
                      K("calendar", OBJ(K("sequence", N(rev + day)))));
        put(meals, fmt("%s/2", date_at(ms(), day)), OBJ(K("agreed", meal), K("chat", arr())));
    }
    J *offer = OBJ(K("id", S("menemen-5")), K("time", S("19:00")), K("by", N(0)), K("cook", N(0)),
                   K("from", OBJ(K("key", S(yesterday)), K("sequence", N(rev - 1)))));
    put(meals, key, OBJ(K("pending", offer), K("chat", arr())));
    CHECK(RUN("UPDATE household SET data=? WHERE id=1", TXT(json(home))) == 1);
    Request accepted = save(1, choice(key), rev++, 200);
    J *check = get(get(get(accepted.out, "stock"), "eggs"), "check");
    CHECK(num(check, "amount") == 5 && eq(str(check, "key"), fmt("%s/2", date_at(ms(), -2))));
    J *undo = OBJ(K("action", S("reopen")), K("batch", N(rev)), K("key", S(key)));
    save(0, OBJ(K("action", S("add-groceries")), K("kind", S("extras")), K("message", S("Coffee"))), rev++,
         200);
    Request restored = save(1, undo, rev++, 200);
    CHECK(num(get(get(get(restored.out, "stock"), "eggs"), "check"), "amount") == 10 &&
          len(get(restored.out, "extras")) == 1);
    // Confirm one dinner and skip the other in one write. Undo must
    // restore both questions, including the meal we did not cook.
    Request both = save(0,
                        OBJ(K("action", S("check-stock")), K("meal", S("dinners")), K("day", S(today)),
                            K("used", OBJ(K("eggs", N(5))))),
                        rev++, 200);
    eggs = get(get(both.out, "stock"), "eggs");
    CHECK(!get(eggs, "check") && num(eggs, "bought") == 5);
    J *undo_both = OBJ(K("action", S("restore-stock")), K("batch", N(rev)));
    Request again = save(0, undo_both, rev++, 200);
    eggs = get(get(again.out, "stock"), "eggs");
    CHECK(num(get(eggs, "check"), "amount") == 10 && num(eggs, "bought") == 10);
    // Two planned portions of five can actually use seven and five.
    // The automatic estimate alone cannot take the extra two.
    J *twelve = OBJ(K("action", S("stock")), K("id", S("eggs")),
                    K("stock", OBJ(K("held", N(0)), K("bought", N(12)))));
    save(0, twelve, rev++, 200);
    J *actual = OBJ(K("action", S("check-stock")), K("meal", S("dinners")), K("day", S(today)),
                    K("used", OBJ(K("eggs", N(12)))));
    save(0, clone_json(actual), rev, 422);
    put(actual, "extraUsed", OBJ(K("eggs", N(2))));
    Request ate = save(0, actual, rev++, 200);
    CHECK(num(get(get(ate.out, "stock"), "eggs"), "bought") == 0);
    Request reset = save(0, OBJ(K("action", S("restore-stock")), K("batch", N(rev))), rev, 200);
    rev++;
    eggs = get(get(reset.out, "stock"), "eggs");
    CHECK(num(eggs, "bought") == 12 && num(get(eggs, "check"), "amount") == 10);
    save(0,
         OBJ(K("action", S("stock")), K("id", S("eggs")),
             K("stock", OBJ(K("held", N(0)), K("bought", N(10))))),
         rev++, 200);
    Request skipped = save(0,
                           OBJ(K("action", S("check-stock")), K("meal", S(yesterday)), K("day", S(today)),
                               K("used", OBJ(K("eggs", N(0))))),
                           rev++, 200);
    eggs = get(get(skipped.out, "stock"), "eggs");
    CHECK(num(get(eggs, "check"), "amount") == 5 && num(eggs, "bought") == 10);
    J *count = OBJ(K("action", S("stock")), K("id", S("eggs")), K("day", S(today)), K("recount", B(true)),
                   K("stock", OBJ(K("held", N(0)), K("bought", N(5)))));
    Request counted = save(0, count, rev++, 200);
    eggs = get(get(counted.out, "stock"), "eggs");
    CHECK(!get(eggs, "check") && num(eggs, "bought") == 5);
    Request back = save(0, OBJ(K("action", S("restore-stock")), K("batch", N(rev))), rev, 200);
    eggs = get(get(back.out, "stock"), "eggs");
    CHECK(num(get(eggs, "check"), "amount") == 5 && num(eggs, "bought") == 10);
    // A pending inventory check can spend the old balance but never a
    // purchase made since. An older client may submit the combined amount.
    J *stored = load_house(&rev);
    eggs = get(get(stored, "stock"), "eggs");
    put(eggs, "bought", N(5));
    put(eggs, "check", OBJ(K("review", B(true)), K("amount", N(0))));
    put(stored, "shoppingFor", OBJ(K("menemen-5", N(rev))));
    CHECK(RUN("UPDATE household SET data=? WHERE id=1", TXT(json(stored))) == 1);
    Request added = save(0,
                         OBJ(K("action", S("stock")), K("id", S("eggs")),
                             K("stock", OBJ(K("held", N(0)), K("bought", N(10))))),
                         rev++, 200);
    CHECK(num(get(get(get(added.out, "stock"), "eggs"), "check"), "balance") == 5);
    J *usage = OBJ(K("eggs", N(10)));
    J *clear =
        OBJ(K("action", S("check-stock")), K("day", S(today)), K("meal", S("inventory")), K("used", usage));
    save(1, clone_json(clear), rev, 422);
    put(usage, "eggs", N(5));
    Request settled = save(1, clear, rev, 200);
    eggs = get(get(settled.out, "stock"), "eggs");
    CHECK(num(eggs, "bought") == 5 && !get(eggs, "check"));
    puts("PASS separate missed dinners, overnight move removes only its own share, undo survives partner "
         "shopping");
}
