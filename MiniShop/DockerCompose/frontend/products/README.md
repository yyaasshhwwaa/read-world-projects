# products-web (Angular): the Products page

The product list, "Buy 1", and "Add a product" (admin only). This is a separate Angular app with its own packages, build and container.

| | |
|---|---|
| Page | http://localhost/products/ (through the gateway) |
| Calls | product-service: `GET /api/products`, `POST /api/products`. order-service: `POST /api/orders` |
| Port | 80 inside Docker. No port on your PC: the gateway forwards `/products/...` here |

## Files before a build

```
products/
├─ src/
│  ├─ index.html          the app's own HTML page
│  ├─ main.ts             starts the app
│  ├─ styles.css          the look (the same in all four apps)
│  └─ app/
│     ├─ app.ts           the page's code
│     ├─ app.html         the page's template
│     ├─ app.config.ts    sets up HttpClient with the two interceptors
│     └─ shared/          this app's copy of the shared code. The same files are in all four apps
├─ public/favicon.ico     copied into the build as it is
├─ angular.json           Angular settings: build options (baseHref /products/) and the dev server (proxy)
├─ package.json           the packages: Angular, the Angular CLI, TypeScript
├─ package-lock.json      the exact version of every package
├─ tsconfig.json          TypeScript settings
├─ tsconfig.app.json      which files belong to the app
├─ proxy.conf.mjs         development only: what "ng serve" passes on to the gateway
├─ nginx.conf             how the container serves the built files
├─ Dockerfile             how the image is built
├─ .dockerignore          keeps node_modules, dist and .angular out of the build
└─ README.md              this file
```

## How the build works

Browsers can't run TypeScript or Angular templates, so `ng build` turns the source into plain
files that any web server can send:

```
src/**/*.ts, app.html ─► TypeScript and Angular compilers: templates become JavaScript
                      ─► esbuild bundles the app with the parts of Angular it uses
                      ─► minified, and each file name gets a hash of its content
                      ─► dist/products/browser/: index.html, main-<hash>.js, styles-<hash>.css, favicon.ico
```

The `Dockerfile` has two stages. Only the second one becomes the image:

| Stage | Step | What happens | Runs again when |
|---|---|---|---|
| build | `FROM node:26-alpine` | Node.js, which the Angular CLI needs | the base image changes |
| build | `COPY package.json package-lock.json ./` and `RUN npm ci` | Install Angular and its build tools: about 170 packages, 290 MB | either file changes |
| build | `COPY . .` and `RUN npx ng build` | Production build into `dist/products/browser/` | any file in this folder changes |
| runtime | `FROM nginx:1.30-alpine` | A fresh, small image with the nginx web server | the base image changes |
| runtime | `RUN rm -rf /usr/share/nginx/html/*` | Remove nginx's welcome page | never |
| runtime | `COPY nginx.conf /etc/nginx/conf.d/default.conf` | Serve `/products/`, and answer unknown paths with `index.html` | `nginx.conf` changes |
| runtime | `COPY --from=build /src/dist/products/browser /usr/share/nginx/html/products` | Take only the built files | the built files change |

Node.js and the 290 MB of `node_modules` stay behind in the build stage. The image holds about
170 KB of app files on top of nginx.

## What the build produces

`npm ci` and `ng build` create these folders, all listed in `.gitignore` and `.dockerignore`:

```
node_modules/              about 170 packages, 290 MB: Angular, the Angular CLI, TypeScript, esbuild, ...
.angular/cache/            the Angular CLI's cache, which makes the next build faster
dist/products/
├─ 3rdpartylicenses.txt    the licences of the libraries inside the bundle
└─ browser/                everything the browser needs. Only this folder goes into the image
   ├─ index.html           about 1 KB, with <base href="/products/">
   ├─ main-<hash>.js       about 150 to 165 KB: the app and the parts of Angular it uses, minified
   ├─ styles-<hash>.css    about 1 KB
   └─ favicon.ico
```

The `<hash>` part of a name (for example `main-2VAS4D4N.js`) changes whenever the content does.
Browsers can therefore keep these files in their cache, while `nginx.conf` makes them check
`index.html` again every time.

**In the image** (`minishop-products-web`, about 102 MB, almost all of it nginx and Alpine Linux):

```
/etc/nginx/conf.d/default.conf     this folder's nginx.conf
/usr/share/nginx/html/products/       index.html, main-<hash>.js, styles-<hash>.css, favicon.ico
```

## Development: ng serve

`ng serve` builds the app in memory and rebuilds it every time you save a file. The browser then
updates the page by itself.

