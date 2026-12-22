# Living with two profiles

### Plan a meal

Pick a day and suggest a dish, a serving time and who cooks. Choose **Together** if you both want to cook. Either person can suggest a different time. Only the recipient can accept. A replacement takes effect when accepted.

Five built-in dishes include 68 combinations. Nutrition values are estimates for the portion shown. Agreed built-in meals contribute quantities to the next seven days of groceries. Mark what you have at home and what you bought separately. Review pantry basics if you need oil, salt or pepper.

### Keep your own recipes

Choose **Recipes → Add**. Put one ingredient and one step per line. Include amounts in the ingredient text. A step like `8 min: Boil the pasta` gets a timer. Both people can open the recipe, leave notes and add its ingredients to Groceries. These handwritten amounts stay as text. You choose when to add them.

A household can keep 48 personal recipes. If one is already in your plans, save a copy to change it. Removing a recipe also removes its notes.

Use **Steps** while you cook. Timers and checkmarks stay in the current tab for up to 12 hours. Keep it open with sound on for the timer. On a keyboard use the left and right arrows to move between steps.

### Share tasks and places

Open **Lists → Tasks**. When you enter a task you can choose who takes it and when it’s due. Tap the saved task for other dates. Plans shows due and overdue items. A due date does not schedule an alarm.

In **Places**, save a name, an address, a map link or a pin. Use the slash key to search on a keyboard. A saved address is for directions. A place to visit can become an invitation. Choose **Suggest a day** to propose a time. Both people can reply before deciding.

To bring over Google Maps favourites, export a Saved CSV or Maps GeoJSON from [Google Takeout](https://takeout.google.com/). Import in batches of up to 20 places. Your browser reads the file and sends the selected names, links, addresses and coordinates.

### Choose what reaches your phone

On iPhone, [add the site to your Home Screen](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios) and open its sunflower icon. Tap **Turn on notifications** and allow the system prompt. You can send a test to just that device. The bell opens updates even if notifications are off.

**Not now** dismisses setup. If alerts stay off, the app offers setup on an eligible visit after three days away or a week of regular use. An active edit, a cooking timer or a shared link takes priority. Each browser remembers its own timing. Only an explicit tap sends a test.

To show agreed plans in Apple Calendar, open your profile, choose **Apple Calendar** and create your own private link. Copy it before closing the sheet. Use [Add Subscription Calendar](https://support.apple.com/en-us/102301) in Calendar. Anyone with the link can see your agreed plans and locations. Use the same settings to replace or disable it. The feed is read-only and Apple controls refresh timing.

### Where information goes

The server keeps the shared household in SQLite. Protect it and its backups. The service worker does not cache private pages. Drafts and cooking progress live in the tab. Browser storage holds reminder timing and the local alert preference.

- The push service receives encrypted messages for registered devices. Message text and task names stay out of notification previews. Showing meal details is optional.
- Place lookup sends a typed search to Photon. Resolving a short link contacts its map provider. Opening the optional map requests tiles from OpenStreetMap. Directions open the chosen provider.
- The [optional connections](connections.md) for a store or camera are off on a new installation.
