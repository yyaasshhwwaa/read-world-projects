# order-service (Java, Spring Boot)

Places orders. To take stock it calls product-service, and Spring Security checks the token on
every request.

| | |
|---|---|
| Language | Java 25 and Spring Boot 4.2, built with Maven |
| Port | 8080 inside Docker, 8003 on your PC |
| Endpoints | `GET /api/orders/health`, `POST /api/orders`, `GET /api/orders`, `GET /api/orders/trace` |

## Files before a build

```
order-service/
├─ src/main/java/com/minishop/orders/
│  ├─ OrderServiceApplication.java   main(): starts Spring Boot
│  ├─ SecurityConfig.java            which paths need a token, and how a token is checked
│  ├─ RequestIdFilter.java           request ID, and one log line per request
│  ├─ OrderController.java           /health, POST /api/orders, GET /api/orders
│  ├─ TraceController.java           /api/orders/trace
│  ├─ ProductClient.java             the HTTP calls to product-service
│  └─ ErrorHandler.java              turns errors into {"error": "..."}
├─ src/main/resources/
│  └─ application.properties         port, settings from environment variables, log format
├─ pom.xml               Maven's build file: Java version, Spring Boot version, libraries, plugins
├─ Dockerfile            how the image is built
├─ .dockerignore         keeps target/ out of the build
└─ README.md             this file
```

## How the build works

Java code has to be compiled before it can run. Maven runs the build in phases:

```
pom.xml ─────────────► download the libraries it lists (into a cache folder, .m2)
src/main/java ───────► compile: javac turns each .java file into .class files in target/classes/
src/main/resources ──► copied into target/classes/
                       test: run the tests (this demo has none, and skips them with -DskipTests)
                       package: the Spring Boot plugin packs the classes and every library into one JAR
                       ──► target/order-service.jar (27 MB) ──► java -jar order-service.jar
```

The `Dockerfile` has two stages. Only the second one becomes the image:

| Stage | Step | What happens | Runs again when |
|---|---|---|---|
| build | `FROM maven:3.9-eclipse-temurin-25` | Maven and a full JDK 25 (Java compiler and runtime) | the base image changes |
| build | `COPY pom.xml .` and `RUN mvn dependency:go-offline` | Download every library | `pom.xml` changes |
| build | `COPY src ./src` and `RUN mvn package -DskipTests` | Compile, and package the JAR | a file in `src/` changes |
| runtime | `FROM eclipse-temurin:25-jre-alpine` | A fresh, small image with only the Java runtime (JRE) | the base image changes |
| runtime | `COPY --from=build /build/target/order-service.jar app.jar` | Take only the JAR from the build stage | the JAR changes |
| runtime | `RUN adduser ...` and `USER 10001` | Run as a normal user, not root | never |
| runtime | `CMD ["java", "-jar", "app.jar"]` | The command that starts when the container starts | |

Maven, the JDK, the source code and the library cache stay behind in the build stage. The first
build took about 3 minutes, mostly downloading libraries. After a code change, Maven needed about
10 seconds, because the library step came from Docker's cache.

## What the build produces

`mvn package` creates `target/`, which is listed in `.gitignore` and `.dockerignore`:

```
target/
├─ classes/
│  ├─ com/minishop/orders/*.class    12 compiled classes: one per class, and one per type nested inside a class
│  └─ application.properties
├─ generated-sources/annotations/    for code generated while compiling (empty here)
├─ maven-archiver/pom.properties     the name and version of this build
├─ maven-status/                     Maven's notes about what it compiled
├─ order-service.jar                 27 MB: your classes, every library and a launcher. Run it with java -jar
└─ order-service.jar.original        22 KB: only your classes, before Spring Boot added the libraries
```

`mvn spring-boot:run`, used for development below, stops after compiling. It creates only
`classes/`, `generated-sources/` and `maven-status/`, with no JAR.

**In the image** (`minishop-order-service`, about 366 MB, most of it the Java runtime):

```
/app/app.jar      the 27 MB JAR, copied from target/order-service.jar
```

The Eclipse Temurin Java 25 runtime runs it as the user `appuser` (uid 10001).

## Development: run it from the source

Java and Maven aren't installed on this PC, so this runs Maven in a container instead. Start the
rest of minishop first (`./deploy.sh up`). Then, in Git Bash, in this folder:

