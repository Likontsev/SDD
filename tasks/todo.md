# Tasks: Process Specification для SOP - V2, модуль `process-spec`

Spec: `spec/SPEC-process-spec.md` · Plan: `tasks/plan.md`

Общая команда тестов: `node --test skills/SOP/scripts/`
Проверка плагина: `claude plugin validate .`
Каждая задача готова, когда выполнены её критерии и разделы Correctness и Quality из `skills/SDD/references/definition-of-done.md`. Тексты пишутся без длинного и среднего тире, только с дефисом «-». Прежние 42 теста `sop-check.test.mjs` не правятся ни в одной задаче.

## Phase 1: Снимок и формат

### Task 1: `buildSnapshot` в `sop-check.mjs`

**Description:** Чистая функция `buildSnapshot(model, processId)` возвращает снимок пула: `pool`, `lanes`, `participants`, `elements`, `message_flows` с полями из раздела «Architecture Decisions» плана. Обход повторяет `collectModel`. Функция экспортируется из `sop-check.mjs`, поведение `sop-check` не меняется.

**Acceptance criteria:**
- [x] Для каждого из семи изменений раздела 7 ТЗ (название, исполнитель, новая развилка, порядок, новое событие ошибки, новый входной документ, удалённая задача) есть тест на паре моделей: снимки отличаются ровно в поле, которое это изменение описывает (спецификация, критерий 3).
- [x] Модель с `dataObject`, `dataStore` и задачей в ветке развилки, которая их читает и пишет, даёт в снимке оба элемента данных и `data_inputs`/`data_outputs` у задачи. Других пулов в `elements` нет, они есть в `participants`. В `message_flows` только потоки, которые касаются пула.
- [x] Снимок эталона `refund_process.json` содержит все элементы пула `shop`, включая пути граничных событий и их `next`. Два вызова дают одинаковый `JSON.stringify`.

**Verification:**
- [x] `node --test skills/SOP/scripts/` зелёный, 42 прежних теста без правок

**Dependencies:** нет

**Files likely touched:**
- `skills/SOP/scripts/sop-check.mjs`
- `skills/SOP/scripts/process-snapshot.test.mjs` (новый; модели с данными пишутся в тесте, эталон не меняется)

**Estimated scope:** M

### Task 2: CLI `process-snapshot.mjs`

**Description:** `node process-snapshot.mjs <SOP.md>` читает SOP и модель (те же правила чтения и коды 2, что у `sop-check`), сверяет хэш модели с `bpmn_sha256` SOP и пишет рядом с SOP `<имя>.process.json`: снимок и ключи `process_id`, `bpmn`, `bpmn_sha256`. Остальные поля файла сохраняет, файла нет - создаёт с пустыми `facts` и `questions`. Канонический вид: отступ 2, LF, порядок ключей из плана.

**Acceptance criteria:**
- [x] Два запуска на одной модели дают побайтно одинаковый файл, в том числе после того, как файл переписан с другим отступом и CRLF. Факты, вопросы, `level` и незнакомые ключи сохраняются (критерий 2).
- [x] Хэш модели не совпадает с SOP: файл не меняется (сравнение байтов до и после), код 1, сообщение без значений из файлов.
- [x] Код 2 без стека: нет SOP, нет модели, сломан front matter, модель не JSON или больше 5 МБ, в модели нет пула с `process_id`, существующий `process.json` не разбирается как JSON (файл тогда не перезаписывается).

**Verification:**
- [x] `node --test skills/SOP/scripts/` зелёный
- [x] Ручная проверка: запуск на копии эталона во временной папке создаёт `refund_process.process.json`

**Dependencies:** Task 1

**Files likely touched:**
- `skills/SOP/scripts/process-snapshot.mjs` (новый)
- `skills/SOP/scripts/process-snapshot.test.mjs`

**Estimated scope:** S

### Task 3: формат, эталон, абзац в шаблоне

**Description:** `skills/SOP/references/process-spec.md` описывает файл: все поля верхнего уровня, поля снимка, перечисления `kind`, статусов факта и вопроса, `block`, `level`, допустимые `about`, кто какое поле пишет, связь четырёх меток SOP с файлом. Эталон `refund_process.process.json` рядом с эталонным SOP: снимок записан `process-snapshot.mjs`, факты соответствуют пяти меткам `[проверить]` эталонного SOP, вопросы - его пунктам «Не определено». В шаблоне SOP абзац о спутнике и ссылка на формат, машинно-читаемые части шаблона не меняются.

