"""Project the site's public GitHub reviews and apply authenticated owner decisions."""

import argparse
import base64
import copy
import hashlib
import json
import os
import re
import subprocess
import time
import unicodedata
from collections import defaultdict, deque
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


CATALOG = Path('_data/day_lab.json')
RECEIPTS = Path('bin/day-lab-applied.json')
FEED_BRANCH = 'day-lab-community'
FEED_PATH = 'assets/data/day-lab-community.json'
CATEGORY = 'DIC_kwDOUGub1s4DM8m1'
PUBLIC_KINDS = {'Coffee', 'Tea', 'Matcha', 'Cocoa', 'Blends', 'Cooking', 'Home DIY', 'Gardening'}
MARKER = re.compile(r'(?:\A|\n)[ \t]*<!-- day-lab:v1 ([A-Za-z0-9_-]+) -->\s*\Z')
RECIPE_BLOCK = re.compile(r'^<!-- day-lab:recipe-v1\r?\n((?:(?!<!--|--!?>).)*)\r?\n-->[ \t]*\r?$',
                          re.MULTILINE | re.DOTALL)
PROJECT = r'([A-Za-z0-9][A-Za-z0-9_-]{0,100})'
REVIEW_TITLE = re.compile(r'Day Lab review \[' + PROJECT + r'\]')
THREAD_TITLE = re.compile(r'Day Lab recipe \[' + PROJECT + r'\]')
REPLIES_TITLE = re.compile(r'Day Lab replies \[([A-Za-z0-9_+/=-]{1,128})\]')
COMMUNITY_TITLE = 'Day Lab community'
PUBLISHED_CONTENT = 'https://site-assistant.day-lab-assistant.workers.dev/day-lab/content'


def unpack_body(body):
    match = MARKER.search(body)
    if not match:
        return body.strip(), {}
    review = body[:match.start()].strip()
    try:
        encoded = match[1]
        payload = json.loads(base64.urlsafe_b64decode(encoded + '=' * (-len(encoded) % 4)).decode())
        return review, payload if isinstance(payload, dict) else {}
    except (ValueError, UnicodeError, RecursionError):
        return review, {}


def unpack_review(body):
    # The native editor lets visitors paste the attachment before or after their review.
    # Its JSON strings escape angle brackets so an HTML comment always ends on its own line.
    pieces = RECIPE_BLOCK.split(body)
    if len(pieces) == 1:
        return unpack_body(body)
    prose = '\n\n'.join(piece.strip('\r\n') for piece in pieces[::2] if piece.strip())
    review, legacy_attachment = unpack_body(prose)
    if len(pieces) != 3 or legacy_attachment:
        return review, {}
    try:
        attachment = json.loads(pieces[1])
    except (ValueError, RecursionError):
        return review, {}
    if not isinstance(attachment, dict) or attachment.get('type') != 'attachment':
        return review, {}
    return review, attachment


def field(value, maximum, required=True, multiline=False):
    if not isinstance(value, str):
        raise ValueError('Expected text')
    value = value.strip()
    # JSON permits escaped lone surrogates. They cannot be published as UTF-8.
    value.encode('utf-8')
    allowed_controls = '\r\n\t' if multiline else ''
    if any(unicodedata.category(c) == 'Cc' and c not in allowed_controls for c in value):
        raise ValueError('Invalid control character')
    if len(value) > maximum or (required and not value):
        raise ValueError('Invalid field length')
    return value


def clean_recipe(raw):
    if not isinstance(raw, dict):
        raise ValueError('Expected a recipe')
    rows = raw.get('ingredients')
    if not isinstance(rows, list) or not 1 <= len(rows) <= 40:
        raise ValueError('Expected 1–40 materials')
    ingredients = []
    for row in rows:
        if not isinstance(row, list) or len(row) != 2:
            raise ValueError('Invalid material and amount')
        ingredients.append([field(row[0], 100), field(row[1], 100, False)])
    return {'name': field(raw.get('name'), 100), 'emoji': field(raw.get('emoji'), 24),
            'kind': field(raw.get('kind'), 60), 'ingredients': ingredients,
            'steps': field(raw.get('steps'), 2500, multiline=True),
            'tip': field(raw.get('tip', ''), 1200, required=False, multiline=True)}


