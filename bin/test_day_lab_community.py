"""Run with python3 bin/test_day_lab_community.py. No GitHub access is required."""

import base64
import copy
import json
import runpy
import unittest
from pathlib import Path
from unittest.mock import patch


implementation = runpy.run_path(str(Path(__file__).with_name('day-lab-community.py')))
project = implementation['project']


def body(command, review=''):
    encoded = base64.urlsafe_b64encode(json.dumps(command).encode()).decode().rstrip('=')
    return f'{review}\n<!-- day-lab:v1 {encoded} -->'


def native_block(payload):
    text = json.dumps(payload, ensure_ascii=False, indent=2)
    text = text.replace('<', r'\u003c').replace('>', r'\u003e')
    return f'<!-- day-lab:recipe-v1\n{text}\n-->'


def issue(number, title, text, author='visitor', **changes):
    return {'id': f'I_{number}', 'number': number, 'title': title, 'body': text,
            'author': {'id': author, 'login': author}, 'state': 'OPEN', 'entries': [],
            'createdAt': f'2026-01-{number:02}T00:00:00Z', 'updatedAt': '2026-01-30T01:20:00Z',
            'url': f'https://github.com/example/site/issues/{number}', **changes}


def discussion(number, title, entries, likes=0):
    return {'title': title, 'number': number, 'url': f'https://github.com/example/site/discussions/{number}',
            'reactions': {'totalCount': likes}, 'entries': entries}


