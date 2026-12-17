import {
  arraybufGt,
  FakeLevelDB,
  FakeLevelDBWriteBatch,
  toArraybuf,
  toString,
} from './fake';

test('arraybufGt', () => {
  expect(arraybufGt(toArraybuf('dbMeta'), toArraybuf('dbMeta'))).toEqual(false);
  expect(arraybufGt(toArraybuf('db.farm'), toArraybuf('dbMeta'))).toEqual(
    false
  );
  expect(arraybufGt(toArraybuf('dbMeta'), toArraybuf('db.farm'))).toEqual(true);
  expect(arraybufGt(toArraybuf('dbMeta'), toArraybuf('dbMetaverse'))).toEqual(
    false
  );
  expect(arraybufGt(toArraybuf('dbMetaverse'), toArraybuf('dbMeta'))).toEqual(
    true
  );

  expect(toString(toArraybuf('dbMeta'))).toEqual('dbMeta');
});

test('FakeLevelDB', () => {
  const db = new FakeLevelDB();
  db.put('dbMeta', 'a');
  expect(db.kv?.map((x) => [toString(x[0]), toString(x[1])])).toEqual([
    ['dbMeta', 'a'],
  ]);

  db.put('dbMeta', 'b');
  expect(db.kv?.map((x) => [toString(x[0]), toString(x[1])])).toEqual([
    ['dbMeta', 'b'],
  ]);

  db.put('db.farm.1', 'c');
  expect(db.kv?.map((x) => toString(x[0]))).toEqual(['db.farm.1', 'dbMeta']);

  db.put('dbMeta', 'd');
  expect(db.kv?.map((x) => toString(x[0]))).toEqual(['db.farm.1', 'dbMeta']);

  db.put('db.farm.0', 'e');
  expect(db.kv?.map((x) => toString(x[0]))).toEqual([
    'db.farm.0',
    'db.farm.1',
    'dbMeta',
  ]);

  db.put('dbMeta', 'f');
  expect(db.kv?.map((x) => toString(x[0]))).toEqual([
    'db.farm.0',
    'db.farm.1',
    'dbMeta',
  ]);

  db.put('dbMetaverse', 'g');
  expect(db.kv?.map((x) => toString(x[0]))).toEqual([
    'db.farm.0',
    'db.farm.1',
    'dbMeta',
    'dbMetaverse',
  ]);
  expect(db.getStr('dbMeta')).toEqual('f');
});

// The fake replays its own recorded operations (the native batch keeps them where JS cannot read them back), so the
// ordering and the put/delete branch are logic that only lives here.
test('FakeLevelDB.write replays a batch in order', () => {
  const db = new FakeLevelDB();
  db.put('keep', 'original');

  const batch = new FakeLevelDBWriteBatch();
  batch.put('a', '1');
  batch.put('a', '2'); // later put wins
  batch.put('b', '1');
  batch.delete('b'); // later delete wins
  batch.delete('missing'); // deleting an absent key is not an error
  db.write(batch, { sync: true }); // the fake has no disk, so sync is accepted and ignored
  batch.close();

  expect(db.getStr('a')).toEqual('2');
  expect(db.getStr('b')).toEqual(null);
  expect(db.getStr('keep')).toEqual('original');
});