def name_key(name):
    return ' '.join(unicodedata.normalize('NFKC', name).lower().split())


def unique_name(name, occupied):
    candidate = name
    stem = re.sub(r' \((?:[2-9]|[1-9][0-9]+)\)$', '', name)
    number = 2
    while name_key(candidate) in occupied:
        suffix = f' ({number})'
        candidate = stem[:100 - len(suffix)].rstrip() + suffix
        number += 1
    occupied.add(name_key(candidate))
    return candidate


def catalog_names(catalog, excluding=None):
    return {name_key(translation['name']) for record in catalog if record['id'] != excluding
            for translation in (record, record.get('zh', {})) if translation.get('name')}


def public_comment(node, kinds):
    if node.get('isMinimized') or node.get('deletedAt'):
        return None
    body, payload = unpack_review(node['body'])
    author = node.get('author') or {}
    item = {k: node[k] for k in ('id', 'url', 'createdAt', 'updatedAt')}
    item.update(author=author.get('login', 'ghost'), body=body)
    if payload.get('type') == 'attachment':
        try:
            recipe = clean_recipe(payload.get('recipe'))
            if recipe['kind'] in kinds:
                item['recipe'] = recipe
                item['lang'] = 'zh-CN' if payload.get('lang') == 'zh-CN' else 'en'
        except ValueError:
            pass
    return item if body or 'recipe' in item else None


def apply_decision(issue, command, catalog, attachments):
    action = command.get('type')
    language = command.get('lang', 'en')
    if action == 'adopt':
        source = attachments.get(field(command.get('commentId'), 128))
        if not source or source['revision'] != command.get('revision'):
            raise ValueError('The selected attachment changed or is unavailable')
        if any(p.get('source', {}).get('commentId') == source['id'] for p in catalog):
            return False
        recipe = dict(source['recipe'])
        language = source['lang']
        if command.get('name'):
            recipe['name'] = field(command['name'], 100)
        recipe['source'] = {'commentId': source['id'], 'author': source['author'], 'url': source['url']}
    elif action in ('edit', 'add'):
        recipe = clean_recipe(command.get('recipe'))
    else:
        raise ValueError('Unknown decision')

    if action == 'edit':
        record = next((r for r in catalog if r['id'] == command.get('projectId')), None)
        if not record or command.get('lang', 'en') not in ('en', 'zh-CN'):
            raise ValueError('Unknown recipe or language')
        recipe['name'] = unique_name(recipe['name'], catalog_names(catalog, record['id']))
        if command.get('lang') == 'zh-CN':
            record.update(emoji=recipe.pop('emoji'), kind=recipe.pop('kind'))
            record['zh'] = recipe
        else:
            record.update(recipe)
    else:
        recipe['name'] = unique_name(recipe['name'], catalog_names(catalog))
        recipe['id'] = 'community-' + hashlib.sha256(issue['id'].encode()).hexdigest()[:20]
        if language == 'zh-CN':
            recipe['zh'] = {key: recipe[key] for key in ('name', 'ingredients', 'steps', 'tip')}
        catalog.append(recipe)
    return True


