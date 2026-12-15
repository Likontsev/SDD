Источник: https://github.com/addyosmani/agent-skills/blob/8c99fa36d90068c82d547f7c12a9d67a3e95f4ee/skills/spec-driven-development/SKILL.md
Лицензия: MIT. Скопировано 2026-11-19, коммит 8c99fa3. Изменено только имя (spec-driven-development -> SDD)
и ссылки на соседние навыки: SDD-planning-and-task-breakdown, SDD-incremental-implementation,
SDD-test-driven-development, SDD-context-engineering. Ссылки на другие навыки набора
(api-and-interface-design и т.п.) оставлены как есть, эти навыки не установлены.

references/ (definition-of-done, testing-patterns, security-checklist, performance-checklist) -
из https://github.com/addyosmani/agent-skills/tree/8c99fa36d90068c82d547f7c12a9d67a3e95f4ee/references,
изменены только имена навыков в ссылках. Пути ../../references/ во всех навыках SDD* заменены на
~/.claude/skills/SDD/references/. Добавлен SDD-code-review-and-quality.

2026-11-19: в SKILL.md встроена обязательная фаза 5 Review (SDD-code-review-and-quality, независимый
ревьюер-субагент, security-audit для оси безопасности, Definition of Done, итог ревью в PR, слияние решает
человек). Изменены: описание во frontmatter, схема фаз, Phase 4, добавлены Phase 5, строки в Common
Rationalizations, Red Flags и Verification («Before a change is merged»). Пути к соседним навыкам в Phase 4 -
абсолютные ~/.claude/skills/... Исходный текст - по ссылке выше.

- 2026-11-30: добавлен справочник `references/diagrams.md` и седьмая обязательная область спеки «Diagrams» (шаблон спеки и дельта-спеки, Verification, Red Flags, Common Rationalizations, Keeping the Spec Alive, карта модулей фазы 0), пункт в `definition-of-done.md`, шаг 7а в агенте `sdd-reviewer`. По требованию владельца: схемы от архитектуры до каждой подсистемы, много маленьких вместо одной большой.
- 2026-12-14: добавлен справочник `references/bpmn.md` и восьмая обязательная область спеки «Business Processes (BPMN)»: шаблон спеки и дельта-спеки, Verification, Red Flags, Common Rationalizations, Keeping the Spec Alive. Модели рисуются через MCP-сервер `bpmn` (`bpmn_format_guide`, `bpmn_render`, `bpmn_import`), в репозитории лежат `.bpmn` и `.json` в `docs/bpmn/<spec-slug>/`, `.html` не коммитится. Пример в справочнике отрендерен этим сервером без ошибок и предупреждений. Модуль без бизнес-процесса пишет `None: <why>`. Пункт в `definition-of-done.md`, связка в `diagrams.md`, шаг 7б в агенте `sdd-reviewer` (ревьюер читает файлы, MCP не вызывает). По требованию владельца: бизнес-процессы в BPMN - обязательная область спеки после схем, рисовать через свой MCP-BPMN.
- 2026-12-15: версия плагина 0.4.0. Добавлена необязательная возможность SOP по дельта-спецификации `spec/SPEC-sop.md`: скилл `skills/SOP/SKILL.md`, агент `agents/sop-writer.md`, скрипт проверки `skills/SOP/scripts/sop-check.mjs` с тестами, шаблон `skills/SOP/references/sop-template.md` и эталон в `skills/SOP/references/example/`, модель процесса подготовки SOP в `docs/bpmn/sop/`. В `references/bpmn.md` абзац о том, что по процессу с `userTask` или `manualTask` можно по желанию сделать SOP через `sdd:SOP`; в агенте `sdd-reviewer` шаг 7б запускает `sop-check` для изменённых `docs/sop/*.md`. Восемь обязательных областей спеки в `SKILL.md` не менялись.
- 2026-12-15: версия плагина 0.5.0. Модуль `process-spec` SOP V2 по дельта-спецификации `spec/SPEC-process-spec.md` (карта модулей `spec/capability-map.md`): у SOP появился спутник `<SOP>.process.json` со снимком модели, фактами и вопросами владельцу, формат в `skills/SOP/references/process-spec.md`, эталон `skills/SOP/references/example/refund_process.process.json`. Новый скрипт `skills/SOP/scripts/process-snapshot.mjs` пишет снимок; `sop-check` проверяет `process.json` механически и знает `dataObject` и `dataStore`. Агент `sop-writer` ведёт факты и вопросы с постоянными номерами, скилл `SOP` передаёт агенту только новые ответы и берёт уровень из файла. Поток процесса «Подготовка SOP» не менялся.
