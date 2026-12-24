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
