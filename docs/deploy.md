# CI и деплой

Состояние на 2026-12-22.

## CI

`.github/workflows/ci.yml` запускается на каждый PR и на push в `dev` и `main`. Шаги те же,
что локально: `npm ci`, браузеры Playwright (Chromium и WebKit), `npm run build`,
`npm run check`. Версия Node берётся из `.nvmrc`. Если тесты упали, трейсы Playwright лежат
в артефакте `playwright-traces`. CI ничего не деплоит и секретов не использует.

## Деплой

Факт на 2026-12-22: прод собирает не `scripts/deploy.sh`, а задача на самом сервере. Раз в час
она берёт верхушку `main`, выполняет `npm ci` и `npm run build` и выкладывает `dist/`. Merge в
`main` попадает на прод без ручного шага. Остаток раздела описывает `scripts/deploy.sh`.

Деплой запускается руками на сервере:

```sh
scripts/deploy.sh /path/to/site
```

Скрипт забирает `origin/main`, делает `npm ci` и `npm run build` и выкладывает `dist/`
в каталог сайта через `rsync`. С `--delay-updates` новые файлы встают на место разом в
конце, поэтому посетитель не получит новый `index.html` раньше его ассетов. Файлы прошлой
сборки удаляются после этого (`--delete-after`). Упавшая сборка останавливает скрипт до
`rsync`, и на сайте остаётся прошлая версия.

Install-скрипты зависимостей сборке не нужны, и `.npmrc` в корне отключает их
(`ignore-scripts=true`) для любой установки: локально, в CI и на сервере. Флаг в команде до
сервера не дошёл бы, там своя строка сборки. Без настройки npm выполняет их при каждом
`npm ci`: проверено 2026-12-22 на npm 11.6 из Node 24 и на npm 11.20 из Node 26. Второй печатает
предупреждение `install-scripts`, но скрипты всё равно запускает. Та же настройка отключает
pre- и post-скрипты самого проекта: `prebuild` или `prepare`, если их добавить, молча не
выполнятся.

Тесты скрипт не гоняет, они проходят в CI до merge в `main`.

Откат: revert в `dev`, релиз в `main`, снова `scripts/deploy.sh`.

## Настройка сервера

Делается один раз. Репозиторий публичный, поэтому серверу не нужны ни ключи, ни токены.

1. Поставить `git`, `rsync` и Node той версии, что в `.nvmrc`.
2. Склонировать репозиторий по https в отдельный каталог, не в каталог сайта. Клон
   служит только для сборки: скрипт затирает в нём правки, чтобы собрать ровно `main`.
3. Веб-сервер отдаёт каталог сайта по пути `/converter/`.
4. `index.html`, `sw.js` и `registerSW.js` отдаются с `Cache-Control: no-cache`, иначе
   браузер будет держать старую сборку. Файлы в `assets/` с хешем в имени можно кешировать
   надолго.
5. Все ответы под `/converter/`, включая ошибки, несут заголовки безопасности. Замер
   2026-12-22: `curl` по шести адресам, прод в Chromium и WebKit загрузился без нарушений CSP.

   ```
   Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self' https://api.exchangerate-api.com https://open.er-api.com; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
   Strict-Transport-Security: max-age=15552000; includeSubDomains
   X-Content-Type-Options: nosniff
   X-Frame-Options: DENY
   Referrer-Policy: no-referrer
   ```

   CSP живёт в конфиге веб-сервера, в репозитории её нет, и CI под ней тесты не гоняет. Новый
   хост API сначала добавляется в `connect-src` на сервере, иначе запрос пройдёт в CI и
   сломается только на проде. То же с инлайн-скриптом или стилем в `index.html`: CSP их не
   пускает. В nginx `add_header` во вложенном `location` отменяет заголовки внешнего, поэтому
   набор повторён в каждом `location` со своим `add_header`.
