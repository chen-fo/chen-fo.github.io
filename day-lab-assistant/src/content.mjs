import siteVideo from '../../assets/js/site-video.js';

const contentKinds = new Set(['section', 'post', 'playlist', 'recipe']);
const academicPages = new Set(['academic-about', 'academic-research', 'academic-publications']);
const dailySection = 'places';
const safeId = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/;
const imageKey = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const imagePath = '/day-lab/image/';
const maxImageBytes = 3 * 1024 * 1024;
const imagePartBytes = 512 * 1024;
const imageMime = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const doodleSlots = new Set(['upper-left', 'upper-middle', 'upper-right', 'lower-left', 'lower-right']);
const iconGraphemes = new Intl.Segmenter();
const assetIconPath = /^\/assets\/(?:[\p{L}\p{N}_-]+\/)*[\p{L}\p{N}_.-]+\.(?:png|jpe?g|webp|gif|avif|svg)$/iu;

export class ContentError extends Error {
  constructor(code, status) {
    super(code);
    this.status = status;
  }
}

function requireValid(valid) {
  if (!valid) throw new ContentError('invalid', 400);
}

function field(value = '', limit, required = false) {
  requireValid(typeof value === 'string' && value.length <= limit &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value) && value.isWellFormed());
  const result = value.trim();
  requireValid(!required || result.length);
  return result;
}

function record(value) {
  requireValid(value && typeof value === 'object' && !Array.isArray(value));
  return value;
}

function entries(value = [], limit) {
  requireValid(Array.isArray(value) && value.length <= limit);
  return value;
}

function orderNumber(value = 0) {
  requireValid(Number.isInteger(value) && Math.abs(value) <= 100000);
  return value;
}

