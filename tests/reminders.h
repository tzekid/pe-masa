// Real page and storage, simulated elapsed time. No phone or external push service is contacted.
static void no_invite(Phone *p) {
    CHECK(yyjson_mut_is_true(js(p, "new "
                                   "Promise(resolve=>setTimeout(()=>resolve(!document.querySelector('.alert-"
                                   "invite,[data-do=show-invite]')),720))")));
}
static void foreground(Phone *p, int away, int asked) {
    js(p, fmt("Object.defineProperty(document,'hidden',{value:true,configurable:true});"
              "document.dispatchEvent(new Event('visibilitychange'));"
              "localStorage.setItem('pe-masa.alerts.0.device',JSON.stringify({seen:Date.now()-%d*3600000,"
              "asked:Date.now()-%d*3600000}));"
              "delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));",
              away, asked));
}
static void reopen(Phone *p, Str route) {
    js(p, "window.priorVisit=true");
    navigate(p, route);
    wait_ui(p, "!window.priorVisit&&document.querySelector('main')?.innerText.trim().length");
}
static void expect_invite(Phone *p) {
    wait_ui(p, "document.querySelector('[data-do=show-invite]') && !document.querySelector('dialog[open]')");
    tap(p, "show-invite");
    wait_ui(p, "document.querySelector('#sheet[open] .alert-invite')");
    wait_ui(p, "document.querySelector('#sheet').scrollWidth<=innerWidth && "
               "document.querySelector('.alert-actions').getBoundingClientRect().bottom<=innerHeight+1");
}
static void later(Phone *p) {
    click(p, ".alert-actions [data-do=close]");
    wait_ui(p, "!document.querySelector('dialog[open]')");
}
// In-app tests open device settings. They do not send a Lock Screen test.
static void inbox_test(Phone *p) {
    I rev = version(0, NULL);
    CHECK(exec_sql("BEGIN IMMEDIATE"));
    for (int i = 1; i <= 4; i++) {
        Request r = {.actor = i == 4 ? 0 : 1, .now = ms(), .rev = rev + i};
        event(&r, "test", i == 3 ? "calendar" : "notifications",
              i == 1   ? "Earlier test"
              : i == 3 ? "Calendar update"
                       : "Notification test",
              "Check device settings.");
        CHECK(record_event(&r));
    }
    CHECK(RUN("UPDATE household SET revision=? WHERE id=1", INT(rev + 4)) == 1 && commit_db());
    reopen(p, "/?tests#open=alerts");
    see(p, "Earlier test");
    click(p, "[data-do=inbox-filter][data-value='1']");
    js(p, "window.priorCount=Number(document.querySelector('#bell span').innerText);"
          "Object.defineProperty(Notification,'permission',{get:()=>'granted'});"
          "navigator.setAppBadge=async n=>window.badge=n");
    click(p, ".notice-setting");
    click(p, ".modal-head [aria-label=Back]");
    wait_ui(p, "document.querySelectorAll('.fresh[data-value=notifications]').length===2");
    // A failed receipt must not hide an unread item or change the device badge.
    js(p, "const real=window.fetch;window.fetch=(url,options)=>{if(url==='/api/seen'){"
          "window.fetch=real;window.missed=true;return Promise.resolve(new Response(null,{status:503}))}"
          "return real(url,options)}");
    click(p, ".fresh[data-value=notifications]");
    wait_ui(p, "window.missed");
    click(p, ".modal-head [aria-label=Back]");
    wait_ui(p, "document.querySelectorAll('.fresh[data-value=notifications]').length===2");
    click(p, ".fresh[data-value=notifications]+.fresh[data-value=notifications]");
    wait_ui(p, "document.querySelector('#sheetTitle')?.textContent==='Notifications'");
    wait_ui(p, "window.badge===priorCount");
    CHECK(yyjson_mut_is_true(
        js(p, "fetch('/api/state').then(r=>r.json()).then(s=>s.updates.some(u=>u.title==='Earlier "
              "test'&&u.read))")));
    capture(p, "after-test");
    click(p, ".modal-head [aria-label=Back]");
    wait_ui(p, "document.querySelector('[data-do=inbox-filter][data-value=\"1\"][aria-pressed=true]') && "
               "document.querySelectorAll('.fresh[data-value=notifications]').length===1");
    click(p, ".fresh[data-value=notifications]");
    wait_ui(p, "window.badge===priorCount-1 && Number(document.querySelector('#bell "
               "span')?.innerText)===priorCount-1");
    reopen(p, "/?check#open=alerts");
    wait_ui(p, "document.querySelector('.fresh[data-value=calendar]') && "
               "!document.querySelector('.fresh[data-value=notifications]')");
    {
        QUERY(q, "SELECT count(*) FROM updates WHERE rev>? AND seen=0 AND (recipient=1 OR target='calendar')",
              INT(rev));
        CHECK(next(q) && ci(q, 0) == 2);
    }
    click(p, "[data-do=inbox-filter][data-value='1']");
    click(p, ".fresh[data-value=calendar]");
    click(p, ".modal-head [aria-label=Back]");
    wait_ui(p, "document.querySelector('[data-do=inbox-filter][data-value=\"1\"][aria-pressed=true]') && "
               "!document.querySelector('.fresh[data-value=calendar]')");
    tap(p, "close");
    puts("PASS opening a test clears its badge across reloads without clearing newer or unrelated updates");
}
static void reminders(Phone *x, Phone *y) {
    expect_invite(x);
    expect_invite(y);
    see(x, "when Luca suggests dinner");
    see(y, "when Mara suggests dinner");
    capture(y, "invite");
    later(x);
    click(y, ".modal-head [data-do=close]");
    reopen(x, "/?again");
    no_invite(x);
    foreground(x, 71, 100);
    no_invite(x);
    foreground(x, 72, 100);
    expect_invite(x);
    later(x);
    foreground(x, 2, 167);
    no_invite(x);
    foreground(x, 2, 168);
    expect_invite(x);
    later(x);
    foreground(x, 73, 74);
    tab(x, "Lists");
    no_invite(x);
    fill(x, "#quickAdd [name=quick]", "Remember the lemons");
    foreground(x, 72, 100);
    no_invite(x);
    CHECK(yyjson_mut_is_true(
        js(x, "document.querySelector('#quickAdd [name=quick]').value==='Remember the lemons'")));
    fill(x, "#quickAdd [name=quick]", "");
    // A deep link must win even if the reminder is due. Neither skip consumes it.
    reopen(x, "/?direct#open=tasks");
    see(x, "Tasks");
    no_invite(x);
    reopen(x, "/?normal");
    expect_invite(x);
    later(x);
    CHECK(yyjson_mut_is_true(js(x, "!localStorage.getItem('pe-masa.alerts.1.device')")));
    foreground(x, 80, 90);
    expect_invite(x);
    foreground(x, 80, 90);
    later(x);
    reopen(x, "/?returned");
    no_invite(x);
    foreground(x, 80, 90);
    tap(x, "profile");
    tap(x, "settings");
    click(x, ".modal-head [data-do=close]");
    reopen(x, "/?manual");
    no_invite(x);
    puts("PASS per-profile setup, dismissal, reload, 71/72h away, 167/168h active, early tap and task link");
}

