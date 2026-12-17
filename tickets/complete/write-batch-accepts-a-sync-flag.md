description: A batch write can now be asked to wait until the data is really on disk, so it survives a power cut, by passing `{ sync: true }`. Reviewed and complete; the change still has to be compiled and published before the requester can use it.
files: cpp/react-native-leveldb.cpp, src/index.ts, src/fake.ts, src/fake.test.ts, example/src/rnleveldb-smoke-tests.ts, README.md, Design.md, package.json
----

# Write batch accepts a sync flag

Requested by Optimystic (`gotchoices/optimystic`, ticket `react-native-storage-syncs-once-rn-leveldb-can`, GitHub issue gotchoices/rn-leveldb#2): their phone storage routes every native write through one `db.write(batch)` call and needed that one call to be able to sync.

## What shipped

**Native — `cpp/react-native-leveldb.cpp`.** `leveldbWriteWriteBatch` takes an optional third argument. It builds a `leveldb::WriteOptions` and sets `writeOptions.sync = count >= 3 && arguments[2].isBool() && arguments[2].getBool();` before `db->Write`. Anything that is not an explicit boolean — missing, `undefined`, `null`, an object — means `sync = false`, so the two-argument callers that share this native module (`@quereus/plugin-react-native-leveldb`, existing apps) are unaffected. This deliberately does *not* throw on a bad third argument, unlike the neighbouring `leveldbMerge`; the rationale is in a comment at the site.

**JS — `src/index.ts`.** `LevelDB.write(batch, options?: { sync?: boolean })` passes `options?.sync === true` as the third argument, so a truthy non-boolean from untyped JS becomes `false` on both sides. `write` is now declared on `LevelDBI` with a doc comment covering what `sync` guarantees and that it costs an fsync. A closed-DB guard was added, matching `newIterator` / `merge`.

**Fake — `src/fake.ts`.** `FakeLevelDB` had no `write` at all, so adding `write` to `LevelDBI` required one. A `FakeLevelDBWriteBatch` records `['put', k, v]` / `['delete', k]` into an `ops` array that `FakeLevelDB.write` replays in order; `close()` nulls `ops` and further use throws. The options argument is accepted and ignored — the fake has no disk.

**Docs.** README gained a "Durable (synced) batch writes" subsection (what the default gives, what `{ sync: true }` gives, and that you sync per group of writes rather than per key); `Design.md` gained a "Durability of a batch write" bullet recording the four things deliberately not provided, so they are not re-argued.

**Version.** `package.json` 3.11.1 → 3.12.0 (minor: new optional argument).

## Review findings

Read the implement diff (`ticket(implement): write-batch-accepts-a-sync-flag`) before the handoff summary. Checked: the native argument handling against `cpp/leveldb/include/leveldb/options.h`, the JS and fake call paths, the closed-DB guards and how they interact with the shared-ref close flow, the fake's replay branches, both new tests against the bar in *Tests must pay for themselves*, every doc file the change touched, and the published-package surface (`package.json` `files` makes `src/fake.ts` and therefore `FakeLevelDBWriteBatch` part of the public API).

**Verified correct.** `leveldb::WriteOptions` is `WriteOptions() = default` with `bool sync = false`, so a default-constructed value genuinely means today's behaviour. The `count >= 3` short-circuit is necessary and sufficient — JSI passes the caller's actual argument count, not the declared arity, so a two-argument call never reads `arguments[2]`; the arity number on `createFromHostFunction` only sets `Function.prototype.length` and has no behavioural effect. `options?.sync === true` and `isBool() && getBool()` agree on what counts as a request to sync. Docs match the shipped behaviour, including LevelDB's own process-crash-versus-machine-crash distinction.

**Fixed in this pass (minor).**

- `src/fake.ts` — the `instanceof FakeLevelDBWriteBatch` guard compares against this module's class, so a consumer with two copies of rn-leveldb installed would see it reject a legitimately constructed fake batch. Added a `NOTE:` at the site saying to switch to a structural check on `ops` if that is ever reported. Left as `instanceof` because the duplicate-install case is hypothetical and the structural check is weaker.
- `README.md` — the "Releasing / publishing to npm" checklist tells the releaser to bump the version, which is now wrong for this release: `package.json` already carries 3.12.0, so `yarn release` or `npm version minor` would land 3.13.0 and no `v3.12.0` tag would ever exist. Added a line to step 2: if `package.json` already carries the version being released, skip the bump and just tag.

**Filed (major).**

- `tickets/backlog/debt-leveldbi-cannot-create-a-write-batch.md` — `LevelDBI` now promises `write(batch)` but offers no way to create the batch, so code written against the interface still has to name a concrete class and can pair a fake batch with a real database (or the reverse). `LevelDBI.newIterator()` already exists for exactly this reason on the iterator side; the fix is the matching factory, which makes the bad pairing unrepresentable rather than a runtime check. Not fixed inline: adding a member to an exported interface is a compile-time break for any outside implementor, which is a release decision, and no consumer is blocked on it today (Optimystic uses the concrete `LevelDB`).

**Checked and deliberately not actioned.**

- The guard asymmetry on `LevelDB`: `write`, `newIterator` and `merge` check `this.ref === undefined`, while `put` / `delete` / `getStr` / `getBuf` have no guard, and none of them use the stronger `closed()` — which would also catch the case where another `LevelDB` instance for the same name was closed, leaving this instance's `ref` stale but non-`undefined`. Pre-existing in `newIterator` / `merge`, and every uncaught case throws a clear `valueToDb/db-closed` or `valueToDb/param-not-a-number` from native rather than failing silently. The ticket asked explicitly for consistency with the existing guards, and that is what landed.
- The fake stores caller-supplied `ArrayBuffer`s by reference (`toArraybuf` is the identity for an `ArrayBuffer`), so a caller that mutates a buffer after writing it sees the fake's stored value change where the real LevelDB's would not. Pre-existing in `FakeLevelDB.put`; the new batch path inherits it rather than introducing it, so it was left alone rather than half-fixed on one path.
- The new smoke test is a near-copy of `testWriteBatchPutTwo`. The three existing batch smoke tests share that same shape, so it is the file's idiom, not new duplication.

**Tests.** Both new tests were kept; neither was added.

- `example/src/rnleveldb-smoke-tests.ts` — `WriteBatch: write with { sync: true }` is the only exercise of the new native path end to end through JSI, and is the designated verification from the implement ticket. The existing two-argument batch smoke tests are themselves the regression for the unchanged default path.
- `src/fake.test.ts` — `FakeLevelDB.write replays a batch in order` covers ordering and the put/delete branch, which exist nowhere but the fake. This is not a test of a test double for its own sake: `src/fake.ts` is in `package.json`'s `files` and ships, and consumers' own unit tests run against it, so a wrong replay would silently corrupt their results.

**Validation run.** `yarn test` 3/3 pass, `yarn typescript` clean, `yarn lint` 0 errors / 13 warnings (all `eqeqeq`, `no-void` and `no-self-compare` in pre-existing code, unchanged in count before and after this review's edits). The `tess/` submodule noise that the implement handoff reported in both commands was resolved by `tess: triage pre-existing test failure` (`exclude` in `tsconfig.json`, `eslintIgnore` plus the `@react-native` config in `package.json`), so no `tickets/.pre-existing-error.md` was written.

## Still owed — not part of this ticket

- **The native code has never been compiled.** Re-confirmed during review: no C++ compiler on `PATH`, `example/node_modules` absent so there are no JSI headers even for a `-fsyntax-only` pass, and a full bootstrap plus NDK build plus emulator run is past the agent time budget. The C++ change is correct by inspection only. **Someone must build the example app on at least one platform and run the smoke tests before publishing.**
- **Publishing to npm is a human step** and Optimystic unblocks only on a published release, so 3.12.0 in `package.json` does not unblock them. Follow the README's release section, including the new note about not bumping the already-bumped version.
- `merge` still writes with default `WriteOptions` — unchanged on purpose, not requested.
