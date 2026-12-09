function ownerActiveSql(alias = 'bh') {
  return `COALESCE((to_jsonb(${alias})->>'owner_deactivated')::boolean, FALSE) = FALSE`;
}

module.exports = { ownerActiveSql };
