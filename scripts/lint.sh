#!/bin/sh
# The lint gate is two independent checks, and neither is cheap: eslint walks
# the sources in about 3s, `tsc -b --noEmit` type-checks them in about 6s.
# Sequentially that is the sum of the two; they share nothing, so they run at
# the same time instead.
#
# Each one writes to its own file rather than straight to the terminal, so
# when both have something to say the two reports come out in a fixed order
# instead of interleaved line by line.
#
# The binaries are named by path rather than looked up: a lifecycle script run
# as `yarn lint` has node_modules/.bin on PATH, but the same script run by
# hand from a plain shell would otherwise pick up whichever eslint and tsc
# happen to be installed globally, and report another version's errors.
set -u

cd "$(dirname "$0")/.." || exit 1

out=$(mktemp -d) || exit 1
trap 'rm -rf "$out"' EXIT

node_modules/.bin/tsc -b --noEmit >"$out/tsc" 2>&1 &
tsc_pid=$!

# Anything the caller passes belongs to eslint — `yarn lint --fix` is the one
# anyone uses — so it goes to that command, and the typecheck runs as itself.
node_modules/.bin/eslint . "$@" >"$out/eslint" 2>&1
eslint_status=$?

wait "$tsc_pid"
tsc_status=$?

cat "$out/eslint"
cat "$out/tsc"

exit $((eslint_status + tsc_status))
