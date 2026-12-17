description: `db.write(batch)` always writes with LevelDB's default `sync = false`, so a caller cannot ask for a batch to reach disk before the call returns, and a power cut or OS crash can lose writes the caller already treated as saved. Add an optional `{ sync?: boolean }` argument that sets `leveldb::WriteOptions.sync` for that batch write.
files: cpp/react-native-leveldb.cpp, src/index.ts, src/fake.ts, example/src/rnleveldb-smoke-tests.ts, README.md, Design.md, package.json
difficulty: easy
----

Requested by Optimystic (`gotchoices/optimystic`, ticket `react-native-storage-syncs-once-rn-leveldb-can`, and GitHub issue gotchoices/rn-leveldb#2). Optimystic's phone storage routes every native write through one `db.write(batch)` call and needs that one call to be able to sync; nothing else.

# Write batch accepts a sync flag

## What is missing

`leveldbWriteWriteBatch` in `cpp/react-native-leveldb.cpp` calls `db->Write(leveldb::WriteOptions(), batch)`. `WriteOptions().sync` is false, and no JavaScript method takes a sync flag. LevelDB's own documentation for `sync = false`: "if the machine crashes, some recent writes may be lost" (a process crash alone loses nothing; a power cut or kernel crash can). A caller that has to tell other machines "I hold this write" needs a way to make the write survive a power cut first.

## The API

```ts
class LevelDB {
	/** As before, plus: `options.sync` true writes the batch with `leveldb::WriteOptions.sync = true`,
	 *  so the call returns only after the write is on disk. Omitted or false keeps today's behaviour. */
	write(batch: LevelDBWriteBatch, options?: { sync?: boolean }): void;
}
```

- **Native:** `leveldbWriteWriteBatch` takes an optional third argument, a boolean. Read it only when `count >= 3` and the value is a boolean; anything else (missing, `undefined`, `null`) means `sync = false`, so an existing caller passing two arguments is unchanged. Build `leveldb::WriteOptions opts; opts.sync = …;` and pass it to `db->Write`. Update the arity comment/number on the `createFromHostFunction` call.
- **JS:** `LevelDB.write` passes `options?.sync === true` as the third argument. Add `write` to the `LevelDBI` interface in `src/index.ts` (it is currently only on the class) with the same signature, and mirror it in `FakeLevelDB` in `src/fake.ts` (which accepts and ignores the flag — the fake has no disk).
- **Keep the closed-DB check consistent** with the other methods: if `write` has no guard for `this.ref === undefined` today, add the same guard `newIterator` and `merge` have.

Decided upstream, recorded here so they are not re-argued:

- **No flag on `put` and `delete`.** Not needed by the requester (all its writes go through a batch). Harmless to add later; out of scope now.
- **No separate `sync()` method.** LevelDB has none; emulating it with a synced write of an empty batch syncs only the current log file, so unsynced writes left in an older log file after a rotation would not be covered.
- **No database-wide "always sync" open option.** Every write would then pay a sync; the requester explicitly wants to choose per write group on phones.
- **No change to LevelDB's recovery options** (e.g. stopping at the first damaged log record). The requester's own journal handles that.

## Edge cases & interactions

- **Two-argument callers** (existing apps, and `@quereus/plugin-react-native-leveldb`, which shares this native module) must behave exactly as before — verified by inspection of the `count`/type check, and by the existing batch smoke tests still passing.
- **Non-boolean third argument** (e.g. `{}` passed straight through by a buggy caller, or a number): treat as `sync = false`, do not throw — by inspection.
- **Failed synced write:** `db->Write` returns a non-OK status (e.g. disk full, fsync error); the existing `throw jsi::JSError(... status.ToString())` path covers it — by inspection.
- **`merge`** also writes with default options; leave it unchanged (not requested).
- **Cost:** a synced write is an fsync per call, so it is much slower than today's write. Say so in the README so callers sync per group of writes, not per key.

## Verification

- Add one smoke test in `example/src/rnleveldb-smoke-tests.ts`: a batch written with `{ sync: true }` is readable afterwards (proves the argument is accepted end to end through JSI). Durability itself cannot be tested in-process; do not try.
- Build the example app on at least one platform and run the smoke tests.
- Existing smoke tests pass unchanged.

## TODO

- [ ] `cpp/react-native-leveldb.cpp`: optional boolean third argument to `leveldbWriteWriteBatch` → `WriteOptions.sync`.
- [ ] `src/index.ts`: `write(batch, options?: { sync?: boolean })` on `LevelDB` and on `LevelDBI`; closed-DB guard if missing.
- [ ] `src/fake.ts`: `FakeLevelDB.write` accepts the options argument.
- [ ] Smoke test for `{ sync: true }` in `example/src/rnleveldb-smoke-tests.ts`.
- [ ] README "Atomic batch writes": document `{ sync: true }`, what it guarantees (survives power loss once the call returns) and its cost. Note it in `Design.md` alongside the batch-write section.
- [ ] Bump the version in `package.json` (minor: new optional argument, 3.12.0). Publishing to npm is a human step (see the publishing workflow in the README/CONTRIBUTING); say in the review handoff that it is still owed, since Optimystic's ticket unblocks only on a published release.