Angular 22 needs Node.js 22.22.3 or newer. This PC has 20.17, so run the dev server in a
container. Start the rest of minishop first (`./deploy.sh up`). Then, in Git Bash, in this folder:

```bash
MSYS_NO_PATHCONV=1 docker run --rm --init -p 4200:4200 --network minishop_default \
  -v "$(pwd -W):/app" -v /app/node_modules -w /app -e GATEWAY_URL=http://gateway:80 \
  node:26-alpine sh -c "npm ci && npx ng serve --host 0.0.0.0 --poll 1000"
```

When the log shows `Local: http://localhost:4200/products`, open http://localhost:4200/products/.
The first start took about a minute on this PC, mostly `npm ci`. After that, a change was rebuilt
in about 3 seconds.

What the parts mean:
- `-v "$(pwd -W):/app"` gives the container this folder. `pwd -W` prints it as a Windows path,
  which Docker Desktop needs, and `MSYS_NO_PATHCONV=1` stops Git Bash from changing `/app`.
- `-v /app/node_modules` keeps `node_modules` inside the container, where it is much faster than
  in a Windows folder. Docker leaves an empty `node_modules` folder here.
- `--poll 1000` looks for changed files every second. Change notifications from Windows folders
  don't reach containers.
- `--network minishop_default` and `GATEWAY_URL=http://gateway:80`: the dev server answers
  `/products/` itself and passes `/api/...` and the other pages to the gateway (see `proxy.conf.mjs`).
  Links, login and API calls therefore work as usual.
- `http://localhost:4200` is a different address from `http://localhost`, so it keeps its own
  login. Log in at http://localhost:4200/login/.
- `--init` lets Ctrl+C stop it.

With Node.js 22.22.3 or newer on your PC (for example the current LTS), it is shorter:

```bash
npm install
npx ng serve        # http://localhost:4200/products/, and the rest goes to the gateway at http://localhost:80
```

A development build to files is `npx ng build --configuration development`. Its
`dist/products/browser/main.js` is about 1.2 MB: not minified, so you can read it. It comes with
`.map` files (source maps), which let the browser's debugger show your TypeScript.

To try a change inside the whole system instead, rebuild only this container. From the project
folder: `./deploy.sh rebuild products-web`.

## Production: build and run the image

From this folder:

```bash
docker build -t minishop/products-web:1.0.0 .

docker run -d --name products-web -p 9104:80 minishop/products-web:1.0.0
curl http://localhost:9104/products/
docker rm -f products-web
```

On its own the page loads, but its API calls fail: they go to `/api/...` on the same address,
which only the gateway answers.

Without Docker, with Node.js 22.22.3 or newer: `npm ci`, then `npx ng build`. Any web server can
then serve `dist/products/browser/` under `/products/`.

To push the image to Amazon ECR for EKS (replace `<account>` and `<region>`):

```bash
aws ecr get-login-password --region <region> | docker login --username AWS --password-stdin <account>.dkr.ecr.<region>.amazonaws.com
docker tag minishop/products-web:1.0.0 <account>.dkr.ecr.<region>.amazonaws.com/minishop/products-web:1.0.0
docker push <account>.dkr.ecr.<region>.amazonaws.com/minishop/products-web:1.0.0
```

What makes the image fit for production:
- `ng build` uses the production configuration by default. It minifies the code, removes code
  that is never used, adds the hashes to the file names, and leaves out source maps.
- It also checks the size budgets in `angular.json`: a warning above 500 kB, and a failed build above 1 MB.
- `npm ci` with the lockfile: the same package versions in every build.
- Two stages: the image holds nginx and about 170 KB of files. There's no Node.js, no
  `node_modules` and no source code.
- `index.html` is never cached, so users get a new release at once.

Not done in this demo:
- nginx's main process runs as root (its worker processes don't). The `nginxinc/nginx-unprivileged`
  image avoids that.
- Unit tests (`ng test`).
- Another common choice: put the files from `dist/products/browser/` on Amazon S3 behind CloudFront,
  with no container at all.

## Development and production compared

| | Development | Production |
|---|---|---|
| Command | `npx ng serve` | `npx ng build` (inside `docker build`) |
| Output | in memory, nothing written to `dist/` | `dist/products/browser/`, copied into the nginx image |
| JavaScript | not minified, with source maps | minified, hashed file names, no source maps |
| A code change | rebuilt and reloaded in the browser within seconds | needs a new image |
| Served by | the Angular dev server on port 4200 | nginx in the `products-web` container, behind the gateway |
