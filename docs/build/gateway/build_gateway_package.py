#!/usr/bin/env python3
"""Build the import package for the HSBS GW Field gateway flow (lean rebuild G0).

Usage: build_gateway_package.py <template-3F-package.zip> <secret-file> <out.zip> [--update]

The template supplies only the package frame and the two connection references (SharePoint
and Office 365 Outlook, both Brian's). The flow definition is written here from scratch.
Without --update the package can only create a new flow. With --update the import page also
offers "Update": pick exactly "HSBS GW Field gateway (new site)" there. An Update import turns
the flow Off; turn it back On. The trigger URL stays the same.

What the build refuses:
- createArray() with no arguments fails at run time. Use json('[]'). (Failed live 11/29/2026.)
- removeProperty() refuses a property name with a dot (odata.etag). Rename first. (Same.)
- A create, patch or send that may retry. A timed-out call may have worked, and a retry would
  write or mail twice (Microsoft Learn, Office 365 Outlook connector, timeouts).

The secret is read from a file and written only into the package. Never print it.
Contract: docs/field-flow-contract.md, "HSBS GW". Allowlist: allowlist.json beside this file.
"""
import json
import pathlib
import re
import sys
import uuid
import zipfile

SITE = 'https://henryscheininc.sharepoint.com/sites/HSBSField'
HERE = pathlib.Path(__file__).parent
ALLOW = json.loads((HERE / 'allowlist.json').read_text())
SECURE = {'secureData': {'properties': ['inputs', 'outputs']}}
# Compose, Parse JSON and Response take only inputs; securing inputs also hides their outputs.
SECURE_IN = {'secureData': {'properties': ['inputs']}}
SP = {'apiId': '/providers/Microsoft.PowerApps/apis/shared_sharepointonline', 'connectionName': 'shared_sharepointonline', 'operationId': 'HttpRequest'}
MAIL = {'apiId': '/providers/Microsoft.PowerApps/apis/shared_office365', 'connectionName': 'shared_office365', 'operationId': 'SendEmailV2'}
AUTH = "@parameters('$authentication')"

def respond(status, body, after):
    return {'type': 'Response', 'kind': 'Http', 'runAfter': after,
            'inputs': {'statusCode': status, 'headers': {'Content-Type': 'application/json'}, 'body': body}}

def stop(after):
    return {'type': 'Terminate', 'inputs': {'runStatus': 'Succeeded'}, 'runAfter': after}

def compose(value, after, secure=True):
    a = {'type': 'Compose', 'inputs': value, 'runAfter': after}
    if secure:
        a['runtimeConfiguration'] = SECURE_IN
    return a

def sp(method, uri, after, headers=None, body=None):
    params = {'dataset': SITE, 'parameters/method': method, 'parameters/uri': uri,
              'parameters/headers': headers or {'Accept': 'application/json;odata=minimalmetadata'}}
    if body is not None:
        params['parameters/body'] = body
    return {'type': 'OpenApiConnection', 'runAfter': after, 'runtimeConfiguration': SECURE,
            'inputs': {'host': SP, 'parameters': params, 'authentication': AUTH}}

def cond(expr, yes, no, after):
    return {'type': 'If', 'expression': expr, 'actions': yes, 'else': {'actions': no}, 'runAfter': after}

def select(frm, mapping, after):
    return {'type': 'Select', 'inputs': {'from': frm, 'select': mapping}, 'runAfter': after, 'runtimeConfiguration': SECURE}

def filt(frm, where, after):
    return {'type': 'Query', 'inputs': {'from': frm, 'where': where}, 'runAfter': after, 'runtimeConfiguration': SECURE}

OK = ['Succeeded']
BAD = ['Failed', 'TimedOut']
B = "triggerBody()"
L = "outputs('List_rules')"
LIST_URI = f"concat('_api/web/lists(guid''', {L}?['guid'], ''')/items')"