**Acceptance criteria:**
- [x] `process-spec.md` содержит каждое поле и перечисление, которое проверяют задачи 4-5, и таблицу «метка SOP → место в файле» (критерий 1).
- [x] Эталон создан запуском `process-snapshot.mjs` (снимок не правлен руками), второй запуск его не меняет. Факты и вопросы проходят правила задачи 5 (проверяется после задачи 5, до неё - вручную по `process-spec.md`).
- [x] В `sop-template.md` изменился только текст вне раздела «Машинно-читаемые части», эталонный SOP и модель побайтно прежние.

**Verification:**
- [x] `node --test skills/SOP/scripts/` зелёный
- [x] `git diff --stat` не показывает `refund_process.md` и `refund_process.json`

**Dependencies:** Task 2

**Files likely touched:**
- `skills/SOP/references/process-spec.md` (новый)
- `skills/SOP/references/example/refund_process.process.json` (новый)
- `skills/SOP/references/sop-template.md`

**Estimated scope:** M

## Checkpoint: Снимок и формат
- [x] `node --test skills/SOP/scripts/` зелёный, 42 прежних теста без правок
- [x] Человек посмотрел `process-spec.md` и эталон и одобрил формат снимка

## Phase 2: Проверка

### Task 4: `sop-check` - файл, ключи, снимок, данные

**Description:** `checkFile` ищет `process.json` рядом с SOP (путь выводится из пути SOP). Нет файла - код прежний и одно предупреждение. Есть - проверки по спецификации: файл обычный, до 5 МБ, JSON, `format` известен (иначе код 2); `process_id`, `bpmn`, `bpmn_sha256` совпадают с front matter (иначе код 1 «process.json отстаёт от SOP: <ключ>»); при совпадении хэша модели с SOP снимок равен `buildSnapshot` текущей модели (иначе код 1 с id расходящихся элементов или именем части). `dataObject` и `dataStore` становятся известными типами `collectModel`.

**Acceptance criteria:**
- [x] Эталон: код 0, stdout `OK`, stderr пуст. SOP без `process.json`: код 0 и ровно одно предупреждение. 42 прежних теста без правок (критерий 5).
- [x] Чужой `process_id`, отставший `bpmn_sha256`, изменённый элемент снимка: код 1, в выводе ключ или id. Каталог вместо файла, файл больше 5 МБ, не JSON, неизвестный `format`: код 2 без стека (критерий 4).
- [x] Модель с `dataObject` и `dataStore` проверяется без предупреждения о неизвестном типе. Метка-строка, вписанная в значения `process.json`, не появляется ни в stdout, ни в stderr.

**Verification:**
- [x] `node --test skills/SOP/scripts/` зелёный

**Dependencies:** Task 3

**Files likely touched:**
- `skills/SOP/scripts/sop-check.mjs`
- `skills/SOP/scripts/sop-check.test.mjs` (только новые тесты в конце файла)

**Estimated scope:** M

### Task 5: `sop-check` - факты и вопросы

**Description:** Правила содержания: каждый `about` - `process` или допустимый id снимка; `kind`, статус факта, статус вопроса, `block` и `level` из перечислений `process-spec.md`; id фактов и вопросов уникальны; факт `владелец` ссылается в `source` на вопрос со статусом `answered`. Каждое нарушение - строка с id факта или вопроса, код 1.

**Acceptance criteria:**
- [x] Для каждого правила есть тест на сломанной копии эталонного `process.json`: код 1 и id в выводе (критерий 4).
- [x] Эталонный `process.json` проходит все правила, код 0.
- [x] Значения `value`, `text`, `answer`, `closes` в вывод не попадают (тест с меткой).

**Verification:**
- [x] `node --test skills/SOP/scripts/` зелёный

**Dependencies:** Task 4

**Files likely touched:**
- `skills/SOP/scripts/sop-check.mjs`
- `skills/SOP/scripts/sop-check.test.mjs`

**Estimated scope:** S

## Phase 3: Агент и скилл

### Task 6: агент `sop-writer` ведёт факты и вопросы

**Description:** Агент читает прежний `process.json`, если он есть, и пишет в него `format`, `level`, `facts` и `questions` по `process-spec.md`. Ответ владельца приходит с id вопроса: вопрос становится `answered` (или `skipped` на «не знаю» и «пропустить») с ответом и датой, по ответу появляется факт `владелец` со ссылкой на вопрос. Номера существующих вопросов не меняются, новые продолжают нумерацию. `snapshot`, `process_id`, `bpmn`, `bpmn_sha256` в файле агент не трогает. Блок «Пробелы и вопросы» в ответе показывает id вопросов.

