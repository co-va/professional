# Professional boundary

> **07.12.2026 — действующий контракт цены:** [Карточка, история закупки, себестоимость](https://github.com/co-va/core/blob/staging/BUSINESS_ARCHITECTURE.md). Карточка не является самостоятельным источником цены; ручная цена — факт единой датированной истории. Professional владеет бизнес-логикой. Старые требования о независимой базовой цене карточки и расчёте в Core отменены.


> **07.12.2026 — обязательное решение владельца для каждого нового чата:** [BUSINESS_ARCHITECTURE.md — актуальная граница Core/Professional и порядок продолжения](https://github.com/co-va/core/blob/staging/BUSINESS_ARCHITECTURE.md). Прикладная бизнес-логика Professional, в том числе склад и себестоимость, переносится в Professional; Core — общая платформа и хранение фактов. Старые указания об обратном исторические. Не выпускать в main до отдельного решения владельца. Не начинать заново.


This repository is the standalone Professional application and its owned Public Booking guest surface.

Included:
- Professional-owned server runtime in `backend/`, tested in isolation until the complete inventory cutover. No public business route is switched yet.
- Professional Journal and workspace runtime.
- Profile, People, Time/Timetable, Service, Finance, Inventory, Loyalty, Settings, Notifications and Chat.
- Professional Online Booking settings/link management.
- Public Booking guest runtime.
- Shared UI and shared domain modules required by these surfaces.

Explicitly excluded:
- End-user/User Journal runtime and markers.
- User/Account application runtime.
- Admin UI.
- Landing UI.
- Legacy/compat/bridge runtime.
- Dead or unreachable runtime files.
- Migration/extraction tooling from `co-va/core`.

`co-va/professional` is maintained as an independent application repository. `co-va/core` is not a source-code or build dependency; its platform API and database remain the data boundary. Do not copy the Core application server into Professional.
