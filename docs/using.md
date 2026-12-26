# Living with two profiles

### Plan a meal

Pick a day and suggest a dish, a serving time and who cooks. Choose **Together** if you both want to cook. Either person can suggest a different time. Only the recipient can accept. A replacement takes effect when accepted.

Five built-in dishes include 68 combinations. Nutrition values are estimates for the portion shown. Agreed built-in meals contribute quantities to the next seven days of groceries. Mark what you have at home and what you bought separately. Review pantry basics if you need oil, salt or pepper.

### Shop with patchy reception

Open **Lists → Groceries** before going into the shop. You can keep checking off purchases if you lose signal. Items under **Waiting to sync** are still on this device. Keep the app open or return to it when you have reception. If the plan changes or someone else buys the same thing, check the amount already recorded. Add your purchase only if it was a separate purchase. Choose **Keep current amount** if the list already includes it.

A fresh launch needs a connection. To take a separate copy with you, use **Share list** or **Copy**. Both leave out items already in your cart.

### Keep your own recipes

Choose **Recipes → Add**. To write by hand, put one ingredient or step per line. A step like `8 min: Boil the pasta` gets a timer. Handwritten amounts stay as text. Choose when to add them to Groceries.

With [recipe drafts enabled](connections.md#recipe-drafts), type, dictate or photograph a recipe and choose **Make a draft**. You can leave while it’s preparing. Find it again under **Private drafts**. Check suggested amounts marked ≈ and review the steps. Tap an amount to edit it or describe a change in your own words.

**Cook first** lets you try the recipe privately. **Save for both** adds it to the shared cookbook and sends the usual update. Choose **My photo** to use your own picture, or clear the cover checkbox to skip the picture. Your original note and scan stay out of the shared recipe.

When you agree on a meal, matched ingredients count toward Groceries. Open the recipe to add any extras. Nutrition estimates appear only for dishes with a complete set of supported quantities.

A household can keep 48 personal recipes. If one is already in your plans, save a copy to change it. Removing a recipe also removes its notes.

Use **Steps** while you cook. Swipe across the instructions or use the arrow keys to change steps. In the Home Screen app you can resume on the same device for up to 12 hours. The share button on Ingredients sends the recipe without your conversation.

Start a timer for a timed step. Keep the app open with sound on for the chime. With notifications connected, tap **Alert me** to get a reminder on this device when the timer ends. **Alert set** means the server saved it. Tap again to cancel. A locked phone needs a connection, and delivery can be delayed. Use the Clock app if precise timing matters.

### Share tasks and places

Open **Lists → Tasks**. Type a task and press Done or Return. You can paste several tasks, one per line. The first suggestion is **Me · Today**. After you add a task, the app remembers your choices across devices. **Today** and **Tomorrow** always follow the household’s date.

Both people see all tasks. Adding one for yourself skips the alert. Assigning a batch to the other person sends one update. Use the filter beside **Shared tasks** to see who’s doing what.

Check off due tasks from **Plans** or tap **Plan → Add a task** for a particular day. Editing a task or adding one from Plans leaves your quick-entry choices alone. A due date does not schedule an alarm.

In **Places**, save a name, an address, a map link or a pin. Use the slash key to search on a keyboard. A saved address is for directions. A place to visit can become an invitation. Choose **Suggest a day** to propose a time. Both people can reply before deciding.

To share a location, open the place and tap the share icon. Your notes, tags and replies stay private.

To send a Maps link into pe masă, create an [Apple Shortcut](https://support.apple.com/en-ca/guide/shortcuts/apdaf74d75a5/ios) that receives URLs from the share sheet. Use **URL Encode** on the shortcut input. In **Text**, put the encoded result immediately after `https://home.example.org/#save-place=`, using your own hostname. Pass the text to **Open URLs**. This can open Safari and ask you to sign in. Review the draft before saving it for both people.

To bring over Google Maps favourites, export a Saved CSV or Maps GeoJSON from [Google Takeout](https://takeout.google.com/). Import in batches of up to 20 places. Your browser reads the file and sends the selected names, links, addresses and coordinates.

### Choose what reaches your phone

On iPhone, [add the site to your Home Screen](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios) and open its sunflower icon. Tap **Turn on notifications** and allow the system prompt. You can send a test to just that device. The bell opens updates even if notifications are off.

**Not now** dismisses setup. If alerts stay off, the app offers setup on an eligible visit after three days away or a week of regular use. An active edit, a cooking timer or a shared link takes priority. Each browser remembers its own timing. Only an explicit tap sends a test.

To show agreed plans in Apple Calendar, open your profile, choose **Apple Calendar** and create your own private link. Copy it before closing the sheet. Use [Add Subscription Calendar](https://support.apple.com/en-us/102301) in Calendar. Anyone with the link can see your agreed plans and locations. Use the same settings to replace or disable it. The feed is read-only and Apple controls refresh timing.

### Where information goes

The server keeps household data and profile-specific recipe drafts in SQLite. Protect it and its backups. The service worker caches no private pages. Unsent replies stay in the tab. The Home Screen app can restore pending purchases, cooking positions, checkmarks and timer deadlines for up to 12 hours on the same sign-in. Your browser also remembers the last list you chose, reminder timing and notification preferences.

- The push service receives encrypted messages for registered devices. Message text and task names stay out of notification previews. Showing meal details is optional.
- Place lookup sends a typed search to Photon. Resolving a short link contacts its map provider. Opening the optional map requests tiles from OpenStreetMap. Directions open the chosen provider.
- The [optional connections](connections.md) for a store or camera are off on a new installation.

## From shopping to cooking

Pin up to five household favourites in Recipes. Cook again shows recent agreements. A dish with measured ingredients also has **Add ingredients to groceries**. This adds one portion of the recipe to the shared list without asking anyone to agree to a date. If you both choose that dish for a meal, the agreement takes over that request. A second agreement counts as a second meal.

When you finish cooking an agreed recipe, choose the right meal and check the amounts you used. **Update groceries** takes from the amounts already at home first, then from purchases. The unticked ingredients stop contributing to that meal too. Pantry basics are left alone. If you added ingredients without planning a meal, the same check removes that shopping request. Use Undo immediately if needed. If you used other ingredients, mark the meal cooked without taking anything out of stock. You can undo from the plan. If someone has since changed the amounts, confirm that you want to restore the meal and keep the latest counts. You can also choose **Mark as cooked** on today’s plan, or check yesterday’s usage in Groceries. If you cook without a plan you can also update any measured ingredients already on hand.

**Add purchase** records what you just bought. Tap the circle to buy exactly what’s missing, or tap the ingredient name to enter a different amount. Use **+1 pack** when the size matches. If you have five eggs recorded and buy ten, the list shows fifteen. Earlier meal checks stay open.

**Count at home** replaces the total. If you count ten eggs in the fridge, enter ten. Use **None left** for zero. **Save current count** settles earlier checks for that ingredient across all dinners. You can find items under **Covered & extra** or **Awaiting a check** when there’s nothing left to buy. You can keep oils, sumac and paprika as pantry basics if you always have them.

**Check what’s left** appears when a meal passes without a cooking update. For a single meal, enter how much you used or tap **Nothing used · keep everything**. For several meals, uncheck any you skipped. Choose **Adjust** to change amounts for one dish, then **Apply to review** to return to the list. If you ran out of salt and pepper, uncheck **Still have some**. The app marks it as used up once, even if you do this for two meals. Review the totals before saving. If the planned meals needed more than you had then, the estimates leave newer purchases alone. When you adjust the amounts, you can choose to include newer purchases if you used them. One **Undo** restores the whole group.

**Saved amounts** stays separate from meal checks. Tap **Keep** to keep an earlier count, type what remains, or leave zero if you used it up. Purchases made while that check was open stay separate. A new or replacement recipe can trigger this check for purchases from three or more days ago. Other saved counts come up after a week or if undated, when a recipe needs them. These reminders do not measure freshness. Both cooks see your answer and you can undo it immediately.

For a handwritten recipe, review the lines in Groceries and tap **Add** to put them on the list, or **Have everything** to dismiss the reminder for that meal. Those lines stay on the list even if the meal is cancelled. Tap one to edit or remove it.

If dinner moves, use **Time or day** on the agreed meal and suggest another day. Your original meal stays on the calendar until the other cook agrees. Accepting moves the meal and keeps your purchases. Tap **Undo** right away if you accepted by mistake. Unrelated list taps can still go through. A later plan change can prevent reopening the suggestion.

Adding a bought item again reopens its line. **Clear bought extras** removes completed manual additions, leaving ingredient counts alone. Use Undo immediately if needed. For a repeating task, open it and choose daily or weekly. Checking it moves it to the next date without filling the list with missed weeks.
