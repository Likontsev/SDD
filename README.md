# sdd

Плагин Claude Code для разработки через спецификацию (spec-driven development). Работа идёт по фазам с остановкой на каждой: карта модулей, Specify, Plan, Tasks, Implement, Review. Следующая фаза начинается только после одобрения человека, а перед слиянием каждое изменение проходит независимое ревью.

## Состав

Скиллы (вызываются как `sdd:<имя>`):

- `SDD` - процесс целиком: спецификация, фазы, согласования, обязательная фаза Review. Справочники лежат в `skills/SDD/references/`:
  - Definition of Done;
  - чек-листы по безопасности, производительности и тестам;
  - `diagrams.md` - обязательный раздел схем в спеке (C4, arc42, ISO/IEC/IEEE 42010, UML, DFD с границами доверия; Mermaid; много маленьких схем вместо одной большой);
  - `bpmn.md` - обязательный раздел бизнес-процессов в BPMN 2.0 (роли, передачи работы, сроки, исключения; рисуется через MCP-сервер `bpmn`, файлы `.bpmn` и `.json` лежат в `docs/bpmn/`).
- `SDD-planning-and-task-breakdown` - план в `tasks/plan.md` и задачи в `tasks/todo.md`.
- `SDD-incremental-implementation` - реализация тонкими проверяемыми срезами.
- `SDD-test-driven-development` - цикл красный - зелёный - рефакторинг.
- `SDD-context-engineering` - на каждом шаге брать только нужные разделы и файлы.
- `SDD-code-review-and-quality` - ревью по пяти осям.
- `security-audit` - ревью безопасности; в процессе SDD закрывает ось безопасности на фазе Review.
- `SOP` - по желанию: регламент для сотрудников (SOP) в `docs/sop/<process-id>.md` по BPMN-модели и ответам владельца процесса. Фазы SDD его не вызывают, его запускает человек. Согласованность с моделью проверяет скрипт `sop-check` (нужен Node.js 18+).
  Рядом с SOP лежит `<имя SOP>.process.json`: снимок модели, по которой написан SOP, факты с источником и вопросы владельцу с постоянными номерами и ответами (формат - `skills/SOP/references/process-spec.md`, снимок пишет скрипт `process-snapshot`).
  Если модель изменилась, скрипт `sop-impact` сравнивает снимок с новой моделью и показывает, какие элементы изменились и какие разделы SOP пересмотреть. В обратную сторону скилл правит саму модель по принятому предложению из SOP: черновик готовит агент, перерисовка - только с согласия владельца.

Агенты:

- `sdd-implementer` - выполняет одну одобренную задачу из `tasks/todo.md` по TDD. Независимые задачи можно запускать параллельно, каждую в своём worktree.
- `sdd-reviewer` - независимое ревью изменения: получает ref, diff, разделы спецификации и критерии приёмки, но не выводы автора. Код не правит.
- `sop-writer` - по заданию скилла `SOP` пишет или обновляет SOP по `.json` модели и возвращает пробелы в виде вопросов. С человеком не говорит и статус `Approved` не ставит.
- `sop-validator` - по заданию скилла `SOP` после кода 0 от `sop-check` проверяет смысл SOP по модели и `process.json` (правила 3, 4, 5, 7, 10 и 11 чек-листа шаблона). Только читает файлы и возвращает замечания, спорное и предложения по модели.
- `sop-modeler` - по заданию скилла `SOP` готовит черновик правки BPMN-модели (`<имя>.proposed.json`) по одному принятому предложению. Модель сам не меняет: черновик проверяет и перерисовывает скилл после согласия владельца.

Что ещё лежит в репозитории:

- `docs/CLAUDE.example.md` - правила для `~/.claude/CLAUDE.md`, по которым работает автор: стиль текста, обязательный `security-audit`, процесс SDD.
- `extras/humanize-text/` - навык стиля текста, на который ссылаются правила. Это не часть плагина, он ставится отдельно.
- `spec/` и `docs/bpmn/` - спецификации и BPMN-модели самого плагина: его развивают по тому же процессу.