def project(snapshot, catalog, applied, published_catalog=None):
    """Reconcile an authoritative GitHub snapshot. A receipt makes each owner decision final."""
    owner_id, issues, discussions = snapshot
    active_catalog = catalog if published_catalog is None else published_catalog
    known = {p['id'] for p in active_catalog}
    kinds = PUBLIC_KINDS | {p['kind'] for p in active_catalog}
    threads = {}
    community = {'number': None, 'url': None, 'likes': 0, 'comments': [], 'replyCounts': {}}
    by_parent = defaultdict(list)
    reply_counts = {}
    commands = []

    def thread(project_id):
        return threads.setdefault(project_id, {'number': None, 'url': None, 'likes': 0, 'comments': []})

    def add_comments(entries, project_id=None, parent_id=None):
        for node in entries:
            by_parent[node.get('parentId', parent_id)].append((node, project_id))

    for d in sorted(discussions, key=lambda item: item['number']):
        target = REPLIES_TITLE.fullmatch(d['title'])
        if target:
            parent_id = target[1]
            if parent_id not in reply_counts:
                add_comments(d['entries'], parent_id=parent_id)
                reply_counts[parent_id] = d.get('entryCount', len(d['entries']))
            continue
        project_id = None
        if d['title'] == COMMUNITY_TITLE:
            dest = community
        else:
            match = THREAD_TITLE.fullmatch(d['title'])
            if not match or match[1] not in known:
                continue
            project_id = match[1]
            dest = thread(project_id)
        if dest['number'] is not None:
            continue
        dest.update(number=d['number'], url=d['url'], likes=d['reactions']['totalCount'])
        add_comments(d['entries'], project_id)

    for issue in issues:
        if issue['state'] != 'OPEN':
            continue
        if issue['title'] == 'Day Lab catalog':
            # Only the authenticated owner's original, unedited body can issue commands.
            if ((issue.get('author') or {}).get('id') == owner_id and not issue.get('lastEditedAt')
                    and not issue.get('editor') and not issue.get('retitledOrTransferred')
                    and issue['id'] not in applied):
                commands.append(issue)
            continue
        match = REVIEW_TITLE.fullmatch(issue['title'])
        if not match or match[1] not in known or issue.get('isMinimized') or issue.get('deletedAt'):
            continue
        add_comments([issue], match[1])
        # Older review issues could be opened with an empty body. Their public
        # comments still have a place in the shared feed when there is no root.
        parent_id = issue['id'] if public_comment(issue, kinds) else None
        add_comments(issue['entries'], match[1], parent_id)

    # Walk outward from public roots. A removed, moderated or unknown target
    # cannot expose its reply subtree, even when it lives in another discussion.
    comments = {}
    parents = deque([None])
    while parents:
        parent_id = parents.popleft()
        for node, project_id in by_parent.pop(parent_id, []):
            if node['id'] in comments:
                continue
            comment = public_comment(node, kinds)
            if comment is None:
                continue
            if parent_id is not None:
                comment['parentId'] = parent_id
            if project_id is not None:
                comment['projectId'] = project_id
            comments[node['id']] = comment
            parents.append(node['id'])
    community['replyCounts'] = {key: count for key, count in reply_counts.items() if key in comments}

    attachments = {}
    occupied = set()
    for comment in sorted(comments.values(), key=lambda c: (c['createdAt'], c['id'])):
        recipe = comment.get('recipe')
        if recipe:
            recipe['name'] = unique_name(recipe['name'], occupied)
            comment['revision'] = hashlib.sha256(json_bytes([comment['updatedAt'], comment['lang'], recipe])).hexdigest()
            attachments[comment['id']] = comment
        community['comments'].append(comment)
        # Keep pre-migration pages usable while the public HTML and feed update independently.
        if 'projectId' in comment:
            thread(comment['projectId'])['comments'].append(comment)

    for issue in sorted(commands, key=lambda i: (i['number'], i['id'])):
        _, command = unpack_body(issue['body'])
        try:
            apply_decision(issue, command, catalog, attachments)
        except ValueError as error:
            # Do not log untrusted GitHub content, including Markdown and workflow command strings.
            print(f'Owner decision in issue #{int(issue["number"])} skipped: {error}')
        applied.add(issue['id'])
    return {'version': 1, 'community': community, 'threads': threads}


def github(method, path, payload=None):
    base = os.environ.get('GITHUB_API_URL', 'https://api.github.com')
    request = Request(base + path, method=method,
                      data=json.dumps(payload).encode() if payload is not None else None,
                      headers={'Authorization': 'Bearer ' + os.environ['GH_TOKEN'],
                               'Accept': 'application/vnd.github+json',
                               'Content-Type': 'application/json', 'User-Agent': 'Day-Lab-Community'})
    for attempt in range(4):
        try:
            with urlopen(request, timeout=30) as response:
                content = response.read()
                return json.loads(content) if content else None
        except (URLError, TimeoutError) as error:
            status = getattr(error, 'code', None)
            if (status and status < 500) or attempt == 3:
                raise
            time.sleep(2 ** attempt)


