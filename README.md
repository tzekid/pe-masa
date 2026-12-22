# pe masă

A private home planner for two people to share meals, chores and places to go.

Suggest menemen for dinner at seven. When you both agree, the eggs, tomatoes and peppers appear on your shared shopping list.

[**See the app**](https://pe-masa.plosca.ru/) · [Set up your own](docs/setup.md) · [Why C and SQLite?](docs/engineering.md)

[![Three views of the same dinner. Mara agrees to cook, checks the shopping list and starts a four-minute timer for the peppers.](tour/overview.png)](https://pe-masa.plosca.ru/)

If someone suggests a change, the last agreed plan stays on the calendar until the other person accepts. You can also [save a place](https://pe-masa.plosca.ru/#place-note), [plan a visit](https://pe-masa.plosca.ru/#outing) or [assign a task](https://pe-masa.plosca.ru/#today-task).

Write a recipe by hand or [turn a note or photo into a private draft](docs/using.md#keep-your-own-recipes). Cook it once, adjust the amounts and save it for both of you. On an [iPad](https://pe-masa.plosca.ru/#countertop), the checklist stays beside the current step.

## Run it for two people

You need a server and a domain with HTTPS. Each person signs in with a passkey. The [tour](https://pe-masa.plosca.ru/) uses fictional people and requires no account.

Give an assistant with access to your server this request, or follow the [setup guide](docs/setup.md) yourself.

```text
Install https://github.com/tzekid/pe-masa using docs/setup.md.
Ask for our permanent hostname, time zone and two display names.
Preserve existing sites. Keep private data outside the checkout
and leave optional integrations off. Verify HTTPS and signed-out
access. Show me how to issue setup links in my own terminal.
Never print private links or credentials in chat.
```

## Why C?

AI assistance made it practical to spend time on a small native server for just two people. The result uses one executable and SQLite. On the same VPS, the C server used less memory and spent less CPU time on household reads than the previous Go version. Writes varied. [Measurements and tradeoffs](docs/engineering.md)

*Pe masă* means “on the table” in Romanian. [MIT license](LICENSE) · [Credits](docs/credits.md)
