This is a Blood package (`package.blood` + `.blood` files).
Before you read or change `.blood` files, read the Blood skill: `~/.blood/default/share/skill/SKILL.md` (it comes with the installed toolchain and points to its `references/` and `examples/`).
Run `blood guide` for syntax/laws, `blood guide std` for typed stdlib signatures, and `blood guide list` for all topics.
Run `blood check` and `blood test` after edits (both auto-sync disk).
Run one test run at a time through `lockf -k -t 900 /tmp/blood-test.lock blood test <args>`, put the same lock before `node scripts/build.ts`, and run `blood check` without it; exit 75 means the lock was not free after 15 minutes.
A function outside a `test` that uses `assert` needs `needs { std.test.Asserts }` for a failing `assert` to report an assertion failure rather than trap (`assertion_failed`), including `priv fn` helpers in `src/*_tests.blood`.
In `assert`, `a == b` on a struct or enum needs `@derive(Eq)` and shows only the line number, while `"${a}" == "${b}"` shows both values and needs `Show` (`@derive(Show)` on our structs and enums).
Repeat `-k` to run the tests that match either: `blood test -k one -k two`.
Every type inside the page's state (`Office` in `src/page.blood`) needs `@repr(C)`, or `@repr(C, u8)` for an enum, or `blood check` refuses the `@export` with `extern_signature`; read `blood guide ffi` before a change to that border (`src/page.blood`, `web/loader.js`).