function link(value, required = false, sameSite = true) {
  const result = field(value, 2048, required);
  if (!result) return '';
  requireValid(!/[\s\\]/.test(result));
  if (sameSite && /^\/(?!\/)/.test(result)) return result;
  requireValid(/^https:\/\//i.test(result));
  let url;
  try {
    url = new URL(result);
  } catch {
    throw new ContentError('invalid', 400);
  }
  requireValid(url.protocol === 'https:' && !url.username && !url.password);
  return result;
}

function image(value, required = false) {
  const result = link(value, required);
  if (result.startsWith('/day-lab/')) {
    requireValid(result.startsWith(imagePath) && imageKey.test(result.slice(imagePath.length)));
  }
  return result;
}

function normalizeDoodleIcon(value) {
  const {name, nameZh, emoji, url} = record(value);
  const title = field(name, 80, true);
  const chineseTitle = field(nameZh, 80);
  const glyph = field(emoji, 24);
  const iconUrl = image(url);
  requireValid(Boolean(glyph) !== Boolean(iconUrl));
  if (glyph) {
    requireValid(/[\p{L}\p{N}\p{P}\p{S}]/u.test(glyph) && [...iconGraphemes.segment(glyph)].length === 1);
  } else {
    requireValid(iconUrl.startsWith(imagePath) || assetIconPath.test(iconUrl));
  }
  return {name: title, ...(chineseTitle ? {nameZh: chineseTitle} : {}), ...(glyph ? {emoji: glyph} : {url: iconUrl})};
}

function normalizeDoodles(value) {
  const slots = Object.entries(record(value));
  return Object.fromEntries(slots.map(([slot, icon]) => {
    requireValid(doodleSlots.has(slot));
    return [slot, normalizeDoodleIcon(icon)];
  }));
}

async function requireUploadedDoodle(db, url) {
  if (!url?.startsWith(imagePath)) return;
  const key = url.slice(imagePath.length);
  requireValid(await db.prepare('SELECT key FROM day_lab_images WHERE key = ?').bind(key).first());
}

export async function readOwnerDoodleIcons(db) {
  const {results} = await db.prepare('SELECT id, data FROM day_lab_doodle_icons ORDER BY created_at DESC, id').all();
  return {icons: results.map(row => ({id: row.id, ...JSON.parse(row.data)}))};
}

export async function saveOwnerDoodleIcon(db, value) {
  const icon = normalizeDoodleIcon(value);
  await requireUploadedDoodle(db, icon.url);
  const row = await db.prepare(
    `INSERT INTO day_lab_doodle_icons (id, data, created_at) VALUES (?, ?, ?)
     ON CONFLICT (data) DO UPDATE SET data = excluded.data RETURNING id`
  ).bind(crypto.randomUUID(), JSON.stringify(icon), Date.now()).first();
  return {icon: {id: row.id, ...icon}};
}

function blockData(value, publish, academic) {
  return entries(value, 120).map(item => {
    const {type, text, url, alt} = record(item);
    switch (type) {
      case 'text':
        return {type, text: field(text, 16000)};
      case 'markdown':
        requireValid(academic);
        return {type, text: field(text, 16000)};
      case 'heading':
        return {type, text: field(text, 180)};
      case 'image':
        return {type, url: image(url, publish), alt: field(alt, 500), text: field(text, 500)};
      case 'link':
        return {type, url: link(url, publish), text: field(text, 300)};
      case 'video': {
        const value = field(url, 2048, publish);
        const video = value && siteVideo.parse(value);
        requireValid(!value || video);
        return {type, url: video?.watch || '', text: field(text, 500), alt: field(alt, 300)};
      }
      default:
        throw new ContentError('invalid', 400);
    }
  });
}

// One gallery per post, shared by both languages and shown under the body.
// The limit matches a nine-square layout.
const maxPostImages = 9;

function postImages(value, publish) {
  return entries(value ?? [], maxPostImages).map(item => {
    const {url, alt, text} = record(item);
    return {url: image(url, publish), alt: field(alt, 500), text: field(text, 500)};
  });
}

function trackData(value, publish) {
  const usedIds = new Set();
  return entries(value, 100).map(item => {
    const {id, title, artist, artist_url, url, zh = {}} = record(item);
    requireValid(typeof id === 'string' && safeId.test(id) && !usedIds.has(id));
    usedIds.add(id);
    record(zh);
    return {
      id, title: field(title, 180, publish), artist: field(artist, 180),
      artist_url: link(artist_url, false, false), url: link(url, publish, false),
      zh: {artist: field(zh.artist, 180), artist_url: link(zh.artist_url, false, false)}
    };
  });
}

function recipeText(data, required) {
  const ingredients = entries(data.ingredients, 40);
  requireValid(!required || ingredients.length);
  return {
    name: field(data.name, 100, required),
    steps: field(data.steps, 2500, required),
    tip: field(data.tip, 1200),
    ingredients: ingredients.map(row => {
      requireValid(Array.isArray(row) && row.length === 2);
      return [field(row[0], 100, required), field(row[1], 100)];
    })
  };
}

function normalizeData(kind, id, data, publish) {
  record(data);
  if (kind === 'recipe') {
    const base = recipeText(data, false);
    const zh = data.zh ? recipeText(record(data.zh), false) : null;
    const translation = zh?.name || zh?.steps || zh?.ingredients.length || zh?.tip ? zh : null;
    const recipe = base.name || !publish ? base : translation || base;
    if (publish) {
      recipeText(recipe, true);
      if (translation && translation !== recipe) recipeText(translation, true);
    }
    const recipeData = {
      ...recipe, emoji: field(data.emoji, 24) || '🧪',
      kind: field(data.kind ?? data.category, 60, publish), order: orderNumber(data.order)
    };
    if (translation) recipeData.zh = translation;
    if (data.source) {
      const source = record(data.source);
      recipeData.source = {
        author: field(source.author, 39), url: link(source.url, false, false),
        commentId: field(source.commentId, 128)
      };
    }
    return recipeData;
  }
  const title = field(data.title, 180);
  const order = orderNumber(data.order);
  if (kind === 'playlist') {
    const zh = record(data.zh ?? {});
    const zhTitle = field(zh.title, 180);
    requireValid(!publish || title || zhTitle);
    return {
      title, cover: image(data.cover), coverAlt: field(data.coverAlt, 500), description: field(data.description, 5000),
      zh: {title: zhTitle, description: field(zh.description, 5000)},
      tracks: trackData(data.tracks, publish), order,
      ...(data.doodles === undefined ? {} : {doodles: normalizeDoodles(data.doodles)})
    };
  }

  const titleZh = field(data.titleZh, 180);
  requireValid(!publish || title || titleZh);
  if (kind === 'section') return {title, titleZh, order};
  const section = field(data.section, 100, publish);
  requireValid(!section || safeId.test(section));
  const academic = academicPages.has(id);
  requireValid(academic ? section === id : !academicPages.has(section));
  return {
    section, title, titleZh, cover: image(data.cover), coverAlt: field(data.coverAlt, 500),
    // English is the primary body. `blocksZh` holds the translation.
    blocks: blockData(data.blocks, publish, academic),
    blocksZh: blockData(data.blocksZh, publish, academic),
    // One shared gallery per post, shown below the body in both languages.
    images: postImages(data.images, publish),
    order,
    ...(id === 'academic-about' ? {address: field(data.address, 1000)} : {})
  };
}

function ownerItem(row) {
  if (row?.draft == null && row?.live == null) return null;
  return {
    kind: row.kind, id: row.id, data: JSON.parse(row.draft ?? row.live),
    published: row.live != null, hasDraft: row.draft != null, updatedAt: row.updated_at
  };
}

export async function readPublishedContent(db, section = null) {
  if (section !== null) requireValid(typeof section === 'string' && safeId.test(section));
  const filter = section === null ? '' : `AND (kind = 'section'
    OR (kind = 'post' AND json_extract(live, '$.section') = ?1)
    OR (kind = 'recipe' AND ?1 = 'recipes')
    OR (kind = 'playlist' AND ?1 = 'books-music'))`;
  const read = db.prepare(
    `SELECT kind, id, live, CASE WHEN draft IS NULL THEN updated_at END AS legacy_updated_at
     FROM day_lab_content WHERE live IS NOT NULL
     ${filter}
     ORDER BY kind, coalesce(json_extract(live, '$.order'), 0), updated_at DESC, id`
  );
  const {results} = await (section === null ? read : read.bind(section)).all();
  return {items: results.map(row => {
    const {lastPublishedAt, ...data} = JSON.parse(row.live);
    const item = {kind: row.kind, id: row.id, data};
    if (row.kind === 'post' && data.section === dailySection) {
      const date = lastPublishedAt === undefined ? row.legacy_updated_at : lastPublishedAt;
      if (Number.isSafeInteger(date) && date > 0) item.updatedAt = date;
    }
    return item;
  })};
}

export async function readOwnerContent(db) {
  const {results} = await db.prepare(
    `SELECT kind, id, draft, live, updated_at FROM day_lab_content
     WHERE draft IS NOT NULL OR live IS NOT NULL
     ORDER BY kind, coalesce(json_extract(coalesce(draft, live), '$.order'), 0), updated_at DESC, id`
  ).all();
  return {items: results.map(ownerItem)};
}

function nameKey(name) {
  return name.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

function uniqueName(name, occupied) {
  const stem = name.replace(/ \((?:[2-9]|[1-9]\d+)\)$/, '');
  let candidate = name;
  for (let index = 2; occupied.has(nameKey(candidate)); index++) {
    const suffix = ' (' + index + ')';
    let end = stem.slice(0, 100 - suffix.length).trimEnd();
    if (!end.isWellFormed()) end = end.slice(0, -1);
    candidate = end + suffix;
  }
  return candidate;
}

function recipeNamesSql(excluded) {
  return `SELECT json_group_array(json_array(id, json_extract(live, '$.name'), json_extract(live, '$.zh.name')))
          FROM (SELECT id, live FROM day_lab_content WHERE kind = 'recipe' AND id <> ${excluded} AND live IS NOT NULL ORDER BY id)`;
}

function avoidRecipeNameCollision(data, snapshot) {
  const occupied = new Set();
  for (const [, name, zhName] of JSON.parse(snapshot)) {
    if (name) occupied.add(nameKey(name));
    if (zhName) occupied.add(nameKey(zhName));
  }
  const name = uniqueName(data.name, occupied);
  if (!data.zh?.name) return {...data, name};
  if (nameKey(data.name) !== nameKey(data.zh.name)) occupied.add(nameKey(name));
  return {...data, name, zh: {...data.zh, name: uniqueName(data.zh.name, occupied)}};
}

export async function writeOwnerContent(db, {id, kind, data, action}) {
  requireValid(typeof id === 'string' && safeId.test(id) && contentKinds.has(kind));
  requireValid(kind === 'post' || !academicPages.has(id));
  const now = Date.now();
  // Capture a legacy live date before a draft operation changes the row's timestamp.
  const retainDailyDate = `live = CASE
    WHEN kind = 'post' AND json_extract(live, '$.section') = '${dailySection}'
      AND json_type(live, '$.lastPublishedAt') IS NULL
    THEN json_set(live, '$.lastPublishedAt', CASE WHEN draft IS NULL AND updated_at > 0 THEN updated_at END)
    ELSE live END`;
  if (action === 'unpublish' || action === 'discard') {
    const update = action === 'unpublish' ? 'draft = COALESCE(draft, live), live = NULL'
      : 'draft = NULL, ' + retainDailyDate;
    const row = await db.prepare(
      `UPDATE day_lab_content SET ${update}, updated_at = ?
       WHERE kind = ? AND id = ? RETURNING kind, id, draft, live, updated_at`
    ).bind(now, kind, id).first();
    return {item: ownerItem(row)};
  }

  requireValid(action === 'draft' || action === 'publish');
  const publish = action === 'publish';
  const normalized = normalizeData(kind, id, data, publish);
  if (normalized.doodles) {
    const urls = new Set(Object.values(normalized.doodles).map(icon => icon.url).filter(Boolean));
    await Promise.all([...urls].map(url => requireUploadedDoodle(db, url)));
  }
  const publishingRecipe = publish && kind === 'recipe';
  if (publish && kind === 'post' && normalized.section === dailySection) normalized.lastPublishedAt = now;
  const assignments = publish ? 'draft = NULL, live = excluded.live' : 'draft = excluded.draft, ' + retainDailyDate;
  const insert = db.prepare(
    `INSERT INTO day_lab_content (kind, id, draft, live, updated_at)
     SELECT ?1, ?2, ?3, ?4, ?5 WHERE (?6 = '' OR NOT EXISTS (
       SELECT 1 FROM day_lab_content WHERE kind = 'recipe' AND id <> ?2 AND
       (json_extract(live, '$.source.commentId') = ?6 OR json_extract(draft, '$.source.commentId') = ?6)
     )) AND (?7 IS NULL OR ?7 = (${recipeNamesSql('?2')}))
     ON CONFLICT (kind, id) DO UPDATE SET ${assignments}, updated_at = excluded.updated_at
     RETURNING kind, id, draft, live, updated_at`
  );
  for (let attempt = 0; attempt < (publishingRecipe ? 3 : 1); attempt++) {
    // Make sure the live names used to select a suffix still match at commit time.
    const snapshot = publishingRecipe
      ? (await db.prepare(`SELECT (${recipeNamesSql('?')}) AS names`).bind(id).first()).names
      : null;
    const data = snapshot ? avoidRecipeNameCollision(normalized, snapshot) : normalized;
    const encoded = JSON.stringify(data);
    const row = await insert.bind(kind, id, publish ? null : encoded, publish ? encoded : null, now,
      data.source?.commentId ?? '', snapshot).first();
    if (row) return {item: ownerItem(row)};
  }
  throw new ContentError('conflict', 409);
}

async function readImageBody(request) {
  if (Number(request.headers.get('content-length')) > maxImageBytes) throw new ContentError('too_large', 413);
  const reader = request.body?.getReader();
  requireValid(reader);
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxImageBytes) {
        await reader.cancel();
        throw new ContentError('too_large', 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

function matchesFileHeader(mime, bytes) {
  const begins = (header, offset = 0) => header.every((byte, index) => bytes[index + offset] === byte);
  switch (mime) {
    case 'image/jpeg':
      return begins([0xff, 0xd8, 0xff]);
    case 'image/png':
      return begins([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/webp':
      return begins([0x52, 0x49, 0x46, 0x46]) && begins([0x57, 0x45, 0x42, 0x50], 8);
    case 'image/gif':
      return begins([0x47, 0x49, 0x46, 0x38]) && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61;
    default:
      return false;
  }
}

export async function uploadContentImage(request, env) {
  const mime = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (!imageMime.has(mime)) throw new ContentError('unsupported_image', 415);
  const bytes = await readImageBody(request);
  if (!matchesFileHeader(mime, bytes)) throw new ContentError('unsupported_image', 415);

  const key = crypto.randomUUID();
  const metadata = env.DB.prepare('INSERT INTO day_lab_images (key, mime, size, storage) VALUES (?, ?, ?, ?)')
    .bind(key, mime, bytes.length, env.MEDIA ? 'r2' : 'd1');
  if (env.MEDIA) {
    await env.MEDIA.put(key, bytes, {httpMetadata: {contentType: mime}});
    try {
      await metadata.run();
    } catch (error) {
      await env.MEDIA.delete(key).catch(() => {});
      throw error;
    }
  } else {
    const statements = [metadata];
    for (let offset = 0, part = 0; offset < bytes.length; offset += imagePartBytes, part++) {
      statements.push(env.DB.prepare('INSERT INTO day_lab_image_parts (key, part, body) VALUES (?, ?, ?)')
        .bind(key, part, bytes.subarray(offset, offset + imagePartBytes)));
    }
    await env.DB.batch(statements);
  }
  return {url: imagePath + key};
}

export async function readContentImage(env, key, owner) {
  if (!imageKey.test(key)) throw new ContentError('not_found', 404);
  const url = imagePath + key;
  const meta = await env.DB.prepare(
    `SELECT mime, size, storage FROM day_lab_images WHERE key = ?1 AND (
       ?2 = 1 OR EXISTS (
         SELECT 1 FROM day_lab_content
         WHERE live IS NOT NULL AND kind IN ('playlist', 'post') AND (
           json_extract(live, '$.cover') = ?3 OR (kind = 'post' AND EXISTS (
             SELECT 1 FROM json_tree(live)
             WHERE key = 'url' AND atom = ?3 AND
               (path LIKE '$.blocks[%]' OR path LIKE '$.blocksZh[%]') AND
               json_extract(live, path || '.type') = 'image'
           )) OR (kind = 'playlist' AND EXISTS (
             SELECT 1 FROM json_tree(live, '$.doodles') WHERE key = 'url' AND atom = ?3
           ))
         )
       )
     )`
  ).bind(key, owner ? 1 : 0, url).first();
  if (!meta) throw new ContentError('not_found', 404);
  if (meta.storage === 'r2') {
    const object = await env.MEDIA?.get(key);
    if (!object) throw new ContentError('not_found', 404);
    return {body: object.body, ...meta};
  }

  const {results} = await env.DB.prepare('SELECT body FROM day_lab_image_parts WHERE key = ? ORDER BY part').bind(key).all();
  const body = new Uint8Array(meta.size);
  let offset = 0;
  for (const part of results) {
    const bytes = Uint8Array.from(part.body);
    body.set(bytes, offset);
    offset += bytes.length;
  }
  if (offset !== meta.size) throw new ContentError('not_found', 404);
  return {body, ...meta};
}
