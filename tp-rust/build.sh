#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root"
if ! command -v cargo >/dev/null 2>&1; then
  echo 'Rust/Cargo missing: install Rust toolchain before compiling TP engine.' >&2
  exit 1
fi
rustup target add wasm32-unknown-unknown
cargo build --release --target wasm32-unknown-unknown --manifest-path tp-rust/Cargo.toml
cp tp-rust/target/wasm32-unknown-unknown/release/tp_office_engine.wasm docs/tp/engine.wasm
echo 'TP Rust engine compiled. Set wasmAvailable:true in docs/tp/config.js after verification.'
