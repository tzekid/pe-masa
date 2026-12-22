#include "domain.h"

// The household shares published dishes. Source notes, scans, failed attempts
// and questions are private, including when both people use the same device.
static atomic_bool recipe_enabled;
static void wake_recipes(void);
static bool one_line(Str s, size_t max) {
    return text_ok(s, max) && !strpbrk(s, "\r\n\t");
}
static bool kitchen_food(Str id) {
    return IS(id, "eggs", "rice", "feta", "oil", "tomatoes", "lemon", "peppers", "onion", "parsley", "gouda",
              "paprika", "tomato_paste", "beef", "pork", "chili", "tuna", "beans", "sausages", "lavash",
              "sunflower", "sumac", "spaghetti", "parmesan");
}
// Reconstruct from allowed fields. Never give model output or a client control
// of URLs, markup, household IDs, attribution, or computed stock.
static J *review_recipe(J *data, bool generated) {
    Str name = trim(str(data, "name")), cue = trim(str(data, "cue"));
    Str question = generated ? trim(str(data, "question")) : "", match = generated ? str(data, "match") : "";
    J *parts = arr(), *method = arr(), *options = arr(), *needs = obj(), *lines = arr(), *directions = arr();
    if (!one_line(name, 64) || runes(cue) > 240 || runes(question) > 180 ||
        !integer(get(data, "minutes"), 1, 720) || !integer(get(data, "servings"), 1, 24) ||
        !yyjson_mut_is_arr(get(data, "parts")) || !yyjson_mut_is_arr(get(data, "method")) ||
        len(get(data, "parts")) > 24 || len(get(data, "method")) > 24)
        return NULL;
    if (*question) {
        if (len(get(data, "options")) < 2)
            return NULL;
        FOREACH (get(data, "options"), it, tmp, op) {
            if (len(options) == 3 || !one_line(as_str(op), 64))
                return NULL;
            push(options, S(as_str(op)));
        }
    }
    FOREACH (get(data, "parts"), it, tmp, p) {
        Str item = trim(str(p, "item")), unit = trim(str(p, "unit")), food = str(p, "food");
        if (!one_line(item, 80) || runes(unit) > 16 || strpbrk(unit, "\r\n\t") ||
            !yyjson_mut_is_num(get(p, "amount")))
            return NULL;
        double amount = yyjson_mut_get_num(get(p, "amount"));
        if (!isfinite(amount) || amount < 0 || amount > 9999)
            return NULL;
        if (!kitchen_food(food) && !eq(food, "water"))
            food = "";
        // Count whole eggs and lemons, weigh everything else. A tablespoon
        // is not a gram. Keep unsupported measures as editable list lines.
        Str expected = IS(food, "eggs", "lemon") ? "piece" : "g";
        if (kitchen_food(food) && eq(unit, expected) && amount > 0 && amount == (I)amount &&
            num(needs, food) + (I)amount <= 4500)
            put(needs, food, N(num(needs, food) + (I)amount));
        else if (!eq(food, "water"))
            food = "";
        Str line = amount > 0 ? fmt("%.6g %s%s%s", amount, eq(unit, "piece") ? "" : unit,
                                    *unit && !eq(unit, "piece") ? " " : "", item)
                              : item;
        push(lines, S(line));
        push(parts, OBJ(K("item", S(item)), K("amount", clone_json(get(p, "amount"))), K("unit", S(unit)),
                        K("food", S(food)), K("guess", B(yes(p, "guess")))));
    }
    FOREACH (get(data, "method"), it, tmp, m) {
        Str title = trim(str(m, "title")), body = trim(str(m, "body"));
        if (!one_line(title, 64) || !text_ok(body, 430) || !integer(get(m, "minutes"), 0, 720))
            return NULL;
        I min = num(m, "minutes");
        push(method, OBJ(K("title", S(title)), K("body", S(body)), K("minutes", N(min))));
        push(directions, S(min ? fmt("%lld min: %s", min, body) : body));
    }
    if (!*question && (!len(method) || !len(parts)))
        return NULL;
    J *out = OBJ(K("name", S(name)), K("minutes", N(num(data, "minutes"))),
                 K("servings", N(num(data, "servings"))), K("cue", S(cue)), K("parts", parts),
                 K("method", method), K("needs", needs), K("ingredients", lines), K("steps", directions),
                 K("question", *question ? S(question) : NULL), K("options", *question ? options : NULL),
                 K("match", *match && get(recipes, match) ? S(match) : NULL));
    return strlen(json(out)) <= 24576 ? out : NULL;
}
static Bytes recipe_jpeg(Str encoded, size_t limit) {
    size_t n = strlen(encoded);
    if (n < 16 || n % 4 || n > 4 * ((limit + 2) / 3))
        return (Bytes){0};
    size_t padding = (encoded[n - 1] == '=') + (encoded[n - 2] == '=');
    if (strspn(encoded, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/") != n - padding)
        return (Bytes){0};
    Byte *decoded = (Byte *)buf(n);
    int got = EVP_DecodeBlock(decoded, (const Byte *)encoded, (int)n);
    if (got < 6)
        return (Bytes){0};
    got -= (encoded[n - 1] == '=') + (encoded[n - 2] == '=');
    if ((size_t)got > limit || memcmp(decoded, "\xff\xd8\xff", 3) || decoded[got - 2] != 255 ||
        decoded[got - 1] != 217)
        return (Bytes){0};
    // Both the phone and the image service produce baseline or progressive
    // JPEG. Bound decoded dimensions as well as the compressed upload size.
    for (size_t pos = 2; pos + 9 < (size_t)got;) {
        if (decoded[pos++] != 255)
            break;
        if (decoded[pos] == 255)
            continue;
        int marker = decoded[pos++];
        size_t segment = decoded[pos] * 256u + decoded[pos + 1];
        if (segment < 2 || pos + segment > (size_t)got || marker == 0xda)
            break;
        if (marker == 0xc0 || marker == 0xc2) {
            int height = decoded[pos + 3] * 256 + decoded[pos + 4],
                width = decoded[pos + 5] * 256 + decoded[pos + 6];
            if (segment < 11 || !height || !width || height > 2048 || width > 2048)
                break;
            return (Bytes){decoded, (size_t)got};
        }
        pos += segment;
    }
    return (Bytes){0};
}
static J *private_drafts(int actor) {
    J *items = arr();
    QUERY(q,
          "SELECT id,version,state,source,dish,problem,updated FROM recipe_drafts WHERE actor=? ORDER BY "
          "updated DESC",
          INT(actor));
    while (next(q))
        push(items, OBJ(K("id", S(cs(q, 0))), K("version", N(ci(q, 1))), K("state", S(cs(q, 2))),
                        K("source", S(cs(q, 3))), K("dish", cj(q, 4)), K("problem", S(cs(q, 5))),
                        K("updated", N(ci(q, 6)))));
    return items;
}
static int draft_request(Request *r, bool post) {
    J *in = r->in;
    Str selected = NULL;
    if (post) {
        if (!integer(get(in, "actor"), r->actor, r->actor))
            return 400;
        Str action = str(in, "action"), source = trim(str(in, "text")), id = str(in, "id"),
            scan = str(in, "scan");
        bool create = eq(action, "new"), edit = eq(action, "edit"), remove = eq(action, "discard");
        if (!create && !remove && !edit && !eq(action, "revise"))
            return 400;
        if (!edit && !remove && !recipe_enabled)
            return reject(r, "Recipe help is unavailable. You can still write it by hand.");
        if (!exec_sql("BEGIN IMMEDIATE"))
            return 500;
        if (create) {
            if ((!*source && !*scan) || runes(source) > 5000 || (*scan && !recipe_jpeg(scan, 300000).len))
                return reject(r, "Add a shorter note or a smaller, clearer photo.");
            id = copy_n(digest(token()), 32);
            if (RUN("INSERT INTO recipe_drafts(id,actor,version,state,source,scan,dish,updated) "
                    "SELECT ?2,?1,1,'queued',?3,?4, '{}',?5 WHERE (SELECT count(*) FROM recipe_drafts WHERE "
                    "actor=?1)<8",
                    INT(r->actor), TXT(id), TXT(source), TXT(scan), INT(r->now)) != 1)
                return reject(r, "You have eight drafts. Save or discard one first.");
        } else {
            if (!id_ok(id) || !integer(get(in, "version"), 1, LLONG_MAX))
                return 400;
            I version = num(in, "version");
            Str state, previous, stored;
            {
                QUERY(q, "SELECT state,source,dish FROM recipe_drafts WHERE id=? AND actor=? AND version=?",
                      TXT(id), INT(r->actor), INT(version));
                if (!next(q))
                    return 409;
                state = cs(q, 0);
                previous = cs(q, 1);
                stored = cs(q, 2);
            }
            if (remove)
                RUN("DELETE FROM recipe_drafts WHERE id=?", TXT(id));
            else if (eq(state, "queued") || eq(state, "running"))
                return 409;
            else if (edit) {
                J *dish = review_recipe(get(in, "dish"), false);
                if (!dish || !eq(state, "ready"))
                    return reject(r, "Check the name, quantities, steps and cooking time.");
                RUN("UPDATE recipe_drafts SET dish=?,version=version+1,updated=?,problem='' WHERE id=?",
                    TXT(json(dish)), INT(r->now), TXT(id));
            } else {
                if (!*source && !eq(state, "failed"))
                    return reject(r, "Add the change you want to make.");
                Str question = str(parse(stored), "question");
                Str note = *source ? fmt("%s\n%s%s%sCorrection: %s", previous, *question ? "Question: " : "",
                                         question, *question ? "\n" : "", source)
                                   : previous;
                if (runes(note) > 7500)
                    return reject(r, "This draft is long. Try a shorter note.");
                RUN("UPDATE recipe_drafts SET source=?,state='queued',version=version+1,updated=?,problem='' "
                    "WHERE id=?",
                    TXT(note), INT(r->now), TXT(id));
            }
        }
        selected = id;
        if (!commit_db())
            return 500;
        if (!edit && !remove)
            wake_recipes();
    }
    r->out = OBJ(K("actor", N(r->actor)), K("drafts", private_drafts(r->actor)),
                 K("selected", selected ? S(selected) : NULL));
    return 200;
}
// Publication runs inside the existing household transaction and is single-use.
static J *publish_draft(Request *r, Str id) {
    Str draft = str(r->in, "draft");
    if (!id_ok(draft) || !eq(id, fmt("card-%s", draft)))
        return NULL;
    J *dish;
    {
        QUERY(q, "SELECT dish FROM recipe_drafts WHERE id=? AND actor=? AND version=? AND state='ready'",
              TXT(draft), INT(r->actor), INT(num(r->in, "edition")));
        if (!next(q))
            return NULL;
        dish = cj(q, 0);
    }
    del(dish, "match");
    put(dish, "version", N(r->rev));
    if (RUN("DELETE FROM recipe_drafts WHERE id=? AND actor=?", TXT(draft), INT(r->actor)) != 1)
        return NULL;
    return dish;
}
static void queue_cover(J *dish, Str id) {
    Str tag = token();
    RUN("INSERT OR REPLACE INTO recipe_covers VALUES(?,?,'queued',NULL)", TXT(id), TXT(tag));
    put(dish, "cover", S("painting"));
    put(dish, "tag", S(tag));
}
static bool save_plate(J *dish, Str id, Str encoded) {
    Bytes photo = recipe_jpeg(encoded, 300000);
    if (!photo.len)
        return false;
    Str tag = token();
    if (RUN("INSERT OR REPLACE INTO recipe_covers VALUES(?,?,'photo',?)", TXT(id), TXT(tag),
            BIN(photo.data, photo.len)) != 1)
        return false;
    put(dish, "cover", S("photo"));
    put(dish, "tag", S(tag));
    return true;
}
// Covers have a separate edition. Replacing a picture never edits an agreed meal.
static int change_cover(Request *r) {
    Str id = str(r->in, "id"), image = str(r->in, "photo"), action = str(r->in, "action");
    if (!integer(get(r->in, "actor"), r->actor, r->actor) || !card_id(id))
        return 400;
    if (!exec_sql("BEGIN IMMEDIATE"))
        return 500;
    I prev;
    J *h = load_house(&prev), *dish = get(get(h, "book"), id);
    if (!dish || !integer(get(r->in, "version"), num(dish, "version"), num(dish, "version")) ||
        !eq(str(r->in, "tag"), str(dish, "tag")))
        return 409;
    if (eq(action, "photo")) {
        if (!save_plate(dish, id, image))
            return reject(r, "Choose a smaller photo.");
    } else if (eq(action, "generate") && recipe_enabled &&
               !IS(str(dish, "cover"), "painting", "photo", "generated"))
        queue_cover(dish, id);
    else if (eq(action, "remove")) {
        RUN("DELETE FROM recipe_covers WHERE id=?", TXT(id));
        del(dish, "tag");
        del(dish, "cover");
    } else
        return 400;
    RUN("UPDATE household SET data=?,revision=revision+1 WHERE id=1", TXT(json(h)));
    r->out = snapshot(r);
    if (!commit_db())
        return 500;
    r->changed = true;
    if (eq(action, "generate"))
        wake_recipes();
    return 200;
}
static int read_cover(Str id, Str tag, Bytes *data, Str *mime) {
    if (!card_id(id) || strlen(tag) != 43)
        return 404;
    QUERY(q, "SELECT photo FROM recipe_covers WHERE id=? AND tag=? AND photo IS NOT NULL", TXT(id), TXT(tag));
    if (!next(q))
        return 404;
    *data = cb(q, 0);
    *mime = "image/jpeg";
    return 200;
}