# A failed SharePoint write: 400, 404 and 412 are a clear no, anything else may have happened.
def write_failed(name, after):
    code = f"outputs('{name}')?['statusCode']"
    return cond(
        {'equals': [f'@{code}', 412]},
        {f'{name}_412': respond(412, {'ok': False, 'error': 'etag'}, {}), f'{name}_412_stop': stop({f'{name}_412': OK})},
        {f'{name}_clear': cond(
            {'or': [{'equals': [f'@{code}', 400]}, {'equals': [f'@{code}', 404]}]},
            {f'{name}_no': respond(f'@{code}', {'ok': False, 'error': 'failed'}, {}), f'{name}_no_stop': stop({f'{name}_no': OK})},
            {f'{name}_maybe': respond(502, {'ok': False, 'error': 'maybe'}, {}), f'{name}_maybe_stop': stop({f'{name}_maybe': OK})},
            {})},
        {name: BAD})

# The names of a fields object's keys, via the XML round trip (PA has no keys()).
KEYS_FROM = f"@xpath(xml(json(concat('{{\"r\":', string({B}?['fields']), '}}'))), '/r/*')"
KEY_NAME = "@xpath(item(), 'name(/*)')"

def keys_guard(op, after):
    """Field keys must be on the list's allowlist for this op. Action names carry the op:
    names must be unique across the whole flow."""
    P = op.capitalize()
    return {
        f'{P}_field_keys': select(KEYS_FROM, KEY_NAME, after),
        f'{P}_bad_keys': filt(f"@body('{P}_field_keys')", f"@not(contains({L}?['{op}'], item()))", {f'{P}_field_keys': OK}),
        f'{P}_keys_ok': cond(
            {'and': [{'greater': [f"@length(body('{P}_field_keys'))", 0]}, {'equals': [f"@length(body('{P}_bad_keys'))", 0]}]},
            {}, {f'{P}_keys_403': respond(403, {'ok': False, 'error': 'not_allowed'}, {}), f'{P}_keys_stop': stop({f'{P}_keys_403': OK})},
            {f'{P}_bad_keys': OK}),
    }

def list_guard(op, after):
    P = op.capitalize()
    ok = {'and': [{'not': {'equals': [f'@{L}', None]}}, {'greater': [f"@length(coalesce({L}?['{op}'], json('[]')))", 0]}]}
    return cond(ok, {}, {f'{P}_list_403': respond(403, {'ok': False, 'error': 'not_allowed'}, {}), f'{P}_list_stop': stop({f'{P}_list_403': OK})}, after)

# ---- read ----
# A clause value as OData: null, a quoted string (quotes doubled), 1 or 0, or a number.
VAL = ("if(equals(item()?['value'], null), 'null', "
       "if(equals(string(item()?['value']), item()?['value']), concat('''', replace(string(item()?['value']), '''', ''''''), ''''), "
       "if(or(equals(item()?['value'], true), equals(item()?['value'], false)), if(equals(item()?['value'], true), '1', '0'), "
       "string(item()?['value']))))")