def query(source, **variables):
    result = github('POST', '/graphql', {'query': source, 'variables': variables})
    if 'errors' in result:
        raise RuntimeError('GitHub GraphQL: ' + '; '.join(e['message'] for e in result['errors']))
    return result['data']


PAGE = 'pageInfo { hasNextPage endCursor }'
AUTHOR = 'author { login ... on Node { id } }'
FIELDS = 'id body createdAt updatedAt url ' + AUTHOR


def paginate(fetch):
    cursor = None
    while True:
        connection = fetch(cursor)
        yield from connection['nodes']
        page = connection['pageInfo']
        if not page['hasNextPage']:
            return
        cursor = page['endCursor']


def children(node_id, typename, field_name, fields):
    source = ('query($id:ID!,$cursor:String){node(id:$id){... on ' + typename + '{' + field_name +
              '(first:100,after:$cursor){' + PAGE + ' nodes{' + fields + '}}}}}')
    return paginate(lambda cursor: query(source, id=node_id, cursor=cursor)['node'][field_name])


def read_snapshot(repo, catalog):
    owner, name = repo.split('/')
    repo_fields = query('query($owner:String!,$name:String!){repository(owner:$owner,name:$name){id owner{id}}}',
                        owner=owner, name=name)['repository']
    repo_id = repo_fields['id']
    known = {p['id'] for p in catalog}
    issue_query = ('query($id:ID!,$cursor:String){node(id:$id){... on Repository {'
                   'issues(states:[OPEN],first:100,after:$cursor){' + PAGE + ' nodes{'
                   + FIELDS + ' title number state lastEditedAt editor{login} comments{totalCount}}}}}}')
    issues = []
    for issue in paginate(lambda cursor: query(issue_query, id=repo_id, cursor=cursor)['node']['issues']):
        match = REVIEW_TITLE.fullmatch(issue['title'])
        if not (issue['title'] == 'Day Lab catalog' or (match and match[1] in known)):
            continue
        if issue['title'] == 'Day Lab catalog' and (issue.get('author') or {}).get('id') == repo_fields['owner']['id']:
            # A maintainer can retitle or transfer somebody else's issue without editing its body.
            history = query('query($id:ID!){node(id:$id){... on Issue{timelineItems(first:1,'
                            'itemTypes:[RENAMED_TITLE_EVENT,TRANSFERRED_EVENT]){totalCount}}}}', id=issue['id'])
            issue['retitledOrTransferred'] = history['node']['timelineItems']['totalCount'] > 0
        issue['entries'] = []
        if match and issue['comments']['totalCount']:
            issue['entries'] = list(children(issue['id'], 'Issue', 'comments', FIELDS + ' isMinimized'))
        issues.append(issue)

    discussion_query = ('query($id:ID!,$category:ID!,$cursor:String){node(id:$id){... on Repository {'
                        'discussions(categoryId:$category,first:100,after:$cursor){' + PAGE +
                        ' nodes{id title number url reactions(content:THUMBS_UP){totalCount} comments{totalCount}}}}}}')
    discussions = []
    for discussion in paginate(lambda cursor: query(discussion_query, id=repo_id, category=CATEGORY,
                                                    cursor=cursor)['node']['discussions']):
        match = THREAD_TITLE.fullmatch(discussion['title'])
        if not (discussion['title'] == COMMUNITY_TITLE or (match and match[1] in known)
                or REPLIES_TITLE.fullmatch(discussion['title'])):
            continue
        entries = []
        count = discussion['comments']['totalCount']
        if discussion['comments']['totalCount']:
            fields = FIELDS + ' isMinimized deletedAt'
            for comment in children(discussion['id'], 'Discussion', 'comments', fields + ' replies{totalCount}'):
                entries.append(comment)
                count += comment['replies']['totalCount']
                if comment['replies']['totalCount'] and not comment['isMinimized'] and not comment['deletedAt']:
                    for reply in children(comment['id'], 'DiscussionComment', 'replies', fields):
                        entries.append(dict(reply, parentId=comment['id']))
        discussion['entries'] = entries
        discussion['entryCount'] = count
        discussions.append(discussion)
    return repo_fields['owner']['id'], issues, discussions


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode()