```bash
# Use the same secrets as the containers.
export JWT_SECRET="$(grep '^JWT_SECRET=' ../../.env | cut -d= -f2)"
export INTERNAL_API_KEY="$(grep '^INTERNAL_API_KEY=' ../../.env | cut -d= -f2)"

MSYS_NO_PATHCONV=1 docker run --rm --init -p 8080:8080 --network minishop_default \
  -v "$(pwd -W):/build" -w /build -v minishop-maven-repo:/root/.m2 \
  -e JWT_SECRET -e INTERNAL_API_KEY \
  maven:3.9-eclipse-temurin-25 mvn -B -ntp spring-boot:run
```

What the parts mean:
- `mvn spring-boot:run` compiles the code and starts it.
- `-v "$(pwd -W):/build"` gives the container this folder. `pwd -W` prints it as a Windows path,
  which Docker Desktop needs.
- `MSYS_NO_PATHCONV=1` stops Git Bash from turning `/build` into a Windows path.
- `-v minishop-maven-repo:/root/.m2` keeps the downloaded libraries in a Docker volume, so the next
  start doesn't download them again.
- `--network minishop_default` joins the running containers, so `http://product-service:3000`
  works, as it does inside Docker.
- `--init` lets Ctrl+C stop it.

When the log says `Started OrderServiceApplication`, open http://localhost:8080/api/orders/health.
The first start took about a minute on this PC, including downloading the Maven image and the
libraries. Spring Boot itself starts in about 16 seconds. There is no automatic restart: to pick
up a change, stop it with Ctrl+C and run the command again.

This copy runs next to the order-service container (port 8003 on your PC), and the two keep
separate lists of orders.

With JDK 25 and Maven installed on your PC, set the same two secrets, then:

```bash
export PRODUCT_SERVICE_URL=http://localhost:8002    # the product-service container, through its port on your PC
mvn spring-boot:run
```

To build only the JAR, run `mvn -B package` (in the Docker command above, replace
`spring-boot:run` with `package`). Then run it with `java -jar target/order-service.jar`.

To try a change inside the whole system instead, rebuild only this container. From the project
folder: `./deploy.sh rebuild order-service`.

## Production: build and run the image

From this folder:

```bash
docker build -t minishop/order-service:1.0.0 .

docker run -d --name order-service -p 8003:8080 \
  -e JWT_SECRET='<secret>' -e INTERNAL_API_KEY='<key>' minishop/order-service:1.0.0
curl http://localhost:8003/api/orders/health
docker rm -f order-service
```

On its own the service starts and answers `/health`. Placing an order needs product-service.

On a build server with Maven, the production build is `mvn -B verify`: compile, run the tests and
package the JAR. `-B` (batch mode) prints plain output for build logs.

To push the image to Amazon ECR for EKS (replace `<account>` and `<region>`):

```bash
aws ecr get-login-password --region <region> | docker login --username AWS --password-stdin <account>.dkr.ecr.<region>.amazonaws.com
docker tag minishop/order-service:1.0.0 <account>.dkr.ecr.<region>.amazonaws.com/minishop/order-service:1.0.0
docker push <account>.dkr.ecr.<region>.amazonaws.com/minishop/order-service:1.0.0
```

What makes the image fit for production:
- Two stages: the image holds only the Java runtime and one JAR. There's no compiler, no Maven and
  no source code.
- The libraries are downloaded in their own cached step, so a code change rebuilds in seconds.
- Library versions are fixed by the Spring Boot parent in `pom.xml`.
- It runs as a normal user, not root.
- Spring Boot finishes open requests before it stops, when `docker stop` sends `SIGTERM`.
- Java reads the container's memory limit and sizes itself to it. Set a memory limit (on EKS:
  `resources.limits.memory`), and adjust with `-XX:MaxRAMPercentage` if needed.

Not done in this demo: automated tests (`mvn verify` would run them) and an image scan for known
vulnerabilities.

## Development and production compared

| | Development | Production |
|---|---|---|
| Runs | `mvn spring-boot:run`, from the source | `java -jar app.jar`, from the image |
| Tools needed | Maven and the JDK (in a container here) | only the Java runtime, inside the image |
| Build output | `target/classes/` | `target/order-service.jar`, copied into the image |
| A code change | stop and start the command again | needs a new image |
| Secrets come from | `export` in your terminal | `-e ...`, or a Kubernetes Secret |