## Установка

Нужны Claude Code и Git. Плагин ставится клонированием в папку скиллов: Claude Code сам находит в ней `.claude-plugin/plugin.json` и загружает плагин как `sdd@skills-dir`.

Windows (PowerShell):

```powershell
git clone https://github.com/Likontsev/SDD.git "$HOME\.claude\skills\sdd"
```

macOS и Linux:

```bash
git clone https://github.com/Likontsev/SDD.git ~/.claude/skills/sdd
```

Перезапустите Claude Code и проверьте, что плагин загружен: `claude plugin list` должен показать `sdd@skills-dir` со статусом `loaded`.

### Связанные части

1. **Правила CLAUDE.md.** Допишите содержимое `docs/CLAUDE.example.md` в свой `~/.claude/CLAUDE.md` (если файла нет, скопируйте целиком). Без этих правил Claude не будет сам включать SDD и `security-audit`.

   ```powershell
   Get-Content "$HOME\.claude\skills\sdd\docs\CLAUDE.example.md" | Add-Content "$HOME\.claude\CLAUDE.md"
   ```

2. **Навык humanize-text** (по желанию, нужен правилу о стиле текста):

   ```powershell
   Copy-Item -Recurse "$HOME\.claude\skills\sdd\extras\humanize-text" "$HOME\.claude\skills\humanize-text"
   ```

3. **MCP-сервер `bpmn`** - нужен для раздела бизнес-процессов в спецификациях. Установите его по README репозитория [Likontsev/BPMN-MCP](https://github.com/Likontsev/BPMN-MCP) (Python 3.11+, Node.js 18+) и зарегистрируйте **под именем `bpmn`**: скилл вызывает инструменты `mcp__bpmn__*`. Пример для Windows, если сервер склонирован в `C:\tools\BPMN-MCP`:

   ```powershell
   claude mcp add bpmn --scope user -e BPMN_MCP_NODE="C:\Program Files\nodejs\node.exe" -- "C:\tools\BPMN-MCP\.venv\Scripts\python.exe" "C:\tools\BPMN-MCP\server.py"
   ```

   Без сервера всё остальное работает, но на разделе BPMN скилл `SDD` остановится и попросит его подключить. Скилл `SOP` тоже вызывает сервер, если у модели есть только `.bpmn` без `.json`: читает её через `bpmn_import`.

## Обновление

```powershell
git -C "$HOME\.claude\skills\sdd" pull
```

Изменения подхватываются в новой сессии Claude Code.

## Разработка плагина

Плагин развивается по своему же процессу SDD:

1. Новая возможность начинается с дельта-спецификации `spec/SPEC-<изменение>.md` со `Status: proposed` в отдельной ветке.
2. Спецификация, план и задачи согласуются по фазам, ревью делает `sdd:sdd-reviewer`.
3. В pull request поднимите `version` в `.claude-plugin/plugin.json` и допишите строку в `SOURCE.md` скилла, который меняли.
4. Перед PR проверьте плагин: `claude plugin validate .`

Пути внутри скиллов и агентов задавайте через `${CLAUDE_PLUGIN_ROOT}`, а не абсолютными путями: плагин стоит у каждого в своей папке. Тексты пишутся без длинного тире, только с дефисом «-».

## Источники и лицензии

- Код и тексты этого репозитория - MIT, см. `LICENSE`.
- Скиллы `SDD*` и справочники основаны на [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) (коммит 8c99fa3, MIT, `LICENSES/addyosmani-agent-skills.txt`). Что изменено, записано в `SOURCE.md` рядом с каждым скиллом.
- `security-audit` взят из [cloudflare/security-audit-skill](https://github.com/cloudflare/security-audit-skill) (коммит c1c8a8c, MIT), лицензия в `skills/security-audit/LICENSE`.
- `extras/humanize-text` собран автором по материалам, перечисленным в его `SOURCE.md`; их лицензии (MIT) лежат в `LICENSES/`.
- Агенты, фаза Review, скилл `SOP`, справочники `diagrams.md` и `bpmn.md` написаны для этого набора.