# Offset paging is refused: SharePoint ignores $skip on list items. contains() on an object
# checks its keys, so only a top-level skip property counts, never a value that reads "skip".
NO_SKIP = f"@contains({B}, 'skip')"
read_actions = {
    'Read_list_ok': list_guard('read', {}),
    'Sel': compose(f"@if(empty(coalesce({B}?['select'], json('[]'))), {L}?['read'], {B}?['select'])", {'Read_list_ok': OK}),
    'Where': compose(f"@coalesce({B}?['where'], json('[]'))", {'Sel': OK}),
    'Where_cols': select("@outputs('Where')", "@item()?['column']", {'Where': OK}),
    'Bad_cols': filt(f"@union(outputs('Sel'), body('Where_cols'))", f"@not(contains(union({L}?['read'], createArray('ID')), item()))", {'Where_cols': OK}),
    'Bad_ops': filt("@outputs('Where')",
                    "@not(or(contains(createArray('eq', 'ne'), item()?['op']), and(equals(item()?['op'], 'gt'), equals(item()?['column'], 'ID'), equals(string(int(string(item()?['value']))), string(item()?['value'])), greaterOrEquals(int(string(item()?['value'])), 0))))",
                    {'Bad_cols': OK}),
    'Gt_ops': filt("@outputs('Where')", "@equals(item()?['op'], 'gt')", {'Bad_ops': OK}),
    'Top': compose(f"@coalesce({B}?['top'], 100)", {'Gt_ops': OK}, secure=False),
    'Cols_ok': cond({'equals': ["@length(body('Bad_cols'))", 0]}, {},
                    {'Cols_403': respond(403, {'ok': False, 'error': 'not_allowed'}, {}), 'Cols_stop': stop({'Cols_403': OK})}, {'Top': OK}),
    'Shape_ok': cond({'and': [{'equals': ["@length(body('Bad_ops'))", 0]}, {'lessOrEquals': ["@length(outputs('Where'))", 10]},
                              {'greaterOrEquals': ["@outputs('Top')", 1]}, {'lessOrEquals': ["@outputs('Top')", 500]},
                              {'lessOrEquals': ["@length(body('Gt_ops'))", 1]},
                              {'equals': [NO_SKIP, False]}]}, {},
                     {'Shape_400': respond(400, {'ok': False, 'error': 'bad_request'}, {}), 'Shape_stop': stop({'Shape_400': OK})}, {'Cols_ok': OK}),
    'Clauses': select("@outputs('Where')", f"@concat(item()?['column'], ' ', item()?['op'], ' ', {VAL})", {'Shape_ok': OK}),
    'Filter': compose("@join(body('Clauses'), ' and ')", {'Clauses': OK}),
    'Get_rows': sp('GET', f"@concat({LIST_URI}, '?$select=', join(union(createArray('ID'), outputs('Sel')), ','), "
                          f"if(empty(outputs('Filter')), '', concat('&$filter=', encodeUriComponent(outputs('Filter')))), "
                          f"'&$orderby=ID%20asc&$top=', string(outputs('Top')))", {'Filter': OK}),
    'Rows': select("@body('Get_rows')?['value']",
                   {'id': "@item()?['ID']", 'etag': "@item()?['odata.etag']",
                    # removeProperty refuses names with a dot, so rename the odata.* keys first. In compact
                    # JSON a key starts right after { or , while a quote inside a value is escaped as \".
                    'fields': "@removeProperty(removeProperty(removeProperty(removeProperty(removeProperty(removeProperty("
                              "json(replace(replace(string(item()), '{\"odata.', '{\"odata_'), ',\"odata.', ',\"odata_')), "
                              "'odata_type'), 'odata_id'), 'odata_etag'), 'odata_editLink'), 'Id'), 'ID')"},
                   {'Get_rows': OK}),
    # One catch for the read: Get_rows failed (Rows is then skipped) or Rows failed.
    'Get_failed': cond({'equals': [True, True]}, {'Read_502': respond(502, {'ok': False, 'error': 'failed'}, {}), 'Read_502_stop': stop({'Read_502': OK})}, {}, {'Rows': BAD + ['Skipped']}),
    'Read_200': respond(200, {'ok': True, 'items': "@body('Rows')",
                              'next': "@if(equals(length(body('Rows')), outputs('Top')), last(body('Rows'))?['id'], null)"}, {'Rows': OK}),
}

# ---- create ----
create_actions = {'Create_list_ok': list_guard('create', {})}
create_actions.update(keys_guard('create', {'Create_list_ok': OK}))
create_actions.update({
    'Create_body': compose(f"@{B}?['fields']", {'Create_keys_ok': OK}),
    'Create_row': sp('POST', f"@{LIST_URI}", {'Create_body': OK},
                     {'Accept': 'application/json;odata=minimalmetadata', 'Content-Type': 'application/json;odata=nometadata'},
                     "@outputs('Create_body')"),
    'Create_fail': write_failed('Create_row', {}),
    'Create_200': respond(200, {'ok': True, 'id': "@body('Create_row')?['ID']", 'etag': "@body('Create_row')?['odata.etag']"}, {'Create_row': OK}),
})
create_actions['Create_fail']['runAfter'] = {'Create_row': BAD}

