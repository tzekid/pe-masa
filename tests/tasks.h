// Two signed-in people, separate defaults, one shared list.
static void task_journey(Phone *x, Phone *y) {
    reopen(x, "/?tasks#open=tasks");
    reopen(y, "/?tasks#open=tasks");
    size_phone(x, 390);
    size_phone(y, 820);
    // The earlier walk was for either person. The other profile hasn't added a task yet.
    wait_ui(x, "document.querySelector('[data-do=assign][data-value=\"2\"][aria-pressed=true]')");
    click(x, "[data-do=assign][data-value='0']");
    wait_ui(y, "document.querySelector('[data-do=assign][data-value=\"1\"][aria-pressed=true]')");
    I rev = version(0, NULL);
    js(x, "document.querySelector('[name=quick]').focus()");
    fill(x, "[name=quick]", "Return the library books");
    js(x, "document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
    see(x, "Return the library books");
    wait_ui(x, "document.activeElement.name==='quick'&&!document.activeElement.value");
    // An iPhone can send Shift with its on-screen Done key.
    js(x, "Object.defineProperty(visualViewport,'height',{configurable:true,value:390});"
          "visualViewport.dispatchEvent(new Event('resize'))");
    fill(x, "[name=quick]", "Pick up a parcel\nWater the basil");
    js(x, "document.activeElement.dispatchEvent(new "
          "KeyboardEvent('keydown',{key:'Enter',shiftKey:true,bubbles:true,cancelable:true}))");
    wait_ui(x, "document.activeElement.name==='quick'&&!document.activeElement.value");
    js(x, "delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'))");
    see(y, "Water the basil");
    see(y, "Pick up a parcel");
    {
        QUERY(q, "SELECT count(*) FROM updates WHERE rev>?", INT(rev));
        CHECK(next(q) && ci(q, 0) == 0);
    }
    CHECK(version(0, NULL) == rev + 2);
    capture(y, "tasks-household");
    click(x, "[data-do=assign][data-value='1']");
    click(x, "[data-do=deadline][data-value=tomorrow]");
    fill(x, "[name=quick]", "Book a table\nCall the bakery");
    click(x, "#quickAdd button");
    see(y, "Call the bakery");
    CHECK(yyjson_mut_is_true(
        js(y, "fetch('/api/state').then(r=>r.json()).then(s=>s.updates.some(u=>u.title==='Mara assigned you "
              "2 tasks'))")));
    {
        QUERY(q, "SELECT count(*) FROM updates WHERE rev>?", INT(rev));
        CHECK(next(q) && ci(q, 0) == 1);
    }
    reopen(x, "/?again");
    tab(x, "Lists");
    see(x, "Shared tasks");
    wait_ui(x, "document.querySelector('[data-do=assign][data-value=\"1\"][aria-pressed=true]')&&"
               "document.querySelector('[data-do=deadline][data-value=tomorrow][aria-pressed=true]')");
    capture(x, "tasks-repeat");
    fill(x, "[name=taskFilter]", "0");
    fill(x, "[name=quick]", "Book a haircut");
    click(x, "#quickAdd button");
    wait_ui(x, "document.querySelector('[name=taskFilter]').value==='0'&&document.querySelector('#status "
               "button')?.textContent==='Show'&&!document.querySelector('.tasks').innerText.includes('Book a "
               "haircut')");
    click(x, "#status button");
    see(x, "Book a haircut");
    size_phone(x, 320);
    wait_ui(x, "document.body.scrollWidth<=innerWidth");
    capture(x, "tasks-small");
    size_phone(x, 390);
    click(x, "[data-do=assign][data-value='0']");
    click(x, "[data-do=deadline][data-value=today]");
    fill(x, "[name=quick]", "Collect the flowers");
    click(x, "#quickAdd button");
    wait_ui(x, "document.querySelector('.tasks')?.innerText.includes('Collect the flowers')");
    reopen(x, "/?self#open=tasks");
    wait_ui(x, "document.querySelector('[data-do=assign][data-value=\"0\"][aria-pressed=true]')&&"
               "document.querySelector('[data-do=deadline][data-value=today][aria-pressed=true]')");
    click(x, ".tasks .list-row .details");
    tap(x, "edit-due");
    click(x, "[data-do=edit-due]:nth-child(2)");
    capture(x, "tasks-edit");
    accept_dialog(x);
    wait_ui(x, "!document.querySelector('dialog[open]')");
    CHECK(yyjson_mut_is_true(js(
        x,
        "fetch('/api/"
        "state').then(r=>r.json()).then(s=>s.taskDefaults.when==='today'&&s.taskDefaults.who===0&&s.tasks."
        "find(t=>t.text==='Collect the flowers').due===s.tasks.find(t=>t.text==='Call the bakery').due)")));
    tab(x, "Today");
    click(x, ".day-focus [data-do=task-tick]");
    see(x, "Task complete");
    tap(x, "undo");
    see(x, "Reopened");
    tap(x, "plan");
    tap(x, "add-for-day");
    fill(x, "[name=entry]", "Pay the deposit");
    accept_dialog(x);
    see(y, "Pay the deposit");
    CHECK(yyjson_mut_is_true(js(y, "fetch('/api/state').then(r=>r.json()).then(s=>!s.taskDefaults)")));
    puts("PASS repeated task entry, batch handoff, silent self-add, independent preferences, edit dates and "
         "Today undo");
}
static void task_dates(void) {
    // Europe/Berlin changes to summer time during this weekend.
    I t = civil("2026-03-28", "23:59") * 1000;
    for (int i = 0; i < 2; i++) {
        J *entry = OBJ(K("text", S("Tidy the desk")), K("who", N(0)), K("when", S("today")));
        J *fields = OBJ(K("action", S("add-task")), K("kind", S("tasks")), K("actor", N(0)),
                        K("entry", entry), K("revision", N(version(0, NULL))));
        Request req = {.actor = 0, .now = t + i * 120000, .in = fields};
        CHECK(change(&req) == 200);
        J *items = get(req.out, "tasks");
        CHECK(eq(str(at(items, len(items) - 1), "due"), i ? "2026-03-29" : "2026-03-28"));
    }
    I rev = version(0, NULL);
    J *bad = OBJ(K("text", S(fmt("Valid\n%0121d", 0))), K("who", N(1)), K("when", S("tomorrow")));
    save(0, OBJ(K("action", S("add-task")), K("kind", S("tasks")), K("entry", bad)), rev, 422);
    CHECK(version(0, NULL) == rev);
    puts("PASS relative tasks cross Berlin midnight and invalid batches roll back completely");
}
