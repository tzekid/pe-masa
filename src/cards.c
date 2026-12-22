#include "domain.h"

// Household recipes share the same transaction and revision as a meal. A
// proposal refers to a particular edition, even on a phone with an old form.
static bool recipe_lines(J *rows, size_t count, size_t width) {
    if (!len(rows) || len(rows) > count)
        return false;
    FOREACH (rows, it, step, row)
        if (!text_ok(as_str(row), width))
            return false;
    return true;
}
static int edit_card(Request *r, J *h) {
    J *c = r->in, *book = get(h, "book");
    Str id = str(c, "id");
    if (!card_id(id))
        return 400;
    if (!book) {
        book = obj();
        put(h, "book", book);
    }
    J *old = get(book, id);
    if (!integer(get(c, "version"), 0, LLONG_MAX) || num(c, "version") != num(old, "version"))
        return 409;
    if (old) {
        MEMBERS (get(h, "meals"), it, k) {
            J *m = VAL(k);
            if (eq(str(get(m, "pending"), "id"), id) || eq(str(get(m, "agreed"), "id"), id) ||
                eq(str(get(m, "before"), "id"), id))
                return reject(r, "This recipe is in your plans. Save a copy or change the plan first.");
        }
    }
    if (eq(str(c, "action"), "card.remove")) {
        if (!old)
            return 409;
        del(book, id);
        RUN("DELETE FROM recipe_notes WHERE dish=?", TXT(id));
        RUN("DELETE FROM updates WHERE target IN (?,?)", TXT(fmt("recipe:%s", id)), TXT(fmt("dish:%s", id)));
        return 200;
    }
    Str name = trim(str(c, "name"));
    J *ingredients = get(c, "ingredients"), *steps = get(c, "steps");
    if (!old && yyjson_mut_obj_size(book) >= 48)
        return reject(r, "Your cookbook has 48 recipes. Remove one to add another.");
    if (!text_ok(name, 64) || strpbrk(name, "\r\n\t") || !integer(get(c, "minutes"), 1, 720))
        return 400;
    if (!recipe_lines(ingredients, 24, 120))
        return reject(r, "Use 1 to 24 ingredients, up to 120 characters per line.");
    if (!recipe_lines(steps, 24, 500))
        return reject(r, "Use 1 to 24 steps, up to 500 characters per line.");
    J *card = OBJ(K("name", S(name)), K("minutes", N(num(c, "minutes"))), K("version", N(r->rev)),
                  K("ingredients", clone_json(ingredients)), K("steps", clone_json(steps)));
    if (strlen(json(card)) > 6000)
        return reject(r, "Shorten the recipe a little and try again.");
    put(book, id, card);
    event(r, "card", fmt("dish:%s", id), fmt("%s %s a recipe", people[r->actor], old ? "updated" : "added"),
          name);
    return 200;
}
