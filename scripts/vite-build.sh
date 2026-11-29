#!/bin/sh -e
# A build, spelled once: `yarn build` runs the gate that makes it deployable,
# `yarn build:fast` skips the gate and only bundles.
#
# The steps live here rather than in a package.json command line because of
# how arguments reach a script: yarn appends them to the END of the whole
# command string, so in `tsc -b && vitest run && vite build && <last>` the
# flags of `yarn build --mode sfw` land on the last step and `vite build`
# bundles the default mode — which is how the SFW build came out titled
# "CozyUI" with no LoRA filter. Here the arguments are handed to vite.
#
# The binaries are named by path, so the script behaves the same when run by
# hand from a plain shell as it does under `yarn build`.
cd "$(dirname "$0")/.."

checks=
if [ "${1:-}" = '--check' ]; then
    checks=yes
    shift
fi

if [ -n "$checks" ]; then
    node_modules/.bin/tsc -b
    node_modules/.bin/vitest run
fi

node_modules/.bin/vite build "$@"
node scripts/collect-sourcemaps.mjs
