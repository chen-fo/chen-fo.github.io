const pageSize = 50;
const usageId = /^(?:github:[1-9]\d{0,19}|guest:(?:legacy|[A-Za-z0-9_-]{43}))$/;

function user({id, account_type, label, calls, remaining}) {
  return {id, label, accountType: account_type, calls, remaining};
}

export function validSproutAllowance({id, remaining}) {
  return typeof id === 'string' && usageId.test(id) &&
    (remaining === null || (Number.isSafeInteger(remaining) && remaining >= 0 && remaining <= 1_000_000));
}

export async function reserveSproutCall(db, {id, accountType, label}) {
  // One statement reserves the allowance and counts the attempt, even when requests arrive together.
  return await db.prepare(
    `INSERT INTO sprout_api_usage (id, account_type, label, calls, remaining) VALUES (?, ?, ?, 1, NULL)
     ON CONFLICT (id) DO UPDATE SET
       label = excluded.label, calls = sprout_api_usage.calls + 1, remaining = sprout_api_usage.remaining - 1
     WHERE sprout_api_usage.remaining IS NULL OR sprout_api_usage.remaining > 0
     RETURNING remaining`
  ).bind(id, accountType, label).first();
}

export async function readSproutUsage(db, offset) {
  const [total, page] = await Promise.all([
    db.prepare('SELECT COALESCE(SUM(calls), 0) AS total FROM sprout_api_usage').bind().first(),
    db.prepare('SELECT id, account_type, label, calls, remaining FROM sprout_api_usage ORDER BY calls DESC, id LIMIT ? OFFSET ?')
      .bind(pageSize + 1, offset).all()
  ]);
  return {
    total: total.total,
    users: page.results.slice(0, pageSize).map(user),
    next: page.results.length > pageSize ? offset + pageSize : null
  };
}

export async function setSproutAllowance(db, id, remaining) {
  const row = await db.prepare('UPDATE sprout_api_usage SET remaining = ? WHERE id = ? RETURNING id, account_type, label, calls, remaining')
    .bind(remaining, id).first();
  return row ? user(row) : null;
}
