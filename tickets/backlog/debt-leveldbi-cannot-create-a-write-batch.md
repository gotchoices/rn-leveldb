description: Code written against the library's database interface can now ask for a batch write, but there is no way for that code to create a batch without knowing whether it is talking to the real database or the in-memory test double — so swapping one for the other in tests still does not work.
architecture: Design.md
files: src/index.ts, src/fake.ts
tradeoffs: Adds a method to a published interface, which breaks any outside implementor of it, to serve a substitutability nobody has yet asked for — consumers today just import the concrete class and are fine.
----

# `LevelDBI` has no way to create a write batch

## What is wrong

`src/index.ts` exposes `LevelDBI`, the interface both the real `LevelDB` and the in-memory `FakeLevelDB` implement, and `LevelDBWriteBatchI`, the interface both batch types implement. `LevelDBI` gained a `write(batch, options?)` method in release 3.12.0 (commit `ticket(implement): write-batch-accepts-a-sync-flag`), and `FakeLevelDB` gained a matching `write` plus a `FakeLevelDBWriteBatch` for it to replay.

But there is no `newWriteBatch()` on `LevelDBI` — the only way to get a batch is to name a concrete class (`new LevelDBWriteBatch()` or `new FakeLevelDBWriteBatch()`). So a consumer that holds a `LevelDBI` and wants to write a batch has to know which implementation it actually has, which is the one thing the interface exists to hide. Hand the wrong pairing over and it fails at runtime, not at compile time: `FakeLevelDB.write` throws `expected a FakeLevelDBWriteBatch!`, and the real `LevelDB.write` reaches native and throws `valueToWriteBatch/param-not-a-number`.

The interface already solves this exact problem for iterators: `newIterator(): LevelDBIteratorI` is on `LevelDBI` precisely so a caller never has to name `LevelDBIterator` or `FakeLevelDBIterator`. Batches should follow the same pattern.

TypeScript does not catch the mismatch today because method parameters are compared bivariantly: `LevelDB.write` declares the narrower `LevelDBWriteBatch` while `LevelDBI.write` declares `LevelDBWriteBatchI`, and that is accepted. A factory on the interface removes the need for a caller to pick at all, which is why this is worth doing as a representation change rather than as a runtime check.

## Expected behaviour

A consumer should be able to write code that batches, against `LevelDBI` alone, and run it against either implementation with no change:

```ts
function saveAll(db: LevelDBI, entries: [string, string][], durable: boolean) {
  const batch = db.newWriteBatch();
  try {
    for (const [k, v] of entries) batch.put(k, v);
    db.write(batch, { sync: durable });
  } finally {
    batch.close();
  }
}
```

That is the use case: Optimystic (`gotchoices/optimystic`) routes all of its phone-storage writes through one batch, and its own unit tests want to run that same code path against the fake.

## Scope notes for whoever picks this up

- It is additive for in-repo code (`LevelDB` and `FakeLevelDB` are the only implementors here), but adding a member to an exported interface is a compile-time break for any implementor outside this repo. Decide whether that warrants a major version or is acceptable as a minor.
- Worth deciding at the same time whether `LevelDB.write` should widen its parameter to `LevelDBWriteBatchI` for honesty with the interface, and whether the `instanceof` guard in `FakeLevelDB.write` should remain once a factory makes the mismatch hard to reach.