# ---- patch ----
ITEM_URI = f"concat({LIST_URI}, '(', string(int({B}?['id'])), ')')"
PATCH_ETAG = "@coalesce(outputs('Merge_row')?['headers']?['ETag'], outputs('Merge_row')?['headers']?['etag'])"
patch_actions = {'Patch_list_ok': list_guard('patch', {})}
patch_actions.update(keys_guard('patch', {'Patch_list_ok': OK}))
patch_actions.update({
    'Patch_body': compose(f"@{B}?['fields']", {'Patch_keys_ok': OK}),
    'Patch_etag': compose(f"@string({B}?['etag'])", {'Patch_body': OK}, secure=False),
    'Merge_row': sp('POST', f"@{ITEM_URI}", {'Patch_etag': OK},
                    {'IF-MATCH': "@outputs('Patch_etag')", 'X-HTTP-Method': 'MERGE',
                     'Content-Type': 'application/json;odata=nometadata', 'Accept': 'application/json;odata=nometadata'},
                    "@outputs('Patch_body')"),
    'Merge_fail': write_failed('Merge_row', {}),
    # Etag from the write's own answer, never a read (contract, patch).
    'Patch_200': respond(200, {'ok': True, 'etag': PATCH_ETAG}, {'Merge_row': OK}),
})
patch_actions['Merge_fail']['runAfter'] = {'Merge_row': BAD}

# A write or send that timed out may have happened. The connector's default retry would then
# write or mail twice, so these never retry: the caller gets "maybe" and decides.
NO_RETRY = ('Create_row', 'Merge_row', 'Send_mail')

# ---- send ----
ALLOW_URI = f"concat('_api/web/lists(guid''', '{ALLOW['_mailAllowGuid']}', ''')/items?$select=Title&$top=500')"
send_actions = {
    'Get_allow': sp('GET', f"@{ALLOW_URI}", {}),
    'Allow_failed': cond({'equals': [True, True]}, {'Allow_400': respond(400, {'ok': False, 'error': 'failed'}, {}), 'Allow_400_stop': stop({'Allow_400': OK})}, {}, {'Get_allow': BAD}),
    'Allowed': select("@body('Get_allow')?['value']", "@toLower(trim(string(item()?['Title'])))", {'Get_allow': OK}),
    'To': compose(f"@coalesce({B}?['to'], json('[]'))", {'Allowed': OK}),
    'Cc': compose(f"@coalesce({B}?['cc'], json('[]'))", {'To': OK}),
    'Bad_to': filt("@union(outputs('To'), outputs('Cc'))", "@not(contains(body('Allowed'), toLower(trim(string(item())))))", {'Cc': OK}),
    'Mail_ok': cond({'and': [{'greater': ["@length(outputs('To'))", 0]}, {'equals': ["@length(body('Bad_to'))", 0]}]}, {},
                    {'Mail_403': respond(403, {'ok': False, 'error': 'recipient_not_allowed'}, {}), 'Mail_stop': stop({'Mail_403': OK})}, {'Bad_to': OK}),
    'Send_mail': {'type': 'OpenApiConnection', 'runAfter': {'Mail_ok': OK}, 'runtimeConfiguration': SECURE,
                  'inputs': {'host': MAIL, 'authentication': AUTH, 'parameters': {
                      'emailMessage/To': "@join(outputs('To'), ';')",
                      'emailMessage/Cc': "@join(outputs('Cc'), ';')",
                      'emailMessage/ReplyTo': f"@coalesce({B}?['replyTo'], '')",
                      'emailMessage/Subject': f"@{B}?['subject']",
                      'emailMessage/Body': f"@{B}?['html']",
                      'emailMessage/Importance': f"@coalesce({B}?['importance'], 'Normal')"}}},
    # Anything before the send failed (Mail_ok skipped): no mail went out, so a clear failure.
    'Pre_failed': cond({'equals': [True, True]}, {'Pre_400': respond(400, {'ok': False, 'error': 'failed'}, {}), 'Pre_400_stop': stop({'Pre_400': OK})}, {}, {'Mail_ok': BAD + ['Skipped']}),
    'Send_failed': cond({'equals': [True, True]}, {'Send_502': respond(502, {'ok': False, 'error': 'maybe'}, {}), 'Send_502_stop': stop({'Send_502': OK})}, {}, {'Send_mail': BAD}),
    'Send_200': respond(200, {'ok': True}, {'Send_mail': OK}),
}

