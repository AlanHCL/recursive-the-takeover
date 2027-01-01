FROM rust:1-slim AS build
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release --locked

FROM debian:stable-slim
WORKDIR /app
COPY --from=build /app/target/release/takeoff ./takeoff
COPY web ./web
ENV WEB_DIR=/app/web PORT=10000
USER nobody
CMD ["./takeoff"]
