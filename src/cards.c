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
    if (get(get(h, "shoppingFor"), id) && !eq(str(c, "action"), "card.remove"))
        return reject(r, "Remove this dish from Groceries before changing its ingredients.");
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
        if (get(h, "favourites"))
            del(get(h, "favourites"), id);
        if (get(h, "shoppingFor"))
            del(get(h, "shoppingFor"), id);
        J *recent = arr();
        FOREACH (get(h, "recent"), it, tmp, dish)
            if (!eq(as_str(dish), id))
                push(recent, clone_json(dish));
        put(h, "recent", recent);
        del(book, id);
        RUN("DELETE FROM recipe_covers WHERE id=?", TXT(id));
        RUN("DELETE FROM recipe_notes WHERE dish=?", TXT(id));
        RUN("DELETE FROM updates WHERE target IN (?,?)", TXT(fmt("recipe:%s", id)), TXT(fmt("dish:%s", id)));
        return 200;
    }
    Str name = trim(str(c, "name"));
    J *ingredients = get(c, "ingredients"), *steps = get(c, "steps");
    if (!old && yyjson_mut_obj_size(book) >= 48)
        return reject(r, "Your cookbook has 48 recipes. Remove one to add another.");
    if (get(c, "draft")) {
        if (old)
            return 409;
        J *draft = publish_draft(r, id);
        if (!draft)
            return reject(r, "This draft changed. Reopen it from Recipes.");
        if (get(c, "photo")) {
            if (!save_plate(draft, id, str(c, "photo")))
                return reject(r, "Choose a smaller photo.");
        } else if (recipe_enabled && yes(c, "illustrate"))
            queue_cover(draft, id);
        put(book, id, draft);
        event(r, "card", fmt("dish:%s", id), fmt("%s added a recipe", people[r->actor]), str(draft, "name"));
        return 200;
    }
    if (get(old, "parts") && !get(c, "dish"))
        return reject(r, "Reopen this recipe to edit its quantities.");
    if (get(c, "dish")) {
        J *dish = review_recipe(get(c, "dish"), false);
        if (!dish)
            return reject(r, "Check the name, quantities, steps and cooking time.");
        put(dish, "version", N(r->rev));
        if (old && IS(str(old, "cover"), "generated", "photo")) {
            put(dish, "cover", clone_json(get(old, "cover")));
            put(dish, "tag", clone_json(get(old, "tag")));
        } else if (old)
            RUN("DELETE FROM recipe_covers WHERE id=?", TXT(id));
        put(book, id, dish);
        event(r, "card", fmt("dish:%s", id),
              fmt("%s %s a recipe", people[r->actor], old ? "updated" : "added"), str(dish, "name"));
        return 200;
    }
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
    if (old && IS(str(old, "cover"), "photo", "generated")) {
        put(card, "cover", clone_json(get(old, "cover")));
        put(card, "tag", clone_json(get(old, "tag")));
    } else if (old)
        RUN("DELETE FROM recipe_covers WHERE id=?", TXT(id));
    put(book, id, card);
    event(r, "card", fmt("dish:%s", id), fmt("%s %s a recipe", people[r->actor], old ? "updated" : "added"),
          name);
    return 200;
}
