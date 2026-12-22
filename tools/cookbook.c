// Optional maintenance tool. The serving binary has no HTML parser dependency.
#include "base.h"
#include <libxml/HTMLparser.h>
#include <libxml/xpath.h>
#include <libxml/xpathInternals.h>

static void free_doc(htmlDocPtr *p) {
    if (*p)
        xmlFreeDoc(*p);
}
static void free_context(xmlXPathContextPtr *p) {
    if (*p)
        xmlXPathFreeContext(*p);
}
static void free_result(xmlXPathObjectPtr *p) {
    if (*p)
        xmlXPathFreeObject(*p);
}
static xmlXPathObjectPtr query(xmlXPathContextPtr ctx, xmlNodePtr node, Str path) {
    ctx->node = node;
    return xmlXPathEvalExpression((const xmlChar *)path, ctx);
}
static Str value(xmlXPathContextPtr ctx, xmlNodePtr n, Str path) {
    xmlXPathObjectPtr v CLEAN(free_result) = query(ctx, n, path);
    if (!v || v->type != XPATH_STRING)
        return "";
    return trim(copy_n(v->stringval, xmlStrlen(v->stringval)));
}
static bool extract(Str dir, Str id, J *ingredients, J *steps) {
    if (strspn(id, "abcdefghijklmnopqrstuvwxyz0123456789-") != strlen(id))
        return false;
    Str file = fmt("%s/%s.html", dir, id);
    htmlDocPtr doc CLEAN(free_doc) =
        htmlReadFile(file, "UTF-8", HTML_PARSE_NONET | HTML_PARSE_NOERROR | HTML_PARSE_NOWARNING);
    if (!doc)
        return false;
    xmlXPathContextPtr ctx CLEAN(free_context) = xmlXPathNewContext(doc);
    if (!ctx)
        return false;
    xmlNodePtr root = xmlDocGetRootElement(doc);
    xmlXPathObjectPtr rows CLEAN(free_result) = query(ctx, root, "//section[@class='ingredients']//li");
    xmlXPathObjectPtr method CLEAN(free_result) = query(ctx, root, "//*[@id='method']/ol/li");
    if (!rows || !method || !rows->nodesetval || !method->nodesetval)
        return false;
    for (int i = 0; i < rows->nodesetval->nodeNr; i++) {
        xmlNodePtr row = rows->nodesetval->nodeTab[i];
        Str name = value(ctx, row, "string(label/span/text()[1])");
        if (!*name)
            return false;
        J *item = arr();
        push(item, S(name));
        push(item, S(value(ctx, row, "string(label/b)")));
        push(item, S(value(ctx, row, "string(label/span/small)")));
        push(ingredients, item);
    }
    for (int i = 0; i < method->nodesetval->nodeNr; i++) {
        xmlNodePtr row = method->nodesetval->nodeTab[i];
        Str title = value(ctx, row, "string(.//h3)"), body = value(ctx, row, "string(.//p)"),
            timer = value(ctx, row, "string(.//button/@data-timer)"),
            seconds = value(ctx, row, "string(.//button/@data-seconds)");
        if (!*title || !*body || (!*timer != !*seconds))
            return false;
        J *step = OBJ(K("title", S(title)), K("body", S(body)));
        if (*timer) {
            char *end = NULL;
            long n = strtol(seconds, &end, 10);
            if (*end || n <= 0 || n > 86400)
                return false;
            put(step, "seconds", N(n));
            put(step, "timer", S(timer));
        }
        push(steps, step);
    }
    return len(ingredients) > 0 && len(steps) >= 2;
}
static size_t index_of(J *set, J *v) {
    size_t i = 0;
    FOREACH (set, it, tmp, x) {
        if (yyjson_mut_equals(x, v))
            return i;
        i++;
    }
    push(set, v);
    return i;
}
static int compare_keys(const void *x, const void *y) {
    return strcmp(*(Str const *)x, *(Str const *)y);
}
int main(int argc, char **argv) {
    if (argc != 2)
        return 2;
    static const char raw[] = {
#embed "../web/recipes.json" suffix(, )
        0};
    begin_scope();
    J *recipes = parse(raw), *index = obj(), *sets = arr(), *methods = arr();
    size_t n = yyjson_mut_obj_size(recipes);
    if (n == 0)
        return 1;
    Str *keys = own(calloc(n, sizeof *keys));
    size_t at_key = 0;
    MEMBERS (recipes, it, k)
        keys[at_key++] = as_str(k);
    qsort(keys, n, sizeof *keys, compare_keys);
    for (size_t i = 0; i < n; i++) {
        J *items = arr(), *steps = arr(), *pair = arr();
        if (!extract(argv[1], keys[i], items, steps)) {
            fprintf(stderr, "Check cookbook markup for %s\n", keys[i]);
            return 1;
        }
        push(pair, N((I)index_of(sets, items)));
        push(pair, N((I)index_of(methods, steps)));
        put(index, keys[i], pair);
    }
    Str body = json(OBJ(K("recipes", index), K("ingredients", sets), K("methods", methods)));
    if (mem.bad || printf("%s\n", body) < 0 || fflush(stdout))
        return 1;
    end_scope();
    return 0;
}