def published_recipes(catalog):
    try:
        with urlopen(PUBLISHED_CONTENT, timeout=12) as response:
            payload = json.load(response)
        items = payload['items']
        if isinstance(items, list) and items:
            return [dict(item['data'], id=item['id']) for item in items if item.get('kind') == 'recipe']
    except (URLError, TimeoutError, ValueError, KeyError, TypeError):
        pass
    return catalog


def run_sync():
    repo = os.environ['GITHUB_REPOSITORY']
    base = '/repos/' + repo
    branch = os.environ.get('DEFAULT_BRANCH', 'master')
    catalog_before = json.loads(CATALOG.read_bytes())
    catalog = copy.deepcopy(catalog_before)
    ledger = json.loads(RECEIPTS.read_bytes()) if RECEIPTS.exists() else {'applied': [], 'catalogVersion': None}
    old_receipts = set(ledger['applied'])
    receipts = old_receipts.copy()
    active_catalog = published_recipes(catalog)
    feed = project(read_snapshot(repo, active_catalog), catalog, receipts, active_catalog)
    changed = catalog != catalog_before
    if changed:
        CATALOG.write_bytes(json_bytes(catalog))
        ledger['catalogVersion'] = hashlib.sha256(CATALOG.read_bytes()).hexdigest()
    if receipts != old_receipts:
        ledger['applied'] = sorted(receipts)
        RECEIPTS.write_bytes(json_bytes(ledger))
        # CATALOG and the receipt are saved atomically. A conflicting push fails, never overwrites.
        subprocess.run(['git', 'add', '--', str(CATALOG), str(RECEIPTS)], check=True)
        subprocess.run(['git', 'commit', '-m', 'Apply Day Lab owner decisions'], check=True)
        subprocess.run(['git', 'push', 'origin', 'HEAD:refs/heads/' + branch], check=True)

    feed['catalogVersion'] = ledger['catalogVersion']
    content_url = base + '/contents/' + FEED_PATH
    try:
        previous = github('GET', content_url + '?ref=' + FEED_BRANCH)
    except HTTPError as error:
        if error.code != 404:
            raise
        previous = None
    serialized = json_bytes(feed)
    sha = hashlib.sha1(b'blob ' + str(len(serialized)).encode() + b'\0' + serialized).hexdigest()
    if previous and previous['sha'] == sha:
        print('Public feed is current.')
        return
    if not previous:
        try:
            github('GET', base + '/git/ref/heads/' + FEED_BRANCH)
        except HTTPError as error:
            if error.code != 404:
                raise
            head = github('GET', base + '/git/ref/heads/' + branch)['object']['sha']
            github('POST', base + '/git/refs', {'ref': 'refs/heads/' + FEED_BRANCH, 'sha': head})

    # Ordinary reviews only update the feed. Dispatch explicitly because a GITHUB_TOKEN
    # push to the catalog does not trigger the ordinary Pages deployment workflow.
    # On retry after a committed catalog change, the prior feed still has the old hash.
    previous_version = None
    if previous:
        existing = previous.get('content') or github('GET', base + '/git/blobs/' + previous['sha'])['content']
        previous_version = json.loads(base64.b64decode(existing))['catalogVersion']
    if ledger['catalogVersion'] and previous_version != ledger['catalogVersion']:
        github('POST', base + '/actions/workflows/deploy.yml/dispatches', {'ref': branch})
    payload = {'branch': FEED_BRANCH, 'message': 'Refresh public Day Lab comments',
               'content': base64.b64encode(serialized).decode()}
    if previous:
        payload['sha'] = previous['sha']
    github('PUT', content_url, payload)
    print(f'Published {len(feed["community"]["comments"])} reviews and replies.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--preview', action='store_true', help='Read and validate GitHub data without writing anything')
    if parser.parse_args().preview:
        data = json.loads(CATALOG.read_bytes())
        snap = read_snapshot(os.environ['GITHUB_REPOSITORY'], data)
        proposal = project(snap, data, set())
        print(f'Read {len(snap[1])} matching issues, {len(snap[2])} discussions and {len(proposal["threads"])} threads.')
    else:
        run_sync()
