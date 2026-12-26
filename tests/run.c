#include <openssl/pem.h>
#include <openssl/x509v3.h>
#define PE_TEST
#include "../src/service.c"
#define CHECK(expr)                                                                                          \
    do {                                                                                                     \
        if (!(expr)) {                                                                                       \
            fprintf(stderr, "%s:%d: %s\n", __FILE__, __LINE__, #expr);                                       \
            exit(1);                                                                                         \
        }                                                                                                    \
    } while (0)
#include "browser.h"
#include "contracts.h"
#include "pantry.h"
#include "reminders.h"
static char temp_dir[] = "/tmp/pe-masa-tests-XXXXXX";
static int cleanup_file(const char *file, const struct stat *meta, int flag, struct FTW *info) {
    (void)meta;
    (void)flag;
    (void)info;
    return remove(file);
}
static void cleanup(void) {
    stop_phones();
    nftw(temp_dir, cleanup_file, 24, FTW_DEPTH | FTW_PHYS);
}
static void accept_dialog(Phone *p) {
    click(p, "dialog .foot button.primary");
}
#include "drafts.h"
#include "tasks.h"
static void flow(Phone *x, Phone *y) {
    CHECK(yyjson_mut_is_true(
        js(x, "(async()=>{const r=await fetch('/home.js',{cache:'no-store'});const tag=r.headers.get('etag');"
              "const fresh=await fetch('/home.js',{cache:'no-store',headers:{'If-None-Match':tag}});"
              "return r.ok && tag && fresh.status===304})()")));
    capture(x, "today");
    click(x, "[data-do=suggest][data-value=menemen-5]");
    click(x, "[data-do=cook][data-value='1']");
    accept_dialog(x);
    see(x, "Withdraw");
    see(y, "Yes, I’ll cook");
    capture(y, "dinner");
    tab(x, "Lists");
    tap(y, "edit");
    click(y, "[data-do=cook][data-value='0']");
    accept_dialog(y);
    see(x, "Luca asked you to cook");
    click(x, "#nudge .live-update");
    see(x, "Yes, I’ll cook");
    capture(x, "change");
    tap(x, "yes");
    see(y, "Start at 18:42");
    see(x, "Start at 18:42");
    capture(x, "agreed");
    tap(x, "shopping");
    see(x, "Eggs");
    CHECK(yyjson_mut_is_true(js(x, "!document.querySelector('[data-do=basket]')")));
    capture(x, "groceries");
    tab(y, "Recipes");
    capture(y, "recipes");
    click(y, ".shelf-link");
    click(y, ".cook-tabs .recipe-notes");
    see(y, "What should we remember?");
    fill(y, "[name=recipeText]", "Less salt next time?");
    click(y, ".note-foot button");
    see(x, "Luca commented on Menemen");
    click(x, "#nudge .live-update");
    see(x, "Less salt next time?");
    fill(x, "[name=recipeText]", "Yes, and six eggs.");
    click(x, ".note-foot button");
    see(y, "Yes, and six eggs.");
    capture(y, "notes");
    tap(y, "close");
    tap(x, "close");
    tab(x, "Lists");
    click(x, "[data-do=list][data-value=Tasks]");
    fill(x, "[name=quick]", "Walk Pip");
    click(x, "[data-do=assign][data-value='2']");
    click(x, "[data-do=deadline][data-value='today']");
    capture(x, "quick");
    click(x, "#quickAdd button");
    see(y, "Mara added a task");
    click(y, "#nudge .live-update");
    wait_ui(y, "document.querySelector('.highlight-task')?.innerText.includes('Walk Pip')");
    click(y, ".highlight-task .details");
    click(y, "[data-do=owner][data-value='1']");
    fill(y, "[name=due]", date_at(ms(), 0));
    accept_dialog(y);
    see(x, "Luca took over a task");
    click(x, ".live-update");
    tab(x, "Today");
    wait_ui(x, "document.querySelector('.due-row')?.innerText.includes('Walk Pip')");
    capture(x, "today-task");
    tab(x, "Lists");
    tap(y, "tick");
    see(x, "Luca finished a task");
    click(x, "#nudge .live-update");
    wait_ui(x, "document.querySelector('.completed[open] [aria-checked=true]')");
    tab(x, "Recipes");
    tap(x, "nutrition");
    wait_ui(x, "document.querySelectorAll('.cards dl:not([hidden])').length===5");
    click(x, ".shelf-link");
    see(x, "Ripe tomatoes");
    click(x, "[data-ingredient='0']");
    click(x, ".kitchen-foot [data-do=k-view]");
    tap(x, "k-next");
    tap(x, "k-start");
    capture(x, "cooking");
    tap(x, "k-amounts");
    wait_ui(x, "document.querySelector('.glance input').checked");
    capture(x, "peek");
    size_phone(x, 820);
    wait_ui(x, "document.querySelector('.glance').getBoundingClientRect().right<=document.querySelector('."
               "instruction').getBoundingClientRect().left");
    capture(x, "countertop");
    click(x, ".cook-tabs .recipe-notes");
    wait_ui(x, "document.querySelector('.note-clocks [data-kclock]')?.innerText.includes(':')");
    tap(x, "k-view");
    see(x, "Soften the peppers");
    size_phone(x, 390);
    tap(x, "k-pause");
    see(x, "Paused");
    tap(x, "close");
    tab(x, "Places");
    foreground(x, 72, 100);
    no_invite(x);
    tap(x, "k-timer");
    see(x, "Soften the peppers");
    tap(x, "k-stop");
    tap(x, "close");
    see(x, "Where shall we go?");
    tap(x, "p-add");
    fill(x, "[name=name]", "Café Linden");
    fill(x, "[name=address]", "Market Square");
    click(x, "[data-do=p-category][data-value=coffee]");
    accept_dialog(x);
    see(y, "Mara saved a place");
    click(y, "#nudge .live-update");
    see(y, "Market Square");
    tap(y, "p-like");
    see(x, "Both want to go");
    tap(x, "k-hide");
    capture(x, "cafe");
    click(x, ".quick-note summary");
    fill(x, "[name=shortNote]", "Try the courtyard table.");
    click(x, "#placeNote .primary");
    see(y, "Try the courtyard table.");
    capture(y, "place-note");
    tap(x, "o-new");
    click(x, "[data-do=o-day]:nth-child(2)");
    fill(x, "#tripTime", "16:00");
    fill(x, "#inviteNote", "Cake?");
    accept_dialog(x);
    see(y, "Mara invited you out");
    click(y, "#nudge .live-update");
    see(y, "Cake?");
    capture(y, "outing");
    tap(y, "o-change");
    fill(y, "#tripTime", "16:30");
    accept_dialog(y);
    wait_ui(x, "document.querySelector('[data-do=o-yes]')");
    tap(x, "o-yes");
    see(y, "You’re going together");
    tab(x, "Today");
    click(x, "[data-do=tab][data-value=Week]");
    capture(x, "week");
    tap(x, "calendar-open");
    tap(x, "calendar-enable");
    see(x, "Copy subscription link");
    tap(x, "calendar-disable");
    tap(x, "calendar-confirm");
    see(x, "Create my private link");
    tap(x, "close");
    size_phone(x, 320);
    tab(x, "Recipes");
    wait_ui(x, "document.documentElement.scrollWidth<=innerWidth");
    size_phone(x, 820);
    tab(x, "Today");
    wait_ui(x, "document.querySelector('.agenda')&&document.documentElement.scrollWidth<=innerWidth");
    capture(x, "tablet-plans");
    size_phone(x, 1366);
    capture(x, "desktop");
    tab(x, "Places");
    wait_ui(x, "document.getElementById('placeSearch')");
    js(x, "document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'/',bubbles:true}))");
    wait_ui(x, "document.activeElement?.id==='placeSearch'");
    tab(x, "Today");
    tap(x, "profile");
    tap(x, "logout");
    see(x, "Sign in with a passkey");
    CHECK(yyjson_mut_is_true(js(x, "Promise.all(['/api/state','/api/places','/api/notes?id=pork',"
                                   "'/home.js'].map(u=>fetch(u))).then(rs=>rs.every(r=>r.status===401))")));
    CHECK(RUN("DELETE FROM bindings WHERE actor=0") == 1);
    click(x, "#unlock");
    see(x, "Start at 18:42");
    CHECK(yyjson_mut_is_true(js(x, "fetch('/api/places').then(r=>r.ok)")));
    puts("PASS two phones: sign-in, proposals, grocery handoff, recipe notes, tasks, timers, places, "
         "outings, subscriptions, legacy binding");
}
// Two edits started against the same snapshot must never overwrite each other.
// Replay the rejected edit from the returned snapshot, as the UI would.
static void competing_edits(Phone *p) {
    J *results =
        js(p, "(async()=>{ "
              "const state = () => fetch('/api/state').then(r=>r.json()); "
              "const edit = (revision, message) => fetch('/api/change', { "
              "method:'POST', headers:{'Content-Type':'application/json'}, "
              "body:JSON.stringify({actor:0, revision, action:'add-groceries', kind:'extras', message}) "
              "}); "
              "const before = await state(), items = ['Limes', 'Apples']; "
              "const changes = await Promise.all(items.map(name=>edit(before.revision, name))); "
              "const stale = changes.findIndex(r=>r.status===409); "
              "if (stale<0 || changes[1-stale].status!==200) return false; "
              "const latest = await changes[stale].json(); "
              "if (latest.revision!==before.revision+1 || latest.extras.at(-1)?.text!==items[1-stale]) "
              "return false; "
              "if (!(await edit(latest.revision, items[stale])).ok) return false; "
              "const after = await state(); "
              "return after.revision===before.revision+2 && after.extras.length===before.extras.length+2 && "
              "after.extras.at(-1)?.text===items[stale]; "
              "})() ");
    CHECK(yyjson_mut_is_true(results));
    puts("PASS competing grocery edits, recovery and signed-out access");
}
static void shared_recipe(Phone *x, Phone *y) {
    size_phone(x, 390);
    tab(x, "Recipes");
    tap(x, "card-edit");
    fill(x, "[name=recipeName]", "Lemon spaghetti");
    fill(x, "[name=duration]", "20");
    fill(x, "[name=ingredients]", "200 g spaghetti\n1 lemon\n40 g parmesan");
    fill(x, "[name=directions]",
         "8 min: Boil the pasta in salted water.\nToss with lemon zest, parmesan and a splash of pasta "
         "water.");
    capture(x, "add-recipe");
    accept_dialog(x);
    see(x, "Add 3 to groceries");
    click(x, "dialog [data-do=card-edit]");
    fill(x, "[name=recipeName]", "Extra lemon");
    fill(x, "[name=ingredients]", "2 lemons");
    tap(x, "card-remove");
    click(x, ".inner [data-do=close]");
    wait_ui(x, "document.querySelector('[name=recipeName]')?.value==='Extra lemon' && "
               "document.querySelector('[name=ingredients]')?.value==='2 lemons'");
    tap(x, "close");
    see(x, "Discard your changes?");
    tap(x, "discard-edits");
    puts("PASS handwritten edits survive cancellation of recipe removal until explicitly discarded");
    see(y, "Mara added a recipe");
    click(y, "#nudge .live-update");
    see(y, "1 lemon");
    capture(y, "our-recipe");
    tap(y, "card-items");
    see(y, "These ingredients are on your list.");
    click(y, ".kitchen-foot [data-do=k-view]");
    see(y, "Start 8:00");
    tap(y, "close");
    tap(y, "k-hide");
    tab(x, "Lists");
    click(x, "[data-do=list][data-value=Groceries]");
    see(x, "200 g spaghetti");
    tab(x, "Recipes");
    click(x, ".own-recipes [data-do=schedule]");
    tap(x, "pick-day");
    click(x, "[data-do=cook][data-value='2']");
    accept_dialog(x);
    see(y, "Mara suggested");
    click(y, "#nudge .live-update");
    see(y, "Cook together");
    tap(y, "yes");
    see(x, "Start at 18:40");
    CHECK(yyjson_mut_is_true(
        js(x, "fetch('/api/"
              "state').then(r=>r.json()).then(s=>Object.values(s.meals).some(t=>t.agreed?.cook===2))")));
    puts("PASS write and share a recipe, transfer quantities, start a timed step and agree to cook together");
}
static void supermarket(Phone *p, Phone *other) {
    size_phone(p, 390);
    js(p, "Object.defineProperty(navigator,'share',{value:async d=>window.shared=d.text,configurable:true})");
    tab(p, "Lists");
    tab(other, "Lists");
    see(p, "200 g spaghetti");
    tap(p, "share-list");
    CHECK(yyjson_mut_is_true(js(p, "shared.includes('200 g spaghetti')&&!shared.includes('Mara')")));
    js(p, "Object.defineProperty(navigator,'onLine',{value:false,configurable:true});"
          "dispatchEvent(new Event('offline'))");
    click(p, "[aria-label='200 g spaghetti']");
    click(p, "[aria-label='1 lemon']");
    see(p, "Waiting to sync");
    js(p, "dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))");
    CHECK(yyjson_mut_is_true(js(p, "document.querySelectorAll('.pending-buy').length===2")));
    tap(p, "share-list");
    CHECK(yyjson_mut_is_true(js(p, "!shared.includes('200 g spaghetti')&&!shared.includes('1 lemon')")));
    capture(p, "shop-offline");
    // Delete a different line and buy one of the same items while the first phone is away.
    click(other, "[aria-label='1 lemon']");
    wait_ui(other, "!document.querySelector('.pending-buy')");
    js(other, "(async()=>{const state=await fetch('/api/state').then(r=>r.json());"
              "const index=state.extras.findIndex(x=>x.text==='Limes');"
              "if(index<0)throw Error('Missing fixture');"
              "const r=await fetch('/api/change',{method:'POST',headers:{'Content-Type':'application/json'},"
              "body:JSON.stringify({revision:state.revision,actor:1,action:'delete',kind:'extras',index})});"
              "if(!r.ok)throw Error(r.status)})()");
    js(p, "delete navigator.onLine;dispatchEvent(new Event('online'))");
    wait_ui(p, "!document.querySelector('.pending-buy')&&!document.querySelector('#sync').textContent");
    wait_ui(other, "document.querySelectorAll('.completed [aria-checked=true]').length>=2");
    CHECK(yyjson_mut_is_true(
        js(other,
           "fetch('/api/state').then(r=>r.json()).then(s=>['200 g spaghetti','1 lemon'].every(name=>"
           "s.extras.find(x=>x.text===name)?.done)&&!s.extras.find(x=>x.text==='40 g parmesan')?.done)")));
    tab(p, "Recipes");
    click(p, ".own-recipes [data-recipe]");
    tap(p, "k-share");
    CHECK(yyjson_mut_is_true(js(
        p,
        "shared.includes('Lemon spaghetti')&&shared.includes('Boil the pasta')&&!shared.includes('Luca')")));
    tap(p, "close");
    puts("PASS phone share, offline checkoffs, concurrent shopping and deletion without toggling another "
         "item");
}
// Only the next document navigation fails. The worker, passkeys and API stay live.
static atomic_int empty_launch;
static enum MHD_Result test_handle(void *cls, Connection *con, Str path, Str method, Str version_string,
                                   Str chunk, size_t *size, void **state) {
    if (eq(path, "/") && eq(method, "GET")) {
        int status = atomic_exchange(&empty_launch, 0);
        if (status)
            return reply(con, &(Request){0}, status, "text/html", view(""), true);
    }
    return handle(cls, con, path, method, version_string, chunk, size, state);
}
static struct MHD_Daemon *serve_test(struct sockaddr_in *addr) {
    struct MHD_Daemon *d = MHD_start_daemon(
        MHD_USE_INTERNAL_POLLING_THREAD | MHD_USE_TLS | MHD_ALLOW_SUSPEND_RESUME, 0, NULL, NULL, test_handle,
        NULL, MHD_OPTION_SOCK_ADDR, addr, MHD_OPTION_THREAD_POOL_SIZE, 4u, MHD_OPTION_HTTPS_MEM_KEY, tls_key,
        MHD_OPTION_HTTPS_MEM_CERT, tls_cert, MHD_OPTION_URI_LOG_CALLBACK, start_request, NULL,
        MHD_OPTION_NOTIFY_COMPLETED, completed, NULL, MHD_OPTION_END);
    CHECK(d);
    return d;
}
static void resume_cooking(Phone *p) {
    J *setup =
        call(p, "Page.addScriptToEvaluateOnNewDocument",
             OBJ(K("source",
                   S("Object.defineProperty(navigator,'standalone',{value:true});sessionStorage.clear()"))));
    reopen(p, "/?cook#open=recipes");
    click(p, ".own-recipes [data-recipe]");
    click(p, "[data-ingredient='0']");
    click(p, ".kitchen-foot [data-do=k-view]");
    tap(p, "k-start");
    CHECK(yyjson_mut_is_true(
        js(p, "(()=>{const value=localStorage.getItem('pe-masa.kitchen.0');"
              "return value&&!value.includes('spaghetti')&&!value.includes('Boil the pasta')})()")));
    reopen(p, "/?resume#open=recipes");
    tap(p, "k-timer");
    see(p, "Boil the pasta");
    tap(p, "k-pause");
    reopen(p, "/?resume-again#open=recipes");
    tap(p, "k-timer");
    see(p, "Paused");
    tap(p, "k-amounts");
    wait_ui(p, "document.querySelector('.glance input').checked");
    tap(p, "k-stop");
    tap(p, "k-next");
    tap(p, "k-finish");
    call(p, "Page.removeScriptToEvaluateOnNewDocument", OBJ(K("identifier", S(str(setup, "identifier")))));
    puts("PASS standalone cooking across lost tabs, checked ingredients and no saved private recipe text");
}
static void browser_suite(void) {
    test_identity();
    struct sockaddr_in addr = {.sin_family = AF_INET, .sin_addr = {.s_addr = htonl(INADDR_LOOPBACK)}};
    struct MHD_Daemon *d = serve_test(&addr);
    int fd = MHD_get_daemon_info(d, MHD_DAEMON_INFO_LISTEN_FD)->listen_fd;
    socklen_t sl = sizeof addr;
    CHECK(!getsockname(fd, (struct sockaddr *)&addr, &sl));
    int port = ntohs(addr.sin_port);
    CHECK(port > 0);
    pthread_t timer;
    CHECK(!pthread_create(&timer, NULL, timer_main, NULL));
    Phone *x = join_phone(0, temp_dir, port), *y = join_phone(1, temp_dir, port);
    reminders(x, y);
    flow(x, y);
    competing_edits(x);
    permission_flow(x);
    apple_views(x);
    shared_recipe(x, y);
    supermarket(x, y);
    resume_cooking(x);
    js(x, "location.hash='save-place='+encodeURIComponent('https://maps.apple.com/"
          "?q=Corner+Cafe&ll=48.2,16.3')");
    wait_ui(x, "document.querySelector('[name=name]')?.value==='Corner Cafe'&&!location.hash");
    tap(x, "close");
    js(x, "location.hash='save-place=https://maps.apple.com/?ll=48.2,16.3&q=Garden+Cafe'");
    wait_ui(x, "document.querySelector('[name=name]')?.value==='Garden Cafe'&&!location.hash");
    size_phone(x, 820);
    js(x, "Object.defineProperty(visualViewport,'height',{configurable:true,value:390});"
          "visualViewport.dispatchEvent(new Event('resize'))");
    wait_ui(x, "document.body.classList.contains('keyboard-open') && "
               "document.querySelector('dialog .foot').getBoundingClientRect().bottom<=391");
    js(x, "delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'))");
    size_phone(x, 390);
    tap(x, "close");
    CHECK(yyjson_mut_is_true(
        js(x, "fetch('/api/places').then(r=>r.json()).then(b=>!b.items.some(p=>p.name==='Corner Cafe'))")));
    CHECK(RUN("UPDATE sessions SET expires=? WHERE actor=0", INT(ms() + 600000)) >= 1);
    CHECK(yyjson_mut_is_true(js(x, "fetch('/api/state').then(r=>r.ok)")));
    {
        QUERY(q, "SELECT max(expires) FROM sessions WHERE actor=0");
        CHECK(next(q) && ci(q, 0) > ms() + 13LL * 86400000);
    }
    puts("PASS Maps link previews without saving, read-only visits renew the session");
    inbox_test(x);
    assisted_flow(x, y);
    task_journey(x, y);
    wait_ui(x, "navigator.serviceWorker.controller");
    CHECK(yyjson_mut_is_true(js(x, "navigator.serviceWorker.ready.then(r=>r.navigationPreload.getState())"
                                   ".then(state=>!state.enabled)")));
    atomic_store(&empty_launch, 200);
    reopen(x, "/?return#open=groceries");
    see(x, "40 g parmesan");
    atomic_store(&empty_launch, 502);
    reopen(x, "/?gateway#open=groceries");
    see(x, "Try again");
    CHECK(yyjson_mut_is_true(js(x, "!document.querySelector('#initial')&&location.hash==='#open=groceries'&&"
                                   "performance.getEntriesByType('navigation')[0].responseStatus===502")));
    click(x, "main button");
    see(x, "40 g parmesan");
    puts("PASS empty launch retries, empty gateway response preserves status and restores groceries on tap");
    call(x, "Page.navigate", OBJ(K("url", S("about:blank"))));
    call(y, "Page.navigate", OBJ(K("url", S("about:blank"))));
    wait_ui(x, "location.href==='about:blank'");
    wait_ui(y, "location.href==='about:blank'");
    pthread_mutex_lock(&lock);
    stopping = true;
    pthread_cond_signal(&alarm_changed);
    pthread_mutex_unlock(&lock);
    pthread_join(timer, NULL);
    MHD_stop_daemon(d);
    navigate(x, "/?trip#open=groceries");
    see(x, "Can’t reach pe masă");
    CHECK(yyjson_mut_is_true(
        js(x, "!document.querySelector('#initial')&&!document.body.innerText.includes('Mara')&&"
              "!document.body.innerText.includes('spaghetti')&&location.hash==='#open=groceries'")));
    CHECK(yyjson_mut_is_true(js(x, "caches.keys().then(keys=>!keys.length)")));
    capture(x, "offline-recovery");
    stopping = false;
    d = serve_test(&addr);
    CHECK(!pthread_create(&timer, NULL, timer_main, NULL));
    js(x, "dispatchEvent(new Event('online'))");
    see(x, "40 g parmesan");
    puts("PASS real server outage, data-free offline launch, restored groceries after reconnect");
    stop_phones();
    pthread_mutex_lock(&lock);
    stopping = true;
    pthread_cond_signal(&alarm_changed);
    pthread_mutex_unlock(&lock);
    pthread_join(timer, NULL);
    MHD_stop_daemon(d);
}
// Exercise the exact spawning path without an external model, store login or billable request.
static int fixture_matcher(void) {
    char prompt[16384];
    size_t n = fread(prompt, 1, sizeof(prompt) - 1, stdin);
    prompt[n] = 0;
    if (!strstr(prompt, "ITEMS [\"tomatoes\"]") || access("schema.json", R_OK))
        return 2;
    FILE *f = fopen("result.json", "w");
    if (!f)
        return 3;
    fputs("{\"items\":[{\"input\":0,\"choices\":[\"tomatoes\"],\"search\":\"Tomaten\"}]}", f);
    return fclose(f) ? 4 : 0;
}
int main(int argc, char **argv) {
    if (argc > 1 && eq(argv[1], "exec"))
        return fixture_matcher();
    umask(0077);
    signal(SIGPIPE, SIG_IGN);
    setenv("TZ", "Europe/Berlin", 1);
    tzset();
    unsetenv("BASKET_CLI");
    CHECK(mkdtemp(temp_dir));
    atexit(cleanup);
    begin_scope();
    CHECK(curl_global_init(CURL_GLOBAL_DEFAULT) == 0);
    fido_init(0);
    static const char example[] = {
#embed "../deploy/household.example.json" suffix(, )
        0};
    J *sample = parse(example);
    CHECK(configure(sample));
    prepare_assets();
    CHECK(open_store(temp_dir) && vapid_init());
    recipes = parse(catalog);
    products = parse(store_catalog);
    char self[PATH_MAX];
    CHECK(realpath(argv[0], self) && setenv("BASKET_CLI", self, 1) == 0);
    Str choices = suggest("[\"tomatoes\"]");
    CHECK(choices && eq(as_str(at(get(at(parse(choices), 0), "choices"), 0)), "tomatoes"));
    CHECK(suggest("[\"unapproved\"]") == NULL);
    unsetenv("BASKET_CLI");
    puts("PASS isolated helper arguments, validated output and error cleanup");
    browser_suite();
    approvals_and_calendar();
    rules();
    updated_contracts();
    queue_suite();
    task_dates();
    recovery_suite();
    shopping_cycles();
    pantry_rollover();
    move_dinner();
    overlapping_checks();
    CHECK(!mem.bad);
    join_basket();
    close_db(db);
    EVP_PKEY_free(vapid);
    curl_global_cleanup();
    end_scope();
    return 0;
}
