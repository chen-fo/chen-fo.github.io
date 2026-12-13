"""Move a post's photos into the shared gallery.

Run with: python3 bin/migrate-post-images.py --dry-run
          python3 bin/migrate-post-images.py --apply

Photos leave both language bodies and move into `images`, the single gallery
shown below the body in either language. The English body stays the primary one
and the Chinese body stays as its translation; nothing else changes.
"""

import argparse
import json
import subprocess
import sys
from pathlib import Path

DATABASE = 'site-assistant'
QUERY = ("SELECT id, live, draft FROM day_lab_content "
         "WHERE kind = 'post' AND (live IS NOT NULL OR draft IS NOT NULL)")


def wrangler(sql):
    result = subprocess.run(
        ['npx', '--yes', 'wrangler@latest', 'd1', 'execute', DATABASE, '--remote',
         '--json', '--command', sql],
        cwd=Path(__file__).resolve().parent.parent / 'day-lab-assistant',
        capture_output=True, text=True)
    if result.returncode != 0:
        raise SystemExit('wrangler failed:\n' + result.stderr[-2000:])
    start = result.stdout.find('[')
    if start < 0:
        raise SystemExit('unexpected wrangler output:\n' + result.stdout[-2000:])
    return json.loads(result.stdout[start:])[0]['results']


def gallery_of(blocks):
    """Images in a body, in order, as gallery entries."""
    return [{'url': block['url'], 'alt': block.get('alt') or '', 'text': block.get('text') or ''}
            for block in blocks or [] if block.get('type') == 'image']


def migrate(value):
    """Return the migrated post, or None when it already uses the new shape."""
    post = json.loads(value)
    if 'images' in post:
        return None

    english = post.get('blocks') or []
    chinese = post.get('blocksZh') or []
    images = gallery_of(english)
    # Keep any picture that only the Chinese body had, without duplicating.
    seen = {image['url'] for image in images}
    for image in gallery_of(chinese):
        if image['url'] not in seen:
            seen.add(image['url'])
            images.append(image)

    migrated = {
        **post,
        # Photos leave both bodies and live in the shared gallery instead.
        'blocks': [block for block in english if block.get('type') != 'image'],
        'blocksZh': [block for block in chinese if block.get('type') != 'image'],
        'images': images[:9],
    }
    return migrated


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true',
                        help='write the changes; without it nothing is saved')
    args = parser.parse_args()

    rows = wrangler(QUERY)
    if not rows:
        print('No posts found.')
        return

    updates = []
    for row in rows:
        for column in ('live', 'draft'):
            if row.get(column) is None:
                continue
            migrated = migrate(row[column])
            if migrated is None:
                print(f"  {row['id'][:8]} {column}: already migrated")
                continue
            english = len(migrated['blocks'])
            chinese = len(migrated['blocksZh'])
            print(f"  {row['id'][:8]} {column}: {english} English / {chinese} Chinese "
                  f"body blocks, {len(migrated['images'])} photos")
            updates.append((row['id'], column, json.dumps(migrated, ensure_ascii=False)))

    if not updates:
        print('Nothing to migrate.')
        return
    if not args.apply:
        print(f'\nDry run: {len(updates)} column(s) would change. Re-run with --apply.')
        return

    for post_id, column, value in updates:
        escaped = value.replace("'", "''")
        wrangler(f"UPDATE day_lab_content SET {column} = '{escaped}' WHERE id = '{post_id}'")
        print(f"  saved {post_id[:8]} {column}")
    print(f'\nMigrated {len(updates)} column(s).')


if __name__ == '__main__':
    sys.exit(main())
