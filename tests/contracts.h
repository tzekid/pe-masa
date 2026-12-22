// Direct integration checks run on the same throwaway store after the phones exit.
static Request save(int actor, J *fields, I revision, int expected) {
    put(fields, "actor", N(actor));
    put(fields, "revision", N(revision));
    Request r = {.actor = actor, .now = ms(), .in = fields};
    int status = change(&r);
    rollback_db();
    CHECK(status == expected && !mem.bad);
    return r;
}
static Request propose(int cook, Str key, Str time, I revision, int expected) {
    J *meal = OBJ(K("id", S("pork")), K("time", S(time)), K("cook", N(cook)));
    return save(0, OBJ(K("action", S("propose")), K("key", S(key)), K("proposal", meal)), revision, expected);
}
static J *choice(Str key) {
    return OBJ(K("action", S("accept")), K("key", S(key)));
}
static void approvals_and_calendar(void) {
    Str key = fmt("%s/2", date_at(ms(), 3));
    I rev = version(0, NULL);
    propose(0, key, "19:00", rev++, 200);
    save(0, choice(key), rev, 400);
    save(1, choice(key), rev++, 200);
    Request settings = {.actor = 0, .now = ms(), .in = OBJ(K("action", S("enable")), K("actor", N(0)))};
    CHECK(calendar_settings(&settings) == 200);
    Str path = str(settings.out, "link") + strlen(site_origin) + strlen("/calendar/"),
        gen = str(settings.out, "generation");
    CHECK(!get(calendar_status(0), "link"));
    Str original = "", next_feed = "";
    CHECK(calendar_feed(&settings, path, true, "", &original) == 200);
    CHECK(strstr(original, "Dinner · Pork steaks") && strstr(original, "Mara cooks.") &&
          !strstr(original, "Cake?"));
    CHECK(calendar_feed(&settings, path, false, fmt("W/%s", settings.etag), &next_feed) == 304);
    propose(0, key, "20:00", rev++, 200);
    propose(1, key, "21:00", rev++, 200);
    Request stale = save(1, choice(key), rev - 1, 409);
    J *slot = get(get(stale.out, "meals"), key);
    CHECK(eq(str(get(slot, "agreed"), "time"), "19:00") && eq(str(get(slot, "pending"), "time"), "21:00"));
    CHECK(calendar_feed(&settings, path, false, "", &next_feed) == 200 && eq(original, next_feed));
    save(1, choice(key), rev++, 200);
    CHECK(calendar_feed(&settings, path, false, "", &next_feed) == 200 && !eq(original, next_feed));
    CHECK(strstr(next_feed, "Luca cooks.") && strstr(next_feed, fmt("SEQUENCE:%lld", rev)));
    save(0, OBJ(K("action", S("cancel")), K("key", S(key))), rev++, 200);
    CHECK(calendar_feed(&settings, path, false, "", &next_feed) == 200 &&
          !strstr(next_feed, "Dinner · Pork steaks"));
    settings.in = OBJ(K("action", S("replace")), K("actor", N(0)), K("generation", S(gen)));
    CHECK(calendar_settings(&settings) == 200);
    CHECK(calendar_feed(&settings, path, false, "", &next_feed) == 404);
    rollback_db();
    CHECK(calendar_settings(&settings) == 422);
    rollback_db();
    CHECK(civil("2026-03-29", "02:30") == -1 && civil("2026-10-25", "02:30") == -1);
    CHECK(eq(utc(civil("2026-07-14", "12:00")), "20260714T100000Z"));
    CHECK(eq(escape_ical("Öz, Café;\r\nA\\B"), "Öz\\, Café\\;\\nA\\\\B"));
    Buffer lines CLEAN(drop_buffer) = {0};
    ical(&lines, "Luca and Mara · Tuesday evening at the café in Frankfurt with a very long UTF-8 name");
    CHECK(strstr(lines.p, "\r\n ") && strlen(lines.p) > 75);
    puts("PASS stale approval, stable agreement, reschedule, cancellation, subscription rotation, clock "
         "changes, iCalendar escaping");
}
static void rules(void) {
    I rev = version(1, NULL);
    save(
        1,
        OBJ(K("action", S("add-groceries")), K("kind", S("extras")), K("message", S(fmt("Rice\n%0130d", 1)))),
        rev, 422);
    CHECK(version(1, NULL) == rev);
    save(0,
         OBJ(K("action", S("stock")), K("id", S("eggs")),
             K("stock", OBJ(K("held", N(-1)), K("bought", N(1))))),
         rev, 400);
    Str repeated = "{\"id\":1,\"id\":2}";
    CHECK(!parse_n(repeated, strlen(repeated), true));
    Str embedded = "{\"a\":\"b\\u0000c\"}";
    CHECK(!parse_n(embedded, strlen(embedded), true));
    CHECK(!map_link("https://maps.apple.com:9900/", NULL) &&
          !map_link("https://maps.apple.com@other.invalid/", NULL));
    CHECK(map_link("https://maps.google.com/?q=test", NULL));
    Str short_url = NULL;
    CHECK(map_link("https://maps.app.goo.gl/abcDEF?data=omitted", &short_url) &&
          eq(short_url, "https://maps.app.goo.gl/abcDEF"));
    CHECK(!map_link("https://maps.app.goo.gl/abcDEF/other", NULL));
    CHECK(!push_origin("https://elsewhere.invalid/secret"));
    J *hits =
        filter_hits(parse("{\"features\":[{\"geometry\":{\"coordinates\":[8,50]},\"properties\":{\"name\":"
                          "\"Cafe\",\"city\":\"Frankfurt\"}},{\"geometry\":{\"coordinates\":[10,95]}}]}"));
    CHECK(len(hits) == 1 && eq(str(at(hits, 0), "address"), "Frankfurt"));
    J *good = parse("[{\"input\":0,\"choices\":[\"tomatoes\"],\"search\":\"Tomaten\"}]");
    CHECK(valid_matches(good, 1));
    push(get(at(good, 0), "choices"), S("unknown"));
    CHECK(!valid_matches(good, 1));
    Request partner = {.actor = 1, .in = obj()};
    CHECK(handoff(&partner) == 403);
    Str id = copy_n(digest("example"), 32);
    Request added = save(0,
                         OBJ(K("action", S("place.add")), K("id", S(id)),
                             K("place", OBJ(K("name", S("The   garden")), K("category", S("outdoors"))))),
                         rev++, 200);
    CHECK(eq(str(at(get(get(added.out, "placeData"), "items"), 0), "name"), "The garden"));
    J *draft = OBJ(K("action", S("outing.propose")), K("id", S(copy_n(digest("trip"), 32))), K("spot", S(id)),
                   K("placeVersion", N(rev)), K("date", S(date_at(ms(), 2))), K("time", S("15:00")));
    save(1, draft, rev++, 200);
    J *copy = clone_json(draft);
    put(copy, "id", S(copy_n(digest("another"), 32)));
    save(0, copy, rev, 422);
    save(1, OBJ(K("action", S("place.archive")), K("id", S(id)), K("placeVersion", N(rev - 1))), rev, 200);
    rev++;
    save(0, OBJ(K("action", S("place.delete")), K("id", S(id)), K("placeVersion", N(rev))), rev, 422);
    CHECK(version(0, NULL) == rev);
    puts("PASS atomic list rejection, maps, provider restrictions, active venue protection, duplicate outing "
         "and catalogue allowlist");
}
static Byte private_keys[2][32], auth_keys[2][16];
static int sends, recipient, answer;
static int receiver(Str endpoint, Str auth, Str topic, Bytes data) {
    CHECK(eq(endpoint, fmt("https://web.push.apple.com/disposable-%d", recipient)));
    CHECK(prefix(auth, "Authorization: vapid t=") && strstr(auth, vapid_public));
    Byte message[4096];
    size_t n = sizeof message;
    CHECK(ece_webpush_aes128gcm_decrypt(private_keys[recipient], 32, auth_keys[recipient], 16, data.data,
                                        data.len, message, &n) == ECE_OK);
    J *u = parse_n((Str)message, n, true);
    CHECK(u && eq(str(u, "target"), topic) && !strstr(str(u, "body"), "private") &&
          eq(str(u, "title"), "pe masă"));
    J *notice = get(u, "notification");
    CHECK(num(u, "web_push") == 8030 && eq(str(notice, "body"), str(u, "body")));
    CHECK(eq(str(notice, "navigate"), fmt("%s/#open=%s&rev=%lld", site_origin, topic, num(u, "rev"))));
    CHECK(eq(str(get(notice, "data"), "target"), topic));
    if (prefix(topic, "timer:"))
        CHECK(!get(notice, "app_badge") && !get(u, "count") && strstr(str(u, "body"), "Time’s up"));
    else
        CHECK(eq(str(notice, "app_badge"), fmt("%lld", num(u, "count"))));
    sends++;
    return answer;
}
static void queue_suite(void) {
    for (int i = 0; i < 2; i++) {
        Byte pub[65];
        CHECK(ece_webpush_generate_keys(private_keys[i], 32, pub, 65, auth_keys[i], 16) == ECE_OK);
        Str sid = digest(token());
        CHECK(RUN("INSERT INTO sessions VALUES(?,?,?)", TXT(sid), INT(i), INT(ms() + 60000)) == 1);
        J *keys = OBJ(K("p256dh", S(b64(pub, 65))), K("auth", S(b64(auth_keys[i], 16))));
        J *sub = OBJ(K("keys", keys), K("endpoint", S(fmt("https://web.push.apple.com/disposable-%d", i))));
        Request r = {.actor = i,
                     .sid = sid,
                     .now = ms(),
                     .in = OBJ(K("actor", N(i)), K("action", S("on")), K("subscription", sub))};
        CHECK(alerts(&r, true) == 200 && yes(r.out, "enabled") && !yes(r.out, "elsewhere"));
        CHECK(num(r.out, "actor") == i && yes(r.out, "partner") == (i == 1));
        Request other = {.actor = i, .sid = digest(token()), .now = r.now};
        CHECK(alerts(&other, false) == 200 && !yes(other.out, "enabled") && yes(other.out, "elsewhere"));
        other.now += 120000;
        CHECK(alerts(&other, false) == 200 && !yes(other.out, "elsewhere") && !yes(other.out, "partner"));
    }
    I rev = version(0, NULL);
    J *note = OBJ(K("action", S("recipe.reply")), K("id", S("menemen-6")), K("message", S("private note")));
    save(0, note, rev++, 200);
    recipient = 1;
    answer = 503;
    CHECK(deliver_one(receiver) == 0 && sends == 1 && deliver_one(receiver) > 0);
    // Reopen the store with a pending retry. No network receiver is involved.
    close_db(db);
    db = NULL;
    CHECK(connect_db());
    CHECK(RUN("UPDATE push_queue SET due=0") == 1);
    answer = 201;
    CHECK(deliver_one(receiver) == 0 && sends == 2);
    save(1, clone_json(note), rev++, 200);
    recipient = 0;
    CHECK(deliver_one(receiver) == 0 && sends == 3);
    save(0,
         OBJ(K("action", S("add-task")), K("kind", S("tasks")),
             K("entry", OBJ(K("who", N(2)), K("text", S("private task"))))),
         rev++, 200);
    recipient = 1;
    answer = 410;
    CHECK(deliver_one(receiver) == 0 && sends == 4);
    QUERY(q, "SELECT actor FROM devices");
    CHECK(next(q) && ci(q, 0) == 0 && !next(q));
    CHECK(deliver_one(receiver) == -1);
    puts("PASS recipient-only Web Push round trip, private previews, durable retry on restart, expired "
         "subscription removal");
    {
        QUERY(d, "SELECT session,endpoint FROM devices WHERE actor=0");
        CHECK(next(d));
        Request t = {.actor = 0, .sid = cs(d, 0), .now = ms()};
        J *alarm = OBJ(K("actor", N(0)), K("device", S(digest(cs(d, 1)))),
                       K("timer", S("10ade00010ade00010ade00010ade000")), K("delay", N(5000)));
        t.in = alarm;
        CHECK(!next(d));
        CHECK(cooking_alert(&t) == 204 && deliver_one(receiver) == t.now + 5000 && sends == 4);
        put(alarm, "delay", N(0));
        CHECK(cooking_alert(&t) == 204 && deliver_one(receiver) == -1);
        put(alarm, "delay", N(15));
        t.now -= 100;
        CHECK(cooking_alert(&t) == 204);
        recipient = 0;
        answer = 201;
        CHECK(deliver_one(receiver) == 0 && sends == 5 && deliver_one(receiver) == -1);
        t.now -= 45000;
        CHECK(cooking_alert(&t) == 204 && deliver_one(receiver) == 0 && sends == 5);
        put(alarm, "device", S("other"));
        CHECK(cooking_alert(&t) == 409);
        rollback_db();
    }
    puts("PASS cook-only timer push, cancellation, deadline, stale suppression and device mismatch");
}

