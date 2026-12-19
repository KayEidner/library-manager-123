/** Everything that belongs to a series, for the list of gaps. */
export async function seriesList(db) {
  const { results } = await db.prepare(`SELECT id, version, title, category, author, genre, language, series, volume, status FROM items
    WHERE deletedAt IS NULL AND series <> '' ORDER BY sortSeries, sortTitle LIMIT 5000`).all();
  return { items: results };
}
