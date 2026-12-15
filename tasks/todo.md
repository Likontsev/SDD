# Tasks: SOP по BPMN - V1

Spec: `spec/SPEC-sop.md` · Plan: `tasks/plan.md`

Общая команда тестов: `node --test skills/SOP/scripts/`
Проверка плагина: `claude plugin validate .`
Каждая задача считается готовой, когда выполнены её критерии и разделы Correctness и Quality из `skills/SDD/references/definition-of-done.md`. Тексты пишутся без длинного и среднего тире, только с дефисом «-».

## Phase 1: Формат и проверка

## Task 1: Шаблон SOP и эталон для модели возврата денег

**Description:** Зафиксировать формат SOP, на который опираются агент и скрипт. Шаблон пересказывает нужные части ТЗ: раздел 2 (оговорки про ISO), разделы 4.1-4.15, 14 пунктов п. 4.8, уровни 1 и 2, метки статуса фактов, шесть приоритетов вопросов, чек-лист смысловых правил 3, 4, 5, 7 и 10. Эталон - заполненный SOP уровня 2 для модели возврата денег из `skills/SDD/references/bpmn.md`. Всё, чего нет в модели, в эталоне помечено `[не определено]`, ответов владельца в нём нет.

**Acceptance criteria:**
- [x] В шаблоне описаны машинно-читаемые части: front matter (`sop_id`, `process_id`, `version`, `status`, `owner`, `bpmn`, `bpmn_sha256`), заголовки операций `### <bpmn-id> - <название>`, строки с `` `<bpmn-id>` `` в начале в разделах «Условия принятия решений» и «Результаты процесса»; есть оговорки про ISO 10013 и ISO 9001 (критерий 8 спецификации).
- [x] `refund_process.json` совпадает с JSON-примером из `bpmn.md`. В эталоне `refund_process.md` записаны `sop_id: SOP-refund_process` и `status: Draft`, в `bpmn_sha256` стоит верный хэш (LF). У `review_request` и `refund_manually` есть все 14 пунктов, у системных задач по одной строке. Есть `approved_gw`, `refunded`, `rejected`, `escalated`, а в таблице SLA у `review_request` указано «24 ч `[BPMN]`».
- [x] В эталоне ни одного утверждения без метки, ни одного факта сверх модели (критерий 3).

**Verification:**
- [x] Хэш: `node -e "const c=require('crypto'),f=require('fs');console.log(c.createHash('sha256').update(f.readFileSync(process.argv[1],'utf8').replace(/\r\n/g,'\n')).digest('hex'))" skills/SOP/references/example/refund_process.json` совпадает с front matter
- [x] `grep -cF '—'` и `grep -cF '–'` по трём файлам дают 0
- [x] Ручная сверка эталона с моделью по списку id

**Dependencies:** None

**Files likely touched:**
- `skills/SOP/references/sop-template.md`
- `skills/SOP/references/example/refund_process.json`
- `skills/SOP/references/example/refund_process.md`

**Estimated scope:** S (3 файла)

## Task 2: Скрипт `sop-check` по TDD

**Description:** Механическая проверка пары модель и SOP по правилам 1, 2, 6, 8, 9 этапа 5 ТЗ. Вызов: `node skills/SOP/scripts/sop-check.mjs <путь к SOP.md>`. Путь к модели берётся из front matter относительно файла SOP. Тесты сначала падают, потом скрипт. Сломанные варианты тест делает из эталона заменой строк в памяти.

**Acceptance criteria:**
- [x] На эталоне код выхода 0. В пяти сломанных вариантах (убран заголовок задачи; убрана строка развилки; убрана строка конечного события; добавлен заголовок с несуществующим id; изменён `bpmn_sha256`) код выхода 1, и в выводе есть нужный BPMN-id или слово «устарел» с перечнем добавленных и пропавших id.
- [x] Обход модели учитывает `pool.process`, `branches[].path`, `boundary_events[].path` и вложенный `subProcess`. `parallelGateway` в развилки не входит. Неизвестный тип узла даёт предупреждение, а не падение.
- [x] Нет файла модели или front matter: код 2 и понятное сообщение. Зависимостей, кроме встроенных модулей Node 18+, нет.

**Verification:**
- [x] Tests pass: `node --test skills/SOP/scripts/`
- [x] Manual check: `node skills/SOP/scripts/sop-check.mjs skills/SOP/references/example/refund_process.md` печатает «OK» и выходит с кодом 0

**Dependencies:** Task 1

**Files likely touched:**
- `skills/SOP/scripts/sop-check.mjs`
- `skills/SOP/scripts/sop-check.test.mjs`

**Estimated scope:** M (2 файла, основная логика)

## Checkpoint: Формат
- [x] `node --test skills/SOP/scripts/` зелёный
- [x] Человек смотрит шаблон и эталон: так будет выглядеть SOP

## Phase 2: Производство SOP

## Task 3: Агент `sop-writer`

