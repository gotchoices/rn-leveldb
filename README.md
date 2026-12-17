# rn-leveldb
Sponsored by [GotChoices.org](https://www.gotchoices.org)

Superfast React Native bindings for LevelDB:
* 2-7x faster than AsyncStorage or react-native-sqlite-storage - try the benchmarks under example/!
* completely synchronous, blocking API (even on slow devices, a single read or write takes 0.1ms)
* use it with Flatbuffers to turbo charge your app - support for binary data via ArrayBuffers

## What this package is

`rn-leveldb` is a fork of [`react-native-leveldb`](https://github.com/greentriangle/react-native-leveldb) published under a new npm name.

Key fork feature:
- **Atomic multi-key writes via native LevelDB `WriteBatch`** exposed to JS/TS as `LevelDBWriteBatch` + `db.write(batch)`, optionally synced to disk with `db.write(batch, { sync: true })`.

## Installation

```sh
yarn add rn-leveldb
cd ios && pod install
```

## Usage

```ts
import {LevelDB} from "rn-leveldb";

// Open a potentially new database.
const name = 'example.db';
const createIfMissing = true;
const errorIfExists = false;

const db = new LevelDB(name, createIfMissing, errorIfExists);

// Insert something into the database. Note that the key and the
// value can either be strings or ArrayBuffers. 

// Strings are read & written in utf8.
db.put('key', 'value');

// You can also use ArrayBuffers as input, containing binary data.
const key = new Uint8Array([1, 2, 3]);
const value = new Uint32Array([654321]);
db.put(key.buffer, value.buffer);

// Get values as string or as an ArrayBuffer (useful for binary data).
const readStringValue = db.getStr('key');
const readBufferValue = new Uint32Array(db.getBuf(key.buffer)!);
console.log(readStringValue, readBufferValue);  // logs: value [654321]

// Iterate over a range of values (here, from key "key" to the end.)
let iter = db.newIterator();
for (iter.seek('key'); iter.valid(); iter.next()) {
// There are also *Buf version to access iterators' keys & values.
  console.log(`iterating: "${iter.keyStr()}" / "${iter.valueStr()}"`);
}

// You need to close iterators when you are done with them. 
// Iterators will throw an error if used after this.
iter.close();

db.close();  // Same for databases.

```

## Atomic batch writes

```ts
import {LevelDB, LevelDBWriteBatch} from "rn-leveldb";

const db = new LevelDB('example.db', true, false);
const batch = new LevelDBWriteBatch();
batch.put('k1', 'v1');
batch.put('k2', 'v2');
db.write(batch); // atomic at the LevelDB layer
batch.close();
db.close();
```

### Durable (synced) batch writes

By default LevelDB returns from a write as soon as it has handed the data to the operating system. A crash of the app
process alone loses nothing, but a power cut or kernel crash can lose recent writes. Pass `{ sync: true }` to make
`db.write` return only once the batch is on disk, so it survives those too:

```ts
db.write(batch, { sync: true });
```

This costs an `fsync` per call and is therefore much slower than a default write — on phone storage, dramatically so.
Sync once per group of writes that must be durable together, never per key.

## Contributing

See the [contributing guide](CONTRIBUTING.md) to learn how to contribute to the repository and the development workflow.

## Example app / smoke tests

The included example app runs basic smoke tests (and benchmarks) on startup.

See `CONTRIBUTING.md` for the exact commands to run the example on iOS/Android.

## Vendored LevelDB source

The C++ LevelDB implementation lives **in-tree** under `cpp/leveldb` (it is *not* a
git submodule — the source files are committed directly, so a fresh `git clone`
or `npm install` has everything needed to build).

- **Current version:** LevelDB 1.22 (see `cpp/leveldb/include/leveldb/db.h`).
- **Refreshing it:** `yarn update-leveldb --ref <tag> --repo https://github.com/google/leveldb.git`
  (wraps `scripts/update-leveldb.sh`). This clones the given ref, replaces
  `cpp/leveldb`, and strips nested `.git` metadata. Review the diff, then rebuild
  the example app on both platforms before releasing.
- **Local patch:** `env_posix.cc` / `env_windows.cc` spell the `SingletonEnv`
  atomic memory order as `std::memory_order_relaxed` (backported from
  google/leveldb `main`). Upstream 1.22 and 1.23 use
  `std::memory_order::memory_order_relaxed`, which does **not** compile under
  C++20 (React Native 0.82+ builds pods at C++20, where `std::memory_order` is a
  scoped enum). **If you re-vendor to a LevelDB release newer than 1.23 that
  already contains this fix, this patch can be dropped** — re-check those lines
  after running `update-leveldb`.
- **Not vendored:** `cpp/leveldb/third_party/{googletest,benchmark}` are omitted.
  They are test/benchmark-only deps, never compiled by the Android CMake
  (`LEVELDB_BUILD_TESTS`/`LEVELDB_BUILD_BENCHMARKS` are forced `OFF`) or the iOS
  podspec, so they are excluded from the repo and the published tarball.

## Releasing / publishing to npm

This package is published to npm as [`rn-leveldb`](https://www.npmjs.com/package/rn-leveldb)
(npm owner: `kjeib`; anyone else who publishes must first be added with
`npm owner add <user> rn-leveldb`). npm won't accept a re-publish of an existing version, so
every release needs a version bump. **Don't bump `package.json` in feature
changes**: `yarn release` does the bump.

1. **Commit** everything (including any `cpp/leveldb` updates) on `master`.
2. **Run the checks** on that commit:
   ```sh
   yarn verify       # typescript + lint + jest
   ```
   `yarn verify` does not compile the C++ binding. If `cpp/` changed, build the
   example app and run its smoke tests (`example/src/rnleveldb-smoke-tests.ts`).
3. **Optionally verify the tarball:** `npm publish --dry-run`. Confirm it
   includes `cpp/leveldb/util/env_posix.cc` (with the memory-order fix), the
   built `lib/`, `android/`, `ios/`, and `rn-leveldb.podspec`, and that
   `cpp/leveldb/third_party` is absent.
4. **Release.** npm auth comes from the `NPM_TOKEN` environment variable via the
   committed `.npmrc`. Set it to an npm token for an account with publish rights
   on `rn-leveldb`, and check it with `npm whoami`. Don't put tokens in committed
   files. `.yarnrc.yml` reads the same variable, but Yarn 1 ignores that file, so `.npmrc` is the one npm uses. Run
   `gh auth login` for the GitHub release. Then:
   ```sh
   yarn release
   ```
   This runs these steps in order, stopping at the first failure:
   - `scripts/release-preflight.mjs`: shows the git state and asks you to type
     `release`.
   - `yarn bump` ([bumpp]): prompts for the new version, then commits
     `chore: release vX.Y.Z`, tags `vX.Y.Z` and pushes.
   - `yarn pub`: runs `npm publish`. The `prepare` hook (`bob build`) builds
     `lib/`.
   - `yarn await-published`: waits until npm lists the version *and* serves its
     tarball.
   - `yarn gh-release`: creates the GitHub release for `vX.Y.Z`. It uses
     `.release-notes.pending.md` (untracked) as the notes if that file exists,
     otherwise GitHub's generated notes.

   If a step after `yarn pub` fails, the package is already on npm. Re-run just
   the remaining steps (`yarn await-published`, then `yarn gh-release`).
5. **Consume it** in a host app: bump the `rn-leveldb` dependency to the new
   version, `yarn install`, then `cd ios && pod install`, and rebuild.

[bumpp]: https://github.com/antfu-collective/bumpp

## License

MIT