// Keep the real service worker registration and /api/alerts. Replace only the
// platform permission dialog and push provider so the test cannot send a push.
static void permission_flow(Phone *p) {
    Byte secret[32], pub[65], auth[16];
    CHECK(ece_webpush_generate_keys(secret, 32, pub, 65, auth, 16) == ECE_OK);
    js(p, fmt("window.asked=0;window.tests=0;window.allowed='default';"
              "Object.defineProperty(Notification,'permission',{get:()=>window.allowed});"
              "Notification.requestPermission=async()=>{asked++;return allowed='granted'};"
              "const platform={unsubscribe:async()=>window.live=false,toJSON:()=>({"
              "endpoint:'https://web.push.apple.com/"
              "disposable-'+(window.device||'permission'),keys:{auth:'%s',p256dh:'%s'}})};"
              "PushManager.prototype.getSubscription=async()=>window.live?platform:null;"
              "PushManager.prototype.subscribe=async()=>{window.live=true;return platform};"
              "const request=window.fetch;window.fetch=(url,options)=>{"
              "if(url==='/api/alerts'&&options?.body&&JSON.parse(options.body).action==='test'){"
              "tests++;return request(url)}return request(url,options)}",
              b64(auth, 16), b64(pub, 65)));
    foreground(p, 73, 90);
    expect_invite(p);
    CHECK(yyjson_mut_is_true(js(p, "asked===0 && tests===0")));
    tap(p, "enable-alert");
    see(p, "Notifications are on");
    capture(p, "connected");
    CHECK(yyjson_mut_is_true(js(p, "asked===1 && tests===0 && live")));
    tap(p, "test-alert");
    see(p, "Test sent.");
    CHECK(yyjson_mut_is_true(js(p, "tests===1")));
    later(p);
    js(p, "window.device='replacement'");
    foreground(p, 169, 170);
    no_invite(p);
    size_phone(p, 390);
    call(p, "Emulation.setTouchEmulationEnabled", OBJ(K("enabled", B(true))));
    CHECK(yyjson_mut_is_true(js(p, fmt("fetch('/api/alerts').then(r=>r.json()).then(s=>s.device==='%s')",
                                       digest("https://web.push.apple.com/disposable-replacement")))));
    tab(p, "Recipes");
    click(p, ".shelf-link");
    click(p, ".kitchen-foot [data-do=k-view]");
    swipe(p, ".instruction h3", -106, 1);
    see(p, "Soften the peppers");
    tap(p, "k-start");
    // Drop an acknowledgement after the server committed. Retry the same alarm.
    js(p, "const originalFetch=window.fetch;window.fetch=async (u,o)=>{const r=await originalFetch(u,o);"
          "if(u==='/api/timer'){window.fetch=originalFetch;throw Error('offline')}return r}");
    tap(p, "k-alert");
    see(p, "Retry alert");
    tap(p, "k-alert");
    see(p, "Alert set");
    capture(p, "timer-alert");
    {
        QUERY(q, "SELECT count(*) FROM cooking_alerts");
        CHECK(next(q) && ci(q, 0) == 1);
    }
    tap(p, "k-pause");
    wait_ui(p, "!document.querySelector('[data-do=k-pause]').disabled");
    {
        QUERY(q, "SELECT count(*) FROM cooking_alerts");
        CHECK(next(q) && ci(q, 0) == 0);
    }
    tap(p, "k-pause");
    see(p, "Alert set");
    tap(p, "k-next");
    tap(p, "k-start");
    click(p, "[data-do=k-alert][data-value='1']");
    wait_ui(p,
            "document.querySelector('[data-do=k-alert][data-value=\"1\"]')?.innerText.includes('Alert set')");
    capture(p, "two-alarms");
    click(p, "[data-do=k-stop][data-value='1']");
    js(p, "window.tapTimer=JSON.parse(sessionStorage.getItem('pe-masa.kitchen.0')).timers[0].alert.timer");
    swipe(p, ".modal-head h2", 0, 108);
    wait_ui(p, "!document.querySelector('dialog[open]')");
    js(p, "location.hash='open=timer:'+tapTimer");
    see(p, "Soften the peppers");
    tap(p, "k-stop");
    tap(p, "close");
    tap(p, "k-hide");
    call(p, "Emulation.setTouchEmulationEnabled", OBJ(K("enabled", B(false))));
    tab(p, "Today");
    puts("PASS endpoint rotation, lost timer acknowledgement, idempotent retry, pause/resume and alert tap");
    // Loss of the browser subscription overrides a stale registered session.
    js(p, "window.live=false");
    foreground(p, 73, 90);
    expect_invite(p);
    see(p, "Reconnect this device");
    tap(p, "enable-alert");
    see(p, "Notifications are on");
    CHECK(yyjson_mut_is_true(js(p, "live && asked===1 && tests===1")));
    later(p);
    tap(p, "profile");
    tap(p, "settings");
    tap(p, "disable-alert");
    see(p, "Connect this device");
    click(p, ".modal-head [data-do=close]");
    CHECK(yyjson_mut_is_true(js(p, "!live&&localStorage.getItem('pe-masa.alerts.0')==='no'")));
    reopen(p, "/?disabled");
    no_invite(p);
    puts("PASS opt-in by tap, optional test, connected silence and deliberate turn-off");
}
static void apple_views(Phone *p) {
    call(p, "Page.enable", NULL);
    size_phone(p, 390);
    call(p, "Emulation.setUserAgentOverride", OBJ(K("userAgent", S("Mozilla/5.0 (iPhone) Safari/605.1.15"))));
    reopen(p, "/?safari");
    expect_invite(p);
    see(p, "Add to Home Screen");
    see(p, "View More");
    CHECK(yyjson_mut_is_true(js(p, "!document.querySelector('[data-do=enable-alert]')")));
    capture(p, "install");
    later(p);
    // Safari should point to a Home Screen install once if a second session is registered.
    Str sid = digest(token());
    CHECK(RUN("INSERT INTO sessions VALUES(?,?,?)", TXT(sid), INT(0), INT(ms() + 60000)) == 1);
    CHECK(RUN("INSERT INTO devices VALUES('test-only',0,?,'{}',0)", TXT(sid)) == 1);
    // Clear on arrival so the previous page finishes its pagehide bookkeeping first.
    J *extra = call(p, "Page.addScriptToEvaluateOnNewDocument",
                    OBJ(K("source", S("localStorage.removeItem('pe-masa.alerts.0.browser')"))));
    reopen(p, "/?another");
    expect_invite(p);
    see(p, "Already have the sunflower icon?");
    later(p);
    call(p, "Page.removeScriptToEvaluateOnNewDocument", OBJ(K("identifier", S(str(extra, "identifier")))));
    js(p, "localStorage.setItem('pe-masa.alerts.0.browser',JSON.stringify({asked:1,seen:1}))");
    reopen(p, "/?another-again");
    no_invite(p);
    CHECK(RUN("DELETE FROM sessions WHERE digest=?", TXT(sid)) == 1);
    js(p, "localStorage.setItem('pe-masa.alerts.0.device','broken JSON')");
    J *setup =
        call(p, "Page.addScriptToEvaluateOnNewDocument",
             OBJ(K("source",
                   S("Object.defineProperty(navigator,'standalone',{value:true});"
                     "window.off='denied';Object.defineProperty(Notification,'permission',{get:()=>off});"
                     "Notification.requestPermission=async()=>new Promise(r=>window.resolveConsent=r)"))));
    size_phone(p, 320);
    reopen(p, "/?blocked");
    CHECK(yyjson_mut_is_true(js(p, "navigator.standalone&&Notification.permission==='denied'")));
    expect_invite(p);
    see(p, "Allow Notifications");
    capture(p, "blocked");
    tap(p, "retry-alerts");
    see(p, "still off");
    js(p, "window.off='default'");
    tap(p, "retry-alerts");
    see(p, "Turn on notifications");
    size_phone(p, 820);
    wait_ui(p, "document.querySelector('#sheet[open] .alert-invite') && "
               "document.querySelector('.alert-actions').getBoundingClientRect().bottom<=innerHeight+1");
    capture(p, "tablet");
    tap(p, "enable-alert");
    wait_ui(p, "window.resolveConsent");
    later(p);
    tap(p, "profile");
    tap(p, "settings");
    see(p, "Checking this device");
    CHECK(yyjson_mut_is_true(js(p, "!document.querySelector('[data-do=enable-alert]')")));
    js(p, "window.resolveConsent('default')");
    see(p, "Turn on notifications");
    no_invite(p);
    call(p, "Page.removeScriptToEvaluateOnNewDocument", OBJ(K("identifier", S(str(setup, "identifier")))));
    J *restricted = call(
        p, "Page.addScriptToEvaluateOnNewDocument",
        OBJ(K("source", S("Object.defineProperty(window,'localStorage',{get(){throw Error('disabled')}})"))));
    reopen(p, "/?restricted");
    expect_invite(p);
    later(p);
    reopen(p, "/?restricted-again");
    no_invite(p);
    call(p, "Page.removeScriptToEvaluateOnNewDocument",
         OBJ(K("identifier", S(str(restricted, "identifier")))));
    puts("PASS iPhone browser guide, other session, standalone recovery, 320/820px sizes, pending permission "
         "and restricted storage");
}
