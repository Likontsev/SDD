# Capability Map: SOP V2

Status: approved (2026-12-15)

Все четыре модуля реализованы (2026-12-16): `bpmn-data` в BPMN-MCP, `process-spec`, `sop-validator` и `sop-sync` в плагине `sdd` (SOP V1.3, плагин 0.7.0).

Продолжение SOP V1 (`spec/SPEC-sop.md`, Status: implemented). Три пункта из его раздела «Out of Scope (Deferred)» переходят в работу: синхронизация в обе стороны с анализом влияния, объекты и хранилища данных из чужих `.bpmn`, отдельный агент-валидатор со структурированной моделью процесса.

| Module id | Ответственность | Depends on | Репозиторий |
|---|---|---|---|
| `bpmn-data` | Data Objects и Data Stores и их связи с задачами в JSON-формате сервера `bpmn`: `bpmn_render`, `bpmn_import`, валидатор | - | Likontsev/BPMN-MCP |
| `process-spec` | Файл `docs/sop/<process_id>.process.json` рядом с SOP: факты с источниками (роли, правила, SLA, входы и выходы, объекты данных) и снимок элементов модели. Пишет `sop-writer`, сверяет с SOP `sop-check` | `bpmn-data` | Likontsev/SDD |
| `sop-validator` | Агент только для чтения: смысловая проверка (правила 3, 4, 5, 7, 10) SOP против модели и `process.json` вместо основной сессии | `process-spec` | Likontsev/SDD |
| `sop-sync` | BPMN → SOP: сравнение снимка с текущей моделью и отчёт по разделу 7 ТЗ. SOP → BPMN: агент готовит правку JSON модели, скилл после согласия человека перерисовывает её через `bpmn_render` | `process-spec` | Likontsev/SDD |

Build order: `bpmn-data` → `process-spec` → `sop-validator`, `sop-sync`

```mermaid
flowchart LR
  subgraph p1["Фаза 1"]
    data["bpmn-data (BPMN-MCP)"]
  end
  subgraph p2["Фаза 2"]
    spec["process-spec"]
  end
  subgraph p3["Фаза 3, параллельно"]
    val["sop-validator"]
    sync["sop-sync"]
  end
  data --> spec
  spec --> val
  spec --> sync
```

## Решения

- Объекты и хранилища данных поддерживает сам сервер `bpmn`, а не отдельный разборщик XML в плагине: один формат для отрисовки, импорта, SOP и `sop-check`.
- Структурированная модель процесса (Process Specification из раздела 9 ТЗ) хранится в JSON: Node читает его без зависимостей.
- Базой для анализа влияния служит снимок элементов модели в `process.json`, а не история git.
- Правку BPMN-модели по итогам SOP скилл делает только с согласия человека; граница «скилл модель не меняет» становится «сначала спросить».

## Порядок работы

Каждый модуль идёт полным циклом SDD со своей дельта-спецификацией (`Status: proposed`) и одобрением каждой фазы. Модули плагина: `spec/SPEC-process-spec.md`, `spec/SPEC-sop-validator.md`, `spec/SPEC-sop-sync.md`. Спецификация `bpmn-data` лежит в репозитории BPMN-MCP по его соглашениям. SOP остаётся необязательным; выгрузка в DOCX и PDF, уровень 3 и RACI по-прежнему вне объёма.