for actions, name in ((create_actions, 'Create_row'), (patch_actions, 'Merge_row'), (send_actions, 'Send_mail')):
    actions[name]['inputs']['retryPolicy'] = {'type': 'none'}

lists = {k: v for k, v in ALLOW.items() if not k.startswith('_')}

def definition(secret):
    return {
        '$schema': 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#',
        'contentVersion': '1.0.0.0',
        'parameters': {'$connections': {'defaultValue': {}, 'type': 'Object'}, '$authentication': {'defaultValue': {}, 'type': 'SecureObject'}},
        'triggers': {'manual': {'type': 'Request', 'kind': 'Http', 'runtimeConfiguration': SECURE,
                                'inputs': {'method': 'POST', 'triggerAuthenticationType': 'All', 'schema': {'type': 'object'}}}},
        'actions': {
            'Secret': compose(secret, {}),
            'Secret_ok': cond({'equals': ["@triggerOutputs()?['headers']?['X-GW-Secret']", "@outputs('Secret')"]}, {},
                              {'Secret_401': respond(401, {'ok': False, 'error': 'secret'}, {}), 'Secret_stop': stop({'Secret_401': OK})}, {'Secret': OK}),
            'Allowlist': compose(lists, {'Secret_ok': OK}, secure=False),
            'List_rules': compose(f"@outputs('Allowlist')?[string(coalesce({B}?['list'], ''))]", {'Allowlist': OK}, secure=False),
            'Op': {'type': 'Switch', 'expression': f"@string(coalesce({B}?['op'], ''))", 'runAfter': {'List_rules': OK},
                   'cases': {'Read': {'case': 'read', 'actions': read_actions},
                             'Create': {'case': 'create', 'actions': create_actions},
                             'Patch': {'case': 'patch', 'actions': patch_actions},
                             'Send': {'case': 'send', 'actions': send_actions}},
                   'default': {'actions': {'Op_400': respond(400, {'ok': False, 'error': 'bad_request'}, {})}}},
        },
        'outputs': {},
    }

def removed_names(text):
    """The last argument of every removeProperty(...) call, found by matching parentheses."""
    out = []
    for m in re.finditer(r'removeProperty\(', text):
        depth, quote, i = 1, False, m.end()
        while depth:
            c = text[i]
            if c == "'":
                quote = not quote
            elif not quote and c == '(':
                depth += 1
            elif not quote and c == ')':
                depth -= 1
            i += 1
        last = re.search(r",\s*'([^']*)'\s*$", text[m.end():i - 1])
        out.append(last.group(1) if last else '')
    return out