**Description:** Неинтерактивный агент. На вход получает путь к `.json` модели, путь к SOP (если есть), ответы владельца, уровень и режим: «создать», «обновить» или «исправить расхождения» (вывод `sop-check`). Пишет SOP строго по шаблону, по образцу эталона, со `status: Draft`. Возвращает блок «Пробелы и вопросы».

**Acceptance criteria:**
- [x] Frontmatter агента: `name: sop-writer`, описание, когда вызывать, `tools: Read, Write, Edit, Glob, Grep`. В теле прямые запреты из раздела Boundaries спецификации («никогда»), правило «нет источника - `[не определено]` и вопрос». Утверждённую версию агент не переписывает, а начинает новую `Draft` со строкой в истории.
- [x] Формат ответа задан: вопросы сгруппированы по шести приоритетам ТЗ и по операциям (BPMN-id), у каждого вопроса указано, какой пункт SOP он закроет (критерий 5).
- [x] Пути к шаблону и эталону заданы через `${CLAUDE_PLUGIN_ROOT}`.

**Verification:**
- [x] `claude plugin validate .` показывает `sdd:sop-writer`
- [x] Ручной прогон агента на эталонной модели в режиме «создать» во временной папке: результат проходит `sop-check`

**Dependencies:** Task 1 (можно параллельно с Task 2)

**Files likely touched:**
- `agents/sop-writer.md`

**Estimated scope:** S (1 файл)

## Task 4: Скилл `SOP`

**Description:** Ведёт процесс в основной сессии, как в модели `docs/bpmn/sop/sop-preparation.json`. Находит модель: `.json` рядом с `.bpmn`, а если его нет, то `bpmn_import` и сохранение `<имя>.json` с согласия человека; без сервера `bpmn` останавливается. Предлагает уровень и ждёт подтверждения. Запускает `sop-writer`, задаёт за раз не больше пяти вопросов из самого приоритетного блока, повторяет. Запускает `sop-check` и при расхождениях отправляет агента исправлять. Показывает черновик и меняет статус только с явного согласия.

**Acceptance criteria:**
- [x] `SKILL.md` не длиннее ~150 строк. Описание в frontmatter срабатывает на «SOP», «регламент», «стандартная операционная процедура по BPMN» и не срабатывает на обычную работу по SDD.
- [x] Шаги соответствуют BPMN id из таблицы трассировки спецификации (`read_bpmn`, `bpmn_unavailable`, `draft_sop`, `gaps_gw`/`answer_questions`, `run_check`, `fix_mismatches`, `approve_gw`/`set_approved`).
- [x] `Approved` ставится только после явного согласия в чате, с новой строкой истории (критерий 6). Перед сохранением `<имя>.json`, выбором уровня и сменой статуса скилл спрашивает.

**Verification:**
- [x] `claude plugin validate .` показывает `sdd:SOP`
- [x] Сквозной прогон (чекпойнт ниже)

**Dependencies:** Task 2, Task 3

**Files likely touched:**
- `skills/SOP/SKILL.md`

**Estimated scope:** S (1 файл)

## Checkpoint: Сквозной прогон
- [x] Во временной папке-проекте с моделью возврата денег в `docs/bpmn/demo/` скилл создаёт `docs/sop/refund_process.md`: выполняются критерии 2, 3, 5 и 6, `sop-check` возвращает 0
- [x] Результат прогона не коммитится, его итог попадает в описание PR

## Phase 3: Встраивание

## Task 5: Ссылки, версия, документация

**Description:** Подключить SOP к остальному плагину, не делая его обязательным.

**Acceptance criteria:**
- [x] В `skills/SDD/references/bpmn.md` появился абзац: если в процессе есть `userTask` или `manualTask`, по желанию можно сделать SOP через `sdd:SOP`. В `skills/SDD/SKILL.md` по-прежнему восемь обязательных областей (критерий 7).
- [x] В шаге 7б `agents/sdd-reviewer.md` одна фраза: если дифф трогает `docs/sop/*.md`, ревьюер запускает `sop-check`, и код 1 считается замечанием required.
- [x] В `.claude-plugin/plugin.json` версия 0.4.0. В README в разделе «Состав» добавлены `SOP` и `sop-writer`. В `skills/SDD/SOURCE.md` есть запись от даты изменения.

**Verification:**
- [x] `claude plugin validate .` без ошибок, в списке есть `sdd:SOP` и `sdd:sop-writer` (критерий 1)
- [x] `grep -c 'eight core areas' skills/SDD/SKILL.md` не изменился
- [x] `node --test skills/SOP/scripts/` зелёный

**Dependencies:** Task 4

**Files likely touched:**
- `skills/SDD/references/bpmn.md`
- `agents/sdd-reviewer.md`
- `.claude-plugin/plugin.json`
- `README.md`
- `skills/SDD/SOURCE.md`

**Estimated scope:** M (5 файлов, правки по 1-5 строк)

## Checkpoint: Готово
- [ ] Все 8 критериев спецификации выполнены, Definition of Done соблюдён
- [ ] Ревью `sdd:sdd-reviewer` на ref последнего коммита: Critical и required закрыты
- [ ] PR в `main` с итогом ревью, решение о слиянии за человеком
