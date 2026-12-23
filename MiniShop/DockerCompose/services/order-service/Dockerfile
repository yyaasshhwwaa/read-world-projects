# Build flow for Java: compile first, then run. Two stages keep the build tools out of the final image.

# Stage 1 "build": JDK and Maven. Downloads the libraries, compiles the code, packages one runnable JAR.
FROM maven:3.9-eclipse-temurin-25 AS build
WORKDIR /build
# Libraries first. Docker caches this slow step until pom.xml changes.
COPY pom.xml .
RUN mvn -B -ntp dependency:go-offline
# Then the code: compile and package. Result: target/order-service.jar
COPY src ./src
RUN mvn -B -ntp package -DskipTests

# Stage 2 "runtime": only a Java runtime (JRE) and the JAR. No compiler, no Maven, no source code.
FROM eclipse-temurin:25-jre-alpine
WORKDIR /app
COPY --from=build /build/target/order-service.jar app.jar
# Run as a normal user instead of root.
RUN adduser -D -H -u 10001 appuser
USER 10001
EXPOSE 8080
CMD ["java", "-jar", "app.jar"]
