// The HSBS GW flow builder's checks, on the shipped definition and on copies broken on purpose.
// The Python builder runs nowhere else in CI. Writes nothing and needs no secret.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

const BUILDER = 'docs/build/gateway/build_gateway_package.py';

/** Run `body` in Python with the builder loaded as `m` and its definition as `d`. */
function py(body) {
  const script = [
    'import copy, importlib.util',
    `spec = importlib.util.spec_from_file_location('builder', ${JSON.stringify(BUILDER)})`,
    'm = importlib.util.module_from_spec(spec)',
    'spec.loader.exec_module(m)',
    "d = m.definition('x' * 16)",
    body,
  ].join('\n');
  return execFileSync('python3', ['-I', '-B', '-c', script], { encoding: 'utf8' }).trim();
}

/** 'refused: <reason>' when check() rejects the broken copy, else 'passed'. */
const refusal = (breakIt) =>
  py(`bad = copy.deepcopy(d)\npa = bad['actions']['Op']['cases']['Patch']['actions']\n${breakIt}\ntry:\n    m.check(bad)\n    print('passed')\nexcept AssertionError as e:\n    print('refused: ' + str(e))`);

test('the shipped definition passes the builder checks', () => {
  assert.equal(py("m.check(d)\nprint('ok')"), 'ok');
});

test('patch answers exactly the ETag header of its own write, with no fallback', () => {
  const etag = py("print(d['actions']['Op']['cases']['Patch']['actions']['Patch_200']['inputs']['body']['etag'])");
  assert.equal(etag, "@coalesce(outputs('Merge_row')?['headers']?['ETag'], outputs('Merge_row')?['headers']?['etag'])");
});

test('a fallback to the request etag is refused: a stale version would pass as the new one', () => {
  const fallback = "@coalesce(outputs('Merge_row')?['headers']?['ETag'], outputs('Merge_row')?['headers']?['etag'], triggerBody()?['etag'])";
  assert.match(refusal(`pa['Patch_200']['inputs']['body']['etag'] = ${JSON.stringify(fallback)}`), /^refused: patch etag must come from the Merge_row answer/);
});

test('a read after the write is refused: it could hand back another writer version', () => {
  const out = refusal("pa['Get_after'] = m.sp('GET', 'x', {'Merge_row': m.OK})\npa['Patch_200']['runAfter'] = {'Get_after': m.OK}\npa['Patch_200']['inputs']['body']['etag'] = \"@body('Get_after')?['odata.etag']\"");
  assert.match(out, /^refused: patch/);
});

test('a read added beside the write is refused too', () => {
  assert.match(refusal("pa['Get_after'] = m.sp('GET', 'x', {'Merge_row': m.OK})"), /^refused: patch must not read after the write/);
});

test('a read nested in a Scope after the write is refused', () => {
  const scope = "{'type': 'Scope', 'runAfter': {'Merge_row': m.OK}, 'actions': {'Get_after': m.sp('GET', 'x', {})}}";
  assert.match(refusal(`pa['After_scope'] = ${scope}`), /^refused: patch must not read after the write: \['Get_after'\]/);
});

test('a read nested in an If branch is refused', () => {
  const branch = "m.cond({'equals': [True, True]}, {}, {'Get_after': m.sp('GET', 'x', {})}, {'Merge_row': m.OK})";
  assert.match(refusal(`pa['After_if'] = ${branch}`), /^refused: patch must not read after the write: \['Get_after'\]/);
});

test('an etag from anywhere but the write answer is refused', () => {
  assert.match(refusal("pa['Patch_200']['inputs']['body']['etag'] = \"@triggerBody()?['etag']\""), /^refused: patch etag must come from the Merge_row answer/);
});
