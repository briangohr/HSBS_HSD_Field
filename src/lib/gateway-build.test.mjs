// The HSBS GW flow builder's own checks, run on every PR (Codex review of PR 76, P2). The builder
// is Python and is not run by CI otherwise, so a change that breaks a rule the live flow depends
// on would import cleanly and fail later. Each rule here is checked on the real definition and on
// a copy broken on purpose. Writes nothing and needs no secret: the build uses a placeholder.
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

test('patch answers the etag of its own write, from the Merge_row answer headers', () => {
  const etag = py("print(d['actions']['Op']['cases']['Patch']['actions']['Patch_200']['inputs']['body']['etag'])");
  assert.match(etag, /outputs\('Merge_row'\)\?\['headers'\]/);
  assert.doesNotMatch(etag, /body\(/);
});

test('a read after the write is refused: it could hand back another writer version', () => {
  const out = refusal("pa['Get_after'] = m.sp('GET', 'x', {'Merge_row': m.OK})\npa['Patch_200']['runAfter'] = {'Get_after': m.OK}\npa['Patch_200']['inputs']['body']['etag'] = \"@body('Get_after')?['odata.etag']\"");
  assert.match(out, /^refused: patch/);
});

test('a read added beside the write is refused too', () => {
  assert.match(refusal("pa['Get_after'] = m.sp('GET', 'x', {'Merge_row': m.OK})"), /^refused: patch must not read after the write/);
});

test('an etag from anywhere but the write answer is refused', () => {
  assert.match(refusal("pa['Patch_200']['inputs']['body']['etag'] = \"@triggerBody()?['etag']\""), /^refused: patch etag must come from the Merge_row answer/);
});
