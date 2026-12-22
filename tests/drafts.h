// Substitute only the remote provider. The worker, storage, passkeys, page,
// other phone, version checks and publication are the production paths.
static Str fixture_picture;
static J *no_provider(bool art, J *request) {
    (void)art;
    (void)request;
    CHECK(false);
    return NULL;
}
static J *recipe_fixture(bool art, J *request) {
    if (art) {
        CHECK(!strstr(json(request), "private detail"));
        J *images = arr();
        push(images, OBJ(K("b64_json", S(fixture_picture))));
        return OBJ(K("data", images));
    }
    CHECK(eq(str(request, "model"), "gpt-6.3-astra") &&
          eq(str(get(request, "reasoning"), "effort"), "medium"));
    CHECK(!yes(request, "store") && !get(request, "tools"));
    Str material = json(get(request, "input"));
    CHECK(strstr(material, "private detail") && !strstr(material, "Mara"));
    if (strstr(material, "failed update"))
        return OBJ(K("rejected", B(true)));
    Str output =
        strstr(material, "Correction:")
            ? "{\"name\":\"Lemon rice\",\"minutes\":12,\"servings\":2,\"cue\":\"No cream. Take it off the "
              "heat before adding cheese.\","
              "\"parts\":[{\"item\":\"Cooked "
              "rice\",\"amount\":250,\"unit\":\"g\",\"food\":\"rice\",\"guess\":false},"
              "{\"item\":\"Lemon\",\"amount\":1,\"unit\":\"piece\",\"food\":\"lemon\",\"guess\":false},"
              "{\"item\":\"Parmesan\",\"amount\":30,\"unit\":\"g\",\"food\":\"parmesan\",\"guess\":true}],"
              "\"method\":[{\"title\":\"Heat the rice\",\"body\":\"Stir until steaming hot.\",\"minutes\":3},"
              "{\"title\":\"Finish off the heat\",\"body\":\"Stir in the lemon and cheese.\",\"minutes\":0}]}"
            : "{\"name\":\"Lemon rice\",\"minutes\":12,\"servings\":2,\"parts\":[],\"method\":[],"
              "\"question\":\"Is the rice weighed cooked or dry?\",\"options\":[\"Cooked\",\"Dry\"]}";
    J *items = arr(), *content = arr();
    push(content, OBJ(K("type", S("output_text")), K("text", S(output))));
    push(items, OBJ(K("type", S("message")), K("content", content)));
    return OBJ(K("status", S("completed")), K("output", items));
}
static void assisted_flow(Phone *x, Phone *y) {
    recipe_enabled = true;
    size_phone(x, 390);
    reopen(x, "/?assist#open=recipes");
    tap(x, "card-edit");
    see(x, "Make a draft");
    fill(x, "[name=source]", "250 g rice, a lemon and some parmesan. No cream. A private detail.");
    capture(x, "draft-capture");
    accept_dialog(x);
    see(x, "Preparing your draft");
    tap(x, "close");
    see(x, "Private drafts");
    CHECK(len(private_drafts(0)) == 1 && !len(private_drafts(1)));
    Str id = str(at(private_drafts(0), 0), "id");
    CHECK(yyjson_mut_is_true(
        js(y, "Promise.all(['/api/state','/api/drafts','/"
              "'].map(u=>fetch(u).then(r=>r.text()))).then(a=>!a.join('').includes('private detail'))")));
    CHECK(yyjson_mut_is_true(
        js(y, fmt("fetch('/api/drafts',{method:'POST',headers:{'Content-Type':'application/"
                  "json'},body:JSON.stringify({actor:1,action:'discard',id:'%s',version:1})}).then(r=>r."
                  "status===409)",
                  id))));
    CHECK(recipe_work(recipe_fixture));
    reopen(x, "/?question#open=recipes");
    tap(x, "draft-open");
    see(x, "Is the rice weighed cooked or dry?");
    capture(x, "draft-question");
    tap(x, "draft-answer");
    see(x, "Preparing your draft");
    CHECK(recipe_work(recipe_fixture));
    see(x, "Cook first");
    size_phone(x, 320);
    wait_ui(x, "document.querySelector('.inner').scrollWidth<=innerWidth && "
               "document.querySelector('.foot').scrollWidth<=innerWidth");
    capture(x, "draft-small");
    size_phone(x, 390);
    capture(x, "draft-ready");
    click(x, ".estimate");
    fill(x, "[data-prop=amount]", "45");
    accept_dialog(x);
    see(x, "45 g");
    CHECK(yyjson_mut_is_true(
        js(x, fmt("fetch('/api/drafts',{method:'POST',headers:{'Content-Type':'application/"
                  "json'},body:JSON.stringify({actor:0,action:'discard',id:'%s',version:1})}).then(r=>r."
                  "status===409)",
                  id))));
    tap(x, "draft-cook");
    see(x, "Start 3:00");
    tap(x, "k-start");
    wait_ui(x, "!document.querySelector('[data-do=k-plan],.cook-tabs .recipe-notes')");
    capture(x, "draft-cook");
    tap(x, "k-stop");
    tap(x, "k-next");
    tap(x, "k-finish");
    see(x, "After cooking");
    capture(x, "draft-after");
    fill(x, "[name=revision]", "failed update");
    tap(x, "draft-revise");
    see(x, "Preparing your draft");
    CHECK(recipe_work(recipe_fixture));
    see(x, "previous draft");
    see(x, "45 g");
    CHECK(!len(private_drafts(1)));
    tap(x, "draft-publish");
    see(x, "Making a cover");
    CHECK(!len(private_drafts(0)));
    CHECK(yyjson_mut_is_true(
        js(y, fmt("fetch('/api/"
                  "state').then(r=>r.json()).then(s=>s.book['card-%s'].needs.parmesan===45&&!JSON.stringify("
                  "s).includes('private detail')&&s.updates.filter(u=>u.target==='dish:card-%s').length===1)",
                  id, id))));
    fixture_picture = as_str(js(x, "document.createElement('canvas').toDataURL('image/jpeg').split(',')[1]"));
    CHECK(recipe_work(recipe_fixture));
    wait_ui(x, "document.querySelector('dialog img.dish')?.naturalWidth>0");
    see(x, "Generated cover");
    tap(x, "draft-cover");
    tap(x, "draft-remove");
    see(x, "Add a picture");
    tap(x, "draft-cover");
    tap(x, "draft-generate");
    see(x, "Making a cover");
    Str card = fmt("card-%s", id), late = str(recipe_by_id(card), "tag");
    tap(x, "draft-cover");
    js(x, "(async()=>{const f=document.querySelector('[name=dishPhoto]'),t=new "
          "DataTransfer(),c=document.createElement('canvas');c.width=1500;c.height=1000;t.items.add(new "
          "File([await new "
          "Promise(r=>c.toBlob(r))],'plate.png',{type:'image/png'}));f.files=t.files;f.dispatchEvent(new "
          "Event('change',{bubbles:true}))})()");
    wait_ui(x, "document.querySelector('#photo-picked img')?.naturalWidth===1440");
    accept_dialog(x);
    wait_ui(x, "document.querySelector('dialog img.dish')?.naturalWidth===1440");
    finish_picture(card, late, recipe_jpeg(fixture_picture, 300000));
    CHECK(eq(str(recipe_by_id(card), "cover"), "photo") && !recipe_work(recipe_fixture));
    reopen(y, "/?shared#open=recipes");
    wait_ui(y, fmt("document.querySelector('a[data-recipe=\"card-%s\"]').closest('article').querySelector('"
                   "img')?.naturalWidth===1440",
                   id));
    click(x, "dialog [data-do=card-edit]");
    tap(x, "card-remove");
    tap(x, "card-confirm");
    wait_ui(x, fmt("!document.querySelector('a[data-recipe=\"card-%s\"]')", id));
    {
        QUERY(q, "SELECT count(*) FROM recipe_covers");
        CHECK(next(q) && ci(q, 0) == 0);
    }
    puts("PASS private recipe question, edit, cook, shared publication, generated cover and real photo "
         "replacement");
    // Saving a plate should skip the image service altogether.
    tap(x, "card-edit");
    fill(x, "[name=source]", "private detail. Correction: use cooked rice");
    accept_dialog(x);
    see(x, "Preparing your draft");
    CHECK(recipe_work(recipe_fixture));
    see(x, "Cook first");
    Str plate = fmt("card-%s", str(at(private_drafts(0), 0), "id"));
    js(x, "(async()=>{const f=document.querySelector('[name=dishPhoto]'),t=new "
          "DataTransfer(),c=document.createElement('canvas');t.items.add(new File([await new "
          "Promise(r=>c.toBlob(r))],'dinner.png',{type:'image/png'}));f.files=t.files;f.dispatchEvent(new "
          "Event('change',{bubbles:true}))})()");
    see(x, "Your photo");
    tap(x, "draft-publish");
    wait_ui(x, "document.querySelector('dialog img.dish')?.naturalWidth===300");
    CHECK(!recipe_work(recipe_fixture));
    J *stored = recipe_by_id(plate);
    CHECK(eq(str(stored, "cover"), "photo"));
    I current = version(0, NULL);
    Str slot = fmt("%s/1", date_at(ms(), 6));
    J *offer = OBJ(K("id", S(plate)), K("time", S("12:45")), K("cook", N(1)),
                   K("version", N(num(stored, "version"))));
    save(0, OBJ(K("action", S("propose")), K("key", S(slot)), K("proposal", offer)), current++, 200);
    reopen(y, "/?pending#open=groceries");
    CHECK(yyjson_mut_is_true(js(y, "!document.querySelector('[data-item=parmesan]')")));
    save(1, choice(slot), current++, 200);
    reopen(y, "/?agreed#open=groceries");
    wait_ui(y, "document.querySelector('[data-item=parmesan]')?.innerText.includes('30 g') && "
               "document.querySelector('[data-item=rice]') && document.querySelector('[data-item=lemon]')");
    capture(y, "draft-groceries");
    save(0, OBJ(K("action", S("cancel")), K("key", S(slot))), current++, 200);
    save(1, OBJ(K("action", S("card.remove")), K("id", S(plate)), K("version", N(num(stored, "version")))),
         current++, 200);
    puts("PASS failed revision retains edits, late cover ignored, own photo skips generation, groceries wait "
         "for agreement");
    // A restart never repeats a potentially billed call. Neither a full
    // budget nor switching to the manual form should publish the input.
    CHECK(RUN("INSERT INTO recipe_drafts(id,actor,version,state,source,scan,dish,updated) "
              "VALUES(?,0,1,'running','Original note','','{}',?)",
              TXT(id), INT(ms())) == 1);
    CHECK(recover_recipes() && !recipe_work(no_provider));
    CHECK(eq(str(at(private_drafts(0), 0), "state"), "failed"));
    RUN("INSERT OR REPLACE INTO recipe_usage VALUES(?,5000000)", TXT(stamp(time(NULL), "%Y-%m", true)));
    reopen(x, "/?interrupted#open=recipes");
    tap(x, "draft-open");
    see(x, "Interrupted");
    accept_dialog(x);
    see(x, "Preparing your draft");
    CHECK(recipe_work(no_provider));
    see(x, "allowance is used up");
    tap(x, "draft-manual");
    see(x, "Original note");
    CHECK(yyjson_mut_is_true(js(x, "!document.querySelector('[name=directions]').value")));
    tap(x, "close");
    tap(x, "draft-open");
    tap(x, "draft-discard");
    tap(x, "draft-delete");
    wait_ui(x, "!document.querySelector('[data-do=draft-open]')");
    CHECK(!len(private_drafts(0)));
    puts("PASS interrupted jobs and exhausted allowance never call the provider, notes stay private in "
         "manual entry");
}