class CommunityTests(unittest.TestCase):
    def setUp(self):
        self.recipe = {'name': 'Latte', 'emoji': '☕', 'kind': 'Coffee',
                       'ingredients': [['Milk', '150 ml']], 'steps': 'Stir', 'tip': ''}
        self.catalog = [dict(self.recipe, id='base-0', zh={'name': '拿铁'})]
        self.receipts = set()

    def sync(self, issues):
        feed = project(('owner-id', issues, []), self.catalog, self.receipts)
        return feed['threads'].get('base-0', {}).get('comments', [])

    def review(self, number, **recipe_fields):
        envelope = {'type': 'attachment', 'recipe': dict(self.recipe, **recipe_fields)}
        return issue(number, 'Day Lab review [base-0]', body(envelope, 'My review'))

    def command(self, number, action, **params):
        return issue(number, 'Day Lab catalog', body(dict(type=action, **params)), 'owner-id')

    def test_shared_and_historical_comments_merge_without_changing_their_sources(self):
        self.catalog.append(dict(self.recipe, id='base-1', name='Mocha'))
        old = discussion(10, 'Day Lab recipe [base-0]', [self.review(1)], likes=2)
        reply = issue(6, '', 'Reply', url=old['url'] + '#discussioncomment-6')
        old['entries'].extend([reply, reply])
        review = self.review(2)
        review['title'] = 'Day Lab review [base-1]'
        review['entries'] = [issue(3, '', 'Reply to legacy issue')]
        fresh = self.review(4)
        fresh['url'] = 'https://github.com/example/site/discussions/12#discussioncomment-4'
        fresh['body'] = body({'type': 'attachment', 'recipe': self.recipe}, '@Mocha')
        common = discussion(12, 'Day Lab community', [fresh], likes=5)
        issues = [review, issue(7, 'Day Lab review [base-1]', 'Closed', state='CLOSED')]
        other = discussion(11, 'Unrelated announcement', [issue(8, '', 'Other discussion')])
        discussions = [common, other, old]
        feed = project(('owner-id', issues, discussions), self.catalog, self.receipts)
        shared = feed['community']
        self.assertEqual((shared['number'], shared['url'], shared['likes']), (12, common['url'], 5))
        comments = shared['comments']
        self.assertEqual([c['id'] for c in comments], ['I_1', 'I_2', 'I_3', 'I_4', 'I_6'])
        self.assertEqual([c.get('projectId') for c in comments], ['base-0', 'base-1', 'base-1', None, 'base-0'])
        self.assertEqual([c['recipe']['name'] for c in comments if 'recipe' in c],
                         ['Latte', 'Latte (2)', 'Latte (3)'])
        self.assertEqual(comments[3]['body'], '@Mocha')
        self.assertEqual(comments[3]['url'], fresh['url'])
        self.assertEqual(feed['threads']['base-0']['likes'], 2)
        self.assertEqual(feed, project(('owner-id', issues, list(reversed(discussions))), self.catalog, self.receipts))
        adopt = self.command(9, 'adopt', commentId=fresh['id'], revision=comments[3]['revision'])
        for _ in range(2):
            project(('owner-id', [*issues, adopt], discussions), self.catalog, self.receipts)
        self.assertEqual(len(self.catalog), 3)
        self.assertEqual(self.catalog[-1]['source']['url'], fresh['url'])

    def test_no_shared_discussion_yet_still_shows_visible_history(self):
        old = discussion(4, 'Day Lab recipe [base-0]', [issue(1, '', 'Old comment'),
                         issue(2, '', 'Moderated', isMinimized=True), issue(3, '', 'Removed', deletedAt='today')])
        shared = project(('owner-id', [], [old]), self.catalog, self.receipts)['community']
        self.assertIsNone(shared['number'])
        self.assertIsNone(shared['url'])
        self.assertEqual([c['body'] for c in shared['comments']], ['Old comment'])

    def test_reply_discussions_attach_to_visible_targets_and_keep_recipe_adoption(self):
        root = self.review(1)
        root['entries'] = [issue(2, '', 'Legacy issue reply')]
        attachment = issue(3, '', native_block({'type': 'attachment', 'recipe': self.recipe}))
        native = issue(4, '', 'Native reply', parentId=attachment['id'])
        nested = issue(5, '', 'Reply to the native reply')
        moderated = issue(6, '', 'Hidden', isMinimized=True)
        threads = [
            discussion(20, 'Day Lab replies [I_4]', [nested]),
            discussion(21, 'Day Lab replies [I_2]', [attachment, native, moderated]),
            discussion(22, 'Day Lab replies [I_6]', [issue(7, '', 'Under hidden comment')]),
            discussion(23, 'Day Lab replies [unknown]', [issue(8, '', 'Unknown parent')]),
            discussion(24, 'Day Lab replies [I_9]', [issue(9, '', 'Unreachable cycle')]),
            discussion(25, 'Day Lab replies [I_2]', [issue(10, '', 'Duplicate discussion title')]),
        ]
        shared = project(('owner-id', [root], threads), self.catalog, self.receipts)['community']
        self.assertEqual([(c['id'], c.get('parentId')) for c in shared['comments']],
                         [('I_1', None), ('I_2', 'I_1'), ('I_3', 'I_2'), ('I_4', 'I_3'), ('I_5', 'I_4')])
        self.assertEqual(shared['replyCounts'], {'I_2': 3, 'I_4': 1})
        recipe_reply = shared['comments'][2]
        self.assertEqual(recipe_reply['recipe']['name'], 'Latte (2)')
        command = self.command(11, 'adopt', commentId=recipe_reply['id'], revision=recipe_reply['revision'])
        project(('owner-id', [root, command], list(reversed(threads))), self.catalog, self.receipts)
        self.assertEqual(self.catalog[-1]['source']['commentId'], recipe_reply['id'])
        root['state'] = 'CLOSED'
        hidden = project(('owner-id', [root], threads), self.catalog, self.receipts)['community']
        self.assertEqual(hidden['comments'], [])
        self.assertEqual(hidden['replyCounts'], {})

    def test_reply_to_attachment_only_parent_disappears_if_parent_becomes_unpublishable(self):
        invalid_recipe = dict(self.recipe, kind='Unknown kind')
        root = issue(1, '', native_block({'type': 'attachment', 'recipe': invalid_recipe}))
        threads = [discussion(10, 'Day Lab community', [root]),
                   discussion(11, 'Day Lab replies [I_1]', [issue(2, '', 'Reply')])]
        shared = project(('owner-id', [], threads), self.catalog, self.receipts)['community']
        self.assertEqual(shared['comments'], [])
        self.assertEqual(shared['replyCounts'], {})

    def test_empty_legacy_issue_keeps_its_existing_public_comments(self):
        review = issue(1, 'Day Lab review [base-0]', '', entries=[issue(2, '', 'Legacy comment')])
        panel = discussion(3, 'Day Lab replies [I_2]', [issue(3, '', 'Reply')])
        shared = project(('owner-id', [review], [panel]), self.catalog, self.receipts)['community']
        self.assertEqual([(c['id'], c.get('parentId')) for c in shared['comments']],
                         [('I_2', None), ('I_3', 'I_2')])
        review['deletedAt'] = 'today'
        shared = project(('owner-id', [review], [panel]), self.catalog, self.receipts)['community']
        self.assertEqual(shared['comments'], [])

    def test_read_snapshot_fetches_shared_comments_and_visible_replies(self):
        common = dict(discussion(12, 'Day Lab community', []), id='D12', comments={'totalCount': 2})
        other = dict(discussion(14, 'Other announcement', []), id='D14', comments={'totalCount': 0})
        panel = dict(discussion(15, 'Day Lab replies [C1]', []), id='D15', comments={'totalCount': 1})
        first = issue(1, '', 'Main', id='C1', isMinimized=False, deletedAt=None, replies={'totalCount': 1})
        hidden = issue(2, '', 'Moderated', id='C2', isMinimized=True, deletedAt=None, replies={'totalCount': 5})
        reply = issue(3, '', 'Reply')
        panel_reply = issue(4, '', 'Panel reply', id='C4', isMinimized=False, deletedAt=None, replies={'totalCount': 1})
        nested = issue(5, '', 'Nested reply')
        reads = []

        def query(source, **variables):
            if 'owner{id}' in source:
                return {'repository': {'id': 'repo', 'owner': {'id': 'owner-id'}}}
            key, entries = ('issues', []) if 'issues(states' in source else ('discussions', [other, panel, common])
            return {'node': {key: {'nodes': entries, 'pageInfo': {'hasNextPage': False}}}}

        def children(node_id, node_type, key, fields):
            reads.append((node_id, key))
            return {'D12': [first, hidden], 'C1': [reply], 'D15': [panel_reply], 'C4': [nested]}[node_id]

        read = implementation['read_snapshot']
        with patch.dict(read.__globals__, query=query, children=children):
            snapshot = read('example/site', self.catalog)
        self.assertEqual(reads, [('D15', 'comments'), ('C4', 'replies'), ('D12', 'comments'), ('C1', 'replies')])
        feed = project(snapshot, self.catalog, self.receipts)
        self.assertEqual([(c['body'], c.get('parentId')) for c in feed['community']['comments']],
                         [('Main', None), ('Reply', 'C1'), ('Panel reply', 'C1'), ('Nested reply', 'C4')])
        self.assertEqual(feed['community']['replyCounts'], {'C1': 2})

    def test_native_attachment_before_after_or_between_review_paragraphs(self):
        recipe = dict(self.recipe, name='🍵 手冲', steps='保留 <!-- 备注 --> 和 --!>\n加水。')
        block = native_block({'type': 'attachment', 'lang': 'zh-CN', 'recipe': recipe})
        self.assertIn(r'--\u003e', block)
        for raw, expected in [
            ('评价。\n\n' + block, '评价。'),
            (block + '\n\n评价。', '评价。'),
            ('第一段。\n\n' + block + '\n\n第二段。', '第一段。\n\n第二段。'),
            (block, ''),
        ]:
            with self.subTest(text=expected):
                node = issue(1, '', raw.replace('\n', '\r\n'))
                discussion = {'title': 'Day Lab recipe [base-0]', 'number': 2, 'url': node['url'],
                              'reactions': {'totalCount': 0}, 'entries': [node]}
                feed = project(('owner-id', [], [discussion]), self.catalog, self.receipts)
                comment = feed['threads']['base-0']['comments'][0]
                self.assertEqual(comment['body'], expected)
                self.assertEqual(comment['recipe'], recipe)
                self.assertEqual(comment['lang'], 'zh-CN')

    def test_malformed_multiple_and_unrelated_attachment_blocks(self):
        valid = native_block({'type': 'attachment', 'recipe': self.recipe})
        broken = '<!-- day-lab:recipe-v1\n{bad json}\n-->'
        plain = 'Regular text.\n\n<!-- unrelated -->'
        for number, text in enumerate([
            plain, broken, valid + '\n\n' + valid,
            valid + '\n\n' + body({'type': 'attachment', 'recipe': self.recipe}),
            native_block(['unexpected']), native_block({'type': 'add', 'recipe': self.recipe}),
            '<!-- day-lab:recipe-v1\nunterminated',
            valid.replace('"Stir"', '"Bad --> delimiter"'),
        ], 1):
            with self.subTest(text=text[:40]):
                comment = self.sync([issue(number, 'Day Lab review [base-0]', 'Review\n\n' + text)])[0]
                self.assertNotIn('recipe', comment)
                self.assertTrue(comment['body'].startswith('Review'))
                if text == plain:
                    self.assertEqual(comment['body'], 'Review\n\n' + plain)

    def test_native_marker_cannot_issue_owner_commands(self):
        marker = native_block({'type': 'add', 'recipe': self.recipe})
        self.sync([issue(1, 'Day Lab review [base-0]', 'Review\n\n' + marker),
                   issue(2, 'Day Lab catalog', marker, 'visitor'),
                   issue(3, 'Day Lab catalog', marker, 'owner-id')])
        self.assertEqual(len(self.catalog), 1)
        self.assertNotIn('I_2', self.receipts)

    def test_only_original_owner_issues_publish(self):
        forged = self.command(1, 'add', recipe=self.recipe)
        forged['author'] = {'id': 'visitor-id', 'login': 'owner-id'}
        edited = self.command(2, 'add', recipe=self.recipe)
        edited.update(lastEditedAt=edited['createdAt'], editor={'login': 'owner-id'})
        retitled = self.command(3, 'add', recipe=self.recipe)
        retitled['retitledOrTransferred'] = True
        disguised = self.command(4, 'add', recipe=self.recipe)
        disguised['title'] = 'Day Lab review [base-0]'
        self.sync([forged, edited, retitled, disguised])
        self.assertEqual(len(self.catalog), 1)
        self.assertEqual(self.receipts, set())
        self.sync([self.command(5, 'add', recipe=self.recipe)])
        self.assertEqual(self.catalog[1]['name'], 'Latte (2)')

    def test_adoption_snapshot_idempotence_and_same_second_edit(self):
        first, duplicate = self.review(1), self.review(2, name='Ｌａｔｔｅ')
        comments = self.sync([duplicate, first])
        self.assertEqual([c['recipe']['name'] for c in comments], ['Latte', 'Ｌａｔｔｅ (2)'])
        adoption = self.command(3, 'adopt', commentId='I_1', revision=comments[0]['revision'])
        repeated = self.command(4, 'adopt', commentId='I_1', revision=comments[0]['revision'])
        stale = self.command(5, 'adopt', commentId='I_2', revision=comments[1]['revision'])
        # An edit in the same second leaves the GitHub timestamp unchanged.
        changed = self.review(2, name='Ｌａｔｔｅ', steps='Changed after review')
        self.sync([changed, first, stale, adoption, repeated])
        self.assertEqual(len(self.catalog), 2)
        published = copy.deepcopy(self.catalog)
        self.assertEqual(published[1]['source'], {'commentId': 'I_1', 'author': 'visitor', 'url': first['url']})
        first['state'] = 'CLOSED'
        self.sync([first, changed, adoption, repeated, stale])
        self.assertEqual(self.catalog, published)

    def test_language_edit_keeps_source_and_id(self):
        self.sync([self.command(3, 'edit', projectId='base-0', lang='zh-CN', recipe=dict(self.recipe, name='燕麦拿铁'))])
        self.assertEqual(self.catalog[0]['zh']['name'], '燕麦拿铁')
        self.assertEqual(self.catalog[0]['name'], 'Latte')
        self.assertEqual(self.catalog[0]['id'], 'base-0')

    def test_english_edit_preserves_chinese_original_on_creation_and_adoption(self):
        recipe = dict(self.recipe, name='手作咖啡', steps='加水拌匀。')
        submission = issue(1, 'Day Lab review [base-0]', body({'type': 'attachment', 'recipe': recipe, 'lang': 'zh-CN'}))
        comment = self.sync([submission])[0]
        self.sync([submission, self.command(2, 'add', lang='zh-CN', recipe=recipe),
                   self.command(3, 'adopt', commentId=comment['id'], revision=comment['revision'])])
        self.assertEqual([p['zh']['name'] for p in self.catalog[1:]], ['手作咖啡', '手作咖啡 (2)'])
        for number, record in enumerate(self.catalog[1:], 4):
            self.sync([self.command(number, 'edit', recipe=self.recipe, lang='en', projectId=record['id'])])
            self.assertEqual(record['zh']['steps'], recipe['steps'])
            self.assertEqual(record['steps'], self.recipe['steps'])

    def test_bad_fields_do_not_interrupt_comments_or_publication(self):
        reviews = [self.review(1, name='\ud800bad'), self.review(2, emoji='a\0b'),
                   self.review(3, kind='Made-up class'), self.review(4, ingredients=[['', '1']]),
                   issue(5, 'Day Lab review [base-0]', 'Plain\n<!-- day-lab:v1 A -->')]
        rows = self.sync(reviews)
        self.assertEqual(len(rows), len(reviews))
        self.assertTrue(all('recipe' not in row for row in rows))
        implementation['json_bytes'](rows)

    def test_long_names_and_numbered_collisions(self):
        long_name = '🍵' * 100
        rows = self.sync([self.review(1, name=long_name), self.review(2, name=long_name)])
        self.assertEqual(rows[1]['recipe']['name'], '🍵' * 96 + ' (2)')
        name = implementation['unique_name']('Latte (2)', {'latte', 'latte (2)', 'latte (3)'})
        self.assertEqual(name, 'Latte (4)')


if __name__ == '__main__':
    unittest.main()
