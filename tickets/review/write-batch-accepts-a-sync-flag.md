description: Review the new optional `{ sync: true }` argument on `db.write(batch)`, which makes a batch write wait until the data is actually on disk so it survives a power cut.
files: cpp/react-native-leveldb.cpp, src/index.ts, src/fake.ts, src/fake.test.ts, example/src/rnleveldb-smoke-tests.ts, README.md, Design.md, package.json
difficulty: easy
----

# Review: write batch accepts a sync flag

Requested by Optimystic (`gotchoices/optimystic`, ticket `react-native-storage-syncs-once-rn-leveldb-can`, GitHub issue gotchoices/rn-leveldb#2). Their phone storage routes every native write through one `db.write(batch)` call and needs that one call to be able to sync.

## What landed

**Native — `cpp/react-native-leveldb.cpp`, `leveldbWriteWriteBatch`.** Arity on `createFromHostFunction` went 2 → 3 (comment updated to `dbs index, batches index, optional syncBool`). The body now builds a `leveldb::WriteOptions` and sets `writeOptions.sync = count >= 3 && arguments[2].isBool() && arguments[2].getBool();`, then passes it to `db->Write`. `leveldb::WriteOptions` is default-constructible with `bool sync = false`, so a default-constructed value still means today's behaviour.

Note the deliberate asymmetry with the neighbouring `leveldbMerge`, which *throws* `merge/batchMerge-param-not-a-boolean` on a non-boolean. This one does not throw, by the ticket's explicit instruction: the module is shared with `@quereus/plugin-react-native-leveldb` and existing two-argument apps, so a missing / `undefined` / non-boolean third argument must silently mean `sync = false`. A reviewer who thinks this should throw is re-opening a settled call — the rationale is in the comment at the site.

**JS — `src/index.ts`.** `LevelDB.write(batch, options?: { sync?: boolean })` passes `options?.sync === true` as the third argument (strict `=== true`, so a truthy non-boolean from JS becomes `false` on both sides). `write` is now declared on the `LevelDBI` interface too, with the doc comment covering what `sync` guarantees and that it costs an fsync. A closed-DB guard was added to `write`, matching the wording style of `newIterator` / `merge`.

**Fake — `src/fake.ts`.** This is the one place the work exceeded the ticket's literal TODO, and is the main thing worth a reviewer's judgment. The ticket said "mirror it in `FakeLevelDB` … (which accepts and ignores the flag)", but `FakeLevelDB` had **no `write` method at all** — adding `write` to `LevelDBI` made the fake stop compiling. The real `LevelDBWriteBatch` keeps its operations natively where JS cannot read them back, so the fake cannot replay an arbitrary `LevelDBWriteBatchI`. So a new `FakeLevelDBWriteBatch` was added: it records `['put', k, v]` / `['delete', k]` into an `ops` array, `close()` sets `ops = null` and further use throws (mirroring the native batch, per the existing `WriteBatch close -> further use throws` smoke test). `FakeLevelDB.write` throws if handed anything that is not a `FakeLevelDBWriteBatch`, otherwise replays the ops in order; the options argument is accepted and ignored, since the fake has no disk.

Reviewer calls to make here: (a) is adding a whole fake batch type the right response, versus the narrower alternative of having `FakeLevelDB.write` simply throw "not supported"? The replay version was chosen because a fake whose `write` throws is unusable for any consumer whose code path goes through a batch — which is precisely Optimystic's. (b) The `instanceof` check means a consumer that constructs the *real* `LevelDBWriteBatch` and hands it to a `FakeLevelDB` gets a clear error rather than silent data loss; that seemed better than a silent no-op, but it is a taste call.

**Docs.** README gained a `### Durable (synced) batch writes` subsection under "Atomic batch writes": what the default gives (survives a process crash, not a power cut / kernel crash), what `{ sync: true }` gives, and that it costs an fsync per call so you sync per group of writes, not per key. The feature bullet at the top mentions it. `Design.md` gained a "Durability of a batch write" bullet in the "Batch writes / transactions" section, including the four things deliberately *not* provided (no flag on `put`/`delete`, no standalone `sync()`, no database-wide always-sync option, no change to recovery options) so they are not re-argued.

**Version.** `package.json` 3.11.1 → 3.12.0.

## Tests

- `example/src/rnleveldb-smoke-tests.ts` — **`WriteBatch: write with { sync: true }`**: writes a two-key batch with `{ sync: true }` and reads both keys back. Verifies the third argument is accepted end to end through JSI and that the batch still lands. Durability itself cannot be observed in-process; the test does not attempt it, and a comment at the test says so.
- `src/fake.test.ts` — **`FakeLevelDB.write replays a batch in order`**: covers the new replay logic (later put wins, later delete wins, deleting an absent key is not an error, the sync option is ignored). This is the only coverage of logic that exists nowhere but the fake. A reviewer may reasonably argue a test of a test double does not pay for itself; the counter-argument is that consumers' own unit tests run against this fake, so a wrong replay silently corrupts their results.

No test was added for the two-argument-caller or non-boolean-third-argument paths: both are single-expression native behaviour verified by inspection, and the existing batch smoke tests are themselves the two-argument regression (they still call `db.write(b)`).

## Known gaps — read these before signing off

- **The native code was never compiled.** This is the significant gap. The host is Windows, so iOS is out; `example/node_modules` is not installed, so there are no JSI headers to compile against even for a `-fsyntax-only` check, and no C++ compiler is on `PATH`. A full `yarn bootstrap` plus a Gradle/NDK build of vendored LevelDB plus an emulator run is well past the 10-minute agent budget. So the ticket's "build the example app on at least one platform and run the smoke tests" step was **not** performed: the C++ change is correct by inspection against `cpp/leveldb/include/leveldb/options.h` only. **Someone must build and run the example smoke tests before this is published.**
- **`yarn typescript` exits 2**, but every one of its 83 errors is inside the `tess/` git submodule (the ticket runner's own tooling, which has its own tsconfig and uninstalled deps); the root `tsconfig.json` has no `exclude`, so it sweeps them. Filtered to this project's sources — `yarn typescript 2>&1 | grep -E "^(src|example)/"` — the run is clean. **`yarn lint` cannot run at all**: `@react-native-community/eslint-config` is referenced from `package.json` but not installed. Both are pre-existing and recorded in `tickets/.pre-existing-error.md`; neither was worked around.
- `yarn test` passes: 3/3 in `src/fake.test.ts`.
- **Publishing to npm is still owed** and is a human step (see the publishing workflow in README / CONTRIBUTING). Optimystic's ticket unblocks only on a published release, so 3.12.0 sitting in `package.json` does not unblock them.
- `merge` still writes with default `WriteOptions` — unchanged on purpose, not requested.

## How to exercise it

```ts
const db = new LevelDB('example.db', true, false);
const batch = new LevelDBWriteBatch();
batch.put('k1', 'v1');
db.write(batch, { sync: true });   // returns only once on disk
db.write(batch, { sync: false });  // today's behaviour
db.write(batch);                   // today's behaviour
db.write(batch, {} as any);        // today's behaviour, must not throw
batch.close();
db.close();
```

A closed DB throws `LevelDB.write: could not write, the DB was closed!` rather than reaching native with an `undefined` ref.