**Acceptance criteria:**
- [x] В `agents/sop-writer.md` есть: чтение и запись `process.json`, правило постоянных id, обработка ответа по id, запрет трогать снимок и ключи скрипта, id вопросов в возвращаемом блоке.
- [x] Метки в тексте SOP согласованы с файлом: каждый `[владелец]` и `[проверить]` - факт, каждый «Не определено» - открытый вопрос (по таблице `process-spec.md`).
- [x] Инструменты агента прежние (Read, Write, Edit, Glob, Grep).

**Verification:**
- [x] `claude plugin validate .` без ошибок
- [x] Ручная проверка: текст агента не противоречит `process-spec.md` и шаблону

**Dependencies:** Task 3. Можно параллельно с задачами 4-5.

**Files likely touched:**
- `agents/sop-writer.md`

**Estimated scope:** S

### Task 7: скилл `SOP`

**Description:** В `skills/SOP/SKILL.md`: агенту передаются только новые ответы в виде `Q<n> - <ответ>`; после каждого вызова агента (шаги `draft_sop` и `fix_mismatches`) и до `sop-check` запускается `process-snapshot` с разбором кода (0 - дальше, 1 - новый хэш и агент в режиме «обновить», 2 - показать человеку); уровень берётся из `process.json`, если файл есть, иначе как в V1; на `review_draft` открытые вопросы и `[проверить]` берутся из файла; перед удалением `process.json` скилл спрашивает.

**Acceptance criteria:**
- [x] Блок входов агента содержит ответы с id вопросов вместо полного списка ответов (критерий 6, часть про «только новый ответ»).
- [x] Порядок агент → `process-snapshot` → `sop-check` и разбор трёх кодов `process-snapshot` описаны явно; предел трёх исправлений из V1 сохранён.
- [x] Границы скилла дополнены пунктами спецификации: снимок пишет только скрипт, удаление `process.json` - сначала спросить.

**Verification:**
- [x] `claude plugin validate .` без ошибок

**Dependencies:** Task 2, Task 5, Task 6

**Files likely touched:**
- `skills/SOP/SKILL.md`

**Estimated scope:** S

## Checkpoint: Проверка, агент и скилл
- [x] `node --test skills/SOP/scripts/` зелёный, `sop-check` на эталоне - 0
- [x] `claude plugin validate .` без ошибок

## Phase 4: Прогон и выпуск

### Task 8: сквозной прогон и выпуск 0.5.0

**Description:** Во временной папке-проекте скилл на модели возврата денег создаёт SOP и `process.json`, затем второй проход с одним ответом владельца. Результат в репозиторий не коммитится, он описывается в итоге ревью. Затем версия плагина 0.5.0, одна строка о `process.json` в README и запись в `skills/SDD/SOURCE.md`.

**Acceptance criteria:**
- [x] Первый проход: SOP и `process.json` созданы, `sop-check` - 0. Второй проход: вопрос с ответом стал `answered`, появился факт `владелец` со ссылкой на него, id остальных вопросов не изменились, агенту передан только новый ответ (критерий 6).
- [x] `plugin.json` - `0.5.0`, в README одна новая строка о `process.json`, в `SOURCE.md` запись о версии 0.5.0 (критерий 7).
- [x] Если агент в сессии старый (определения не перечитаны), это сказано в отчёте и прогон повторён одним из способов из рисков плана.

Примечание к критерию 6: прогон шёл через `general-purpose` по тексту `agents/sop-writer.md` (зарегистрированный агент в сессии был старый). То, что агенту ушёл только новый ответ, держится на входе, который собрал скилл. После ревью менялся разбор кода 1 в `run_check`, сквозной прогон после этого не повторялся. Ревьюеры проверяли этот путь пробами скриптов на копиях эталона.

**Verification:**
- [x] `claude plugin validate .` без ошибок
- [x] `node --test skills/SOP/scripts/` зелёный

**Dependencies:** Task 7

**Files likely touched:**
- `.claude-plugin/plugin.json`
- `README.md`
- `skills/SDD/SOURCE.md`

**Estimated scope:** S

## Checkpoint: Complete
- [x] Все 7 критериев спецификации выполнены, Definition of Done соблюдён
- [x] Ревью `sdd:sdd-reviewer` на итоговом ref, ось безопасности через `security-audit`; Critical и required закрыты, Optional и Nit исправлены или внесены в «Out of Scope» спецификации
- [x] Итог внесён в `spec/SPEC-sop.md` (таблица трассировки BPMN), дельта получает `Status: implemented`
- [ ] Push в `main` с согласия пользователя после проверки на секреты и личную почту