// Use sacrificial profiles only. Rotating a key must never disturb the other account.
static void recovery_suite(void) {
    CHECK(!revoke_access("2", true));
    Request lookup = {.now = ms(), .in = obj()};
    for (int i = 0; i < 16; i++)
        CHECK(auth_begin(&lookup, "192.0.2.4") == 200);
    CHECK(auth_begin(&lookup, "192.0.2.4") == 429);
    CHECK(auth_begin(&lookup, "192.0.2.5") == 200);
    I before = version(1, NULL);
    CHECK(invite("0") == 1);
    CHECK(revoke_access("1", false));
    {
        QUERY(q, "SELECT count(*) FROM members WHERE passkey IS NOT NULL");
        CHECK(next(q) && ci(q, 0) == 2);
    }
    CHECK(revoke_access("0", true));
    {
        QUERY(q, "SELECT (SELECT count(*) FROM sessions WHERE actor=0), (SELECT count(*) FROM devices WHERE "
                 "actor=0), (SELECT count(*) FROM bindings WHERE actor=0),(SELECT count(*) FROM calendars "
                 "WHERE actor=0),(SELECT count(*) FROM members WHERE actor=1 AND passkey IS NOT NULL)");
        CHECK(next(q) && !ci(q, 0) && !ci(q, 1) && !ci(q, 2) && !ci(q, 3) && ci(q, 4) == 1);
    }
    CHECK(version(1, NULL) == before);
    puts("PASS isolated sign-out and lost passkey recovery preserve the household and the other credential");
}
static void updated_contracts(void) {
    I rev = 0;
    J *h = load_house(&rev);
    CHECK(yyjson_mut_obj_size(get(h, "book")) == 1);
    MEMBERS (get(h, "book"), it, k) {
        Str id = as_str(k);
        J *rec = VAL(k);
        save(0, OBJ(K("action", S("card.remove")), K("id", S(id)), K("version", N(num(rec, "version")))), rev,
             422);
        save(1, OBJ(K("action", S("card.save")), K("id", S(id)), K("version", N(0))), rev, 409);
        CHECK(version(1, NULL) == rev);
        Request note = save(
            1, OBJ(K("action", S("recipe.reply")), K("id", S(id)), K("message", S("Zest the lemon first."))),
            rev++, 200);
        CHECK(read_notes(&note, id, "") == 200 && len(note.out) == 1);
    }
    Request settings = {.actor = 0, .now = ms(), .in = OBJ(K("action", S("enable")), K("actor", N(0)))};
    // Activate a fresh calendar for this profile in the disposable database.
    RUN("DELETE FROM calendars WHERE actor=0");
    CHECK(calendar_settings(&settings) == 200);
    Str path = str(settings.out, "link") + strlen(site_origin) + strlen("/calendar/"), feed = "";
    CHECK(calendar_feed(&settings, path, false, "", &feed) == 200 && strstr(feed, "Lemon spaghetti") &&
          strstr(feed, "Cook together."));
    CHECK(matches_tag("\"one\", W/\"two\"", "\"two\"") && !matches_tag("\"else\"", "W/\"two\""));
    CHECK(!hostname_ok("example.test/path") && !hostname_ok("https://example.test") && !label_ok("a<b"));
    CHECK(!*camera && !rewe && !shopping_browser && !yes(display_settings(0), "matching"));
    CHECK(setenv("BASKET_CLI", "/nonexistent", 1) == 0);
    rewe = true;
    Request list = {.actor = 0, .in = obj()};
    CHECK(basket(&list, false) == 200 && eq(str(list.out, "status"), "idle") && !basket_started);
    CHECK(basket(&list, true) == 409 && !basket_started);
    list.actor = 1;
    CHECK(basket(&list, true) == 403);
    unsetenv("BASKET_CLI");
    rewe = false;
    puts("PASS locked plans, stale recipe write, shared recipe notes, co-cook calendar and explicit product "
         "matching");
}