def check(defn):
    """Refuse a definition that would import but fail at run time, or not import at all."""
    text = json.dumps(defn)
    assert 'createArray()' not in text, 'createArray() with no arguments fails at run time; use json([])'
    for name in removed_names(text):
        assert '.' not in name, f'removeProperty() refuses a name with a dot: {name}'
    def every(actions):
        """Each action's name and body, at every depth: actions, else, every case, default."""
        for name, a in actions.items():
            yield name, a
            for branch in (a.get('actions', {}), a.get('else', {}).get('actions', {}), a.get('default', {}).get('actions', {}),
                           *(case.get('actions', {}) for case in a.get('cases', {}).values())):
                yield from every(branch)
    names = [name for name, _ in every(defn['actions'])]
    found = dict(every(defn['actions']))
    for name in NO_RETRY:
        assert found[name]['inputs'].get('retryPolicy') == {'type': 'none'}, f'{name} must not retry'
    # Written out again on purpose, not PATCH_ETAG: a change to the built answer must also change
    # this line. Only the two spellings of the write's own ETag header, with no fallback.
    expected = "@coalesce(outputs('Merge_row')?['headers']?['ETag'], outputs('Merge_row')?['headers']?['etag'])"
    assert found['Patch_200']['inputs']['body']['etag'] == expected, 'patch etag must come from the Merge_row answer'
    assert found['Patch_200']['runAfter'] == {'Merge_row': OK}, 'patch must answer straight after the write'
    # The patch branch holds no SharePoint read at any depth.
    def is_read(a):
        params = a.get('inputs', {}).get('parameters', {}) if isinstance(a.get('inputs'), dict) else {}
        return a.get('type') == 'OpenApiConnection' and params.get('parameters/method') == 'GET'
    reads = [name for name, a in every(defn['actions']['Op']['cases']['Patch']['actions']) if is_read(a)]
    assert not reads, f'patch must not read after the write: {reads}'
    # Written out again on purpose: only a top-level skip property is refused, not the word inside a value.
    shape = found['Shape_ok']['expression']['and']
    assert {'equals': ["@contains(triggerBody(), 'skip')", False]} in shape, 'read must refuse a top-level skip property'
    assert 'string(triggerBody())' not in json.dumps(found['Shape_ok']), 'read must not search the whole body text for skip'
    dupes = {n for n in names if names.count(n) > 1}
    assert not dupes, f'action names must be unique across the flow: {sorted(dupes)}'

def main(template, secret_file, out, mode=None):
    secret = pathlib.Path(secret_file).read_text().strip()
    assert len(secret) >= 16
    assert mode in (None, '--update'), 'the only option is --update'
    check(definition('x' * 16))
    new_id = str(uuid.uuid4())
    with zipfile.ZipFile(template) as z:
        names = z.namelist()
        old_id = next(n.split('/')[2] for n in names if n.endswith('/definition.json'))
        manifest = json.loads(z.read('manifest.json'))
        old_def = json.loads(z.read(f'Microsoft.Flow/flows/{old_id}/definition.json'))
        apis = z.read(f'Microsoft.Flow/flows/{old_id}/apisMap.json')
        conns = z.read(f'Microsoft.Flow/flows/{old_id}/connectionsMap.json')
    res = manifest['resources'].pop(old_id)
    res.update({'suggestedCreationType': 'Update' if mode else 'New', 'creationType': 'Existing, New, Update' if mode else 'New',
                'details': {'displayName': 'HSBS GW Field gateway (new site)'}})
    manifest['resources'][new_id] = res
    manifest['details']['displayName'] = 'HSBS GW Field gateway'
    flow = {'name': new_id, 'id': f'/providers/Microsoft.Flow/flows/{new_id}', 'type': 'Microsoft.Flow/flows',
            'properties': {'apiId': old_def['properties']['apiId'], 'displayName': 'HSBS GW Field gateway (new site)',
                           'definition': definition(secret), 'connectionReferences': old_def['properties']['connectionReferences'],
                           'flowFailureAlertSubscribed': False, 'isManaged': False}}
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('manifest.json', json.dumps(manifest, separators=(',', ':')))
        z.writestr('Microsoft.Flow/flows/manifest.json', json.dumps({'packageSchemaVersion': '1.0', 'flowAssets': {'assetPaths': [new_id]}}))
        z.writestr(f'Microsoft.Flow/flows/{new_id}/definition.json', json.dumps(flow, separators=(',', ':')))
        z.writestr(f'Microsoft.Flow/flows/{new_id}/apisMap.json', apis)
        z.writestr(f'Microsoft.Flow/flows/{new_id}/connectionsMap.json', conns)
    print('built', out, 'resource', new_id)

if __name__ == '__main__':
    main(*sys.argv[1:5])
