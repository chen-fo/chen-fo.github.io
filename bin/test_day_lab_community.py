"""Run with python3 bin/test_day_lab_community.py. No GitHub access is required."""

import base64
import copy
import json
import runpy
import unittest
from pathlib import Path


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
